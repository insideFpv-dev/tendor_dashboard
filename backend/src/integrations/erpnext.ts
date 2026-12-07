/**
 * ERPNext (Frappe Cloud) for the final BOM of a supply order (rebuild brief, Part F 2).
 *
 * Credentials from the environment only:
 *   ERPNEXT_URL=https://insidefpv.m.frappe.cloud
 *   ERPNEXT_API_KEY=...   ERPNEXT_API_SECRET=...      (a dedicated API user)
 * The API user needs read access to BOMs (including the Deliverables ones), and write
 * access only to the two fields the dashboard fills in (bid no. and customer).
 *
 * Reads BOMs where custom_bom_type = Deliverables, and their items grouped by the Section
 * field (DRONE, CONTROLLER, GOGGLE…). The only write is the bid no. and customer on the BOM.
 * Costs are never passed on unless the caller asks for them (Admin only).
 */

export interface ErpConfig {
  url: string;
  key: string;
  secret: string;
  sectionField: string; // on BOM Item, e.g. custom_section
  bidNoField: string; // on BOM, e.g. custom_bid_no
  customerField: string; // on BOM, e.g. custom_customer
}

export interface BomSummary { name: string; item: string | null; itemName: string | null; isActive: boolean; isDefault: boolean; modified: string | null }
export interface BomLine { section: string; item: string; orderedQty: number }

export function erpCredentials(env = process.env) {
  if (!env.ERPNEXT_API_KEY || !env.ERPNEXT_API_SECRET) return null;
  return { url: (env.ERPNEXT_URL ?? 'https://insidefpv.m.frappe.cloud').replace(/\/$/, ''), key: env.ERPNEXT_API_KEY, secret: env.ERPNEXT_API_SECRET };
}

/** Desk link to a BOM, for the order page. */
export const bomLink = (url: string, name: string) => `${url}/app/bom/${encodeURIComponent(name)}`;

/**
 * BOM items → deliverables lines: one line per item, grouped by section (capitals);
 * the same item twice in a section is added up. Quantities are whole numbers.
 */
export function bomLines(items: Record<string, unknown>[], sectionField: string): BomLine[] {
  const out = new Map<string, BomLine>();
  for (const it of items) {
    const section = String(it[sectionField] ?? it.section ?? 'OTHER').trim().toUpperCase() || 'OTHER';
    const item = String(it.item_name ?? it.item_code ?? '').trim();
    if (!item) continue;
    const qty = Math.round(Number(it.qty ?? it.stock_qty ?? 0));
    const k = `${section}\u0000${item}`;
    const prev = out.get(k);
    out.set(k, { section, item, orderedQty: (prev?.orderedQty ?? 0) + qty });
  }
  return [...out.values()];
}

export class ErpClient {
  constructor(private cfg: ErpConfig) {}

  private async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await fetch(`${this.cfg.url}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `token ${this.cfg.key}:${this.cfg.secret}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as { data?: unknown; message?: unknown; exception?: string; _server_messages?: string };
    if (!res.ok) {
      const why = res.status === 401 || res.status === 403 ? 'the API user is not allowed (check its key, secret and BOM permissions)'
        : res.status === 404 ? 'not found' : (json.exception ?? `HTTP ${res.status}`);
      throw new Error(`ERPNext: ${String(why).split('\n')[0]}`);
    }
    return json as T;
  }

  /** Deliverables BOMs matching the text (name or item), newest first. */
  async searchBoms(q: string): Promise<BomSummary[]> {
    const filters: unknown[] = [['custom_bom_type', '=', 'Deliverables']];
    const or = q.trim() ? [['name', 'like', `%${q.trim()}%`], ['item_name', 'like', `%${q.trim()}%`], ['item', 'like', `%${q.trim()}%`]] : [];
    const params = new URLSearchParams({
      filters: JSON.stringify(filters),
      ...(or.length ? { or_filters: JSON.stringify(or) } : {}),
      fields: JSON.stringify(['name', 'item', 'item_name', 'is_active', 'is_default', 'modified']),
      order_by: 'modified desc',
      limit_page_length: '20',
    });
    const r = await this.call<{ data: Record<string, unknown>[] }>(`/api/resource/BOM?${params}`);
    return (r.data ?? []).map((b) => ({
      name: String(b.name), item: (b.item as string) ?? null, itemName: (b.item_name as string) ?? null,
      isActive: !!b.is_active, isDefault: !!b.is_default, modified: (b.modified as string) ?? null,
    }));
  }

  /** One BOM's deliverables lines (and its total cost, only if asked). */
  async bom(name: string, withCost = false): Promise<{ name: string; lines: BomLine[]; totalCost?: number; isDeliverables: boolean }> {
    const r = await this.call<{ data: Record<string, unknown> & { items?: Record<string, unknown>[] } }>(`/api/resource/BOM/${encodeURIComponent(name)}`);
    const d = r.data;
    return {
      name: String(d.name),
      lines: bomLines(d.items ?? [], this.cfg.sectionField),
      isDeliverables: d.custom_bom_type === 'Deliverables',
      ...(withCost ? { totalCost: Number(d.total_cost ?? 0) } : {}),
    };
  }

  /** The only write: the tender's bid no. and customer onto the linked BOM. */
  async writeBidDetails(name: string, bidNo: string, customer: string) {
    await this.call(`/api/resource/BOM/${encodeURIComponent(name)}`, {
      method: 'PUT', body: { [this.cfg.bidNoField]: bidNo, [this.cfg.customerField]: customer },
    });
  }

  async test(): Promise<string> {
    const r = await this.call<{ message: string }>('/api/method/frappe.auth.get_logged_user');
    const boms = await this.searchBoms('');
    return `Connected as ${r.message}; ${boms.length ? `${boms.length}+ Deliverables BOMs visible` : 'no Deliverables BOMs visible yet (check the API user’s access)'}`;
  }
}
