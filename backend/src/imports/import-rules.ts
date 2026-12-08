/**
 * Import past bids (brief v2, Part C 18): columns → fields, checking each row. Pure, so tested.
 */

export const IMPORT_FIELDS = [
  { key: 'bidNo', label: 'Bid No', required: true, hints: ['bid no', 'bid number', 'bid', 'gem bid'] },
  { key: 'customer', label: 'Customer', required: false, hints: ['customer', 'buyer', 'unit', 'beneficiary'] },
  { key: 'organisation', label: 'Organisation', required: false, hints: ['organisation', 'organization', 'ministry', 'department'] },
  { key: 'item', label: 'Item', required: false, hints: ['item', 'item category', 'product'] },
  { key: 'qty', label: 'Quantity', required: false, hints: ['qty', 'quantity'] },
  { key: 'bidCloses', label: 'Bid Closes', required: false, hints: ['bid closes', 'bid end', 'closing', 'end date', 'bid end date'] },
  { key: 'quoted', label: 'Quoted Price', required: false, hints: ['quoted', 'our price', 'quoted price', 'our quote'] },
  { key: 'result', label: 'Result', required: true, hints: ['result', 'status', 'outcome'] },
  { key: 'l1Price', label: 'L1 Price', required: false, hints: ['l1 price', 'l1', 'winning price'] },
  { key: 'l1Bidder', label: 'L1 Bidder', required: false, hints: ['l1 bidder', 'l1 name', 'winner', 'l1 company'] },
  { key: 'ourRank', label: 'Our Rank', required: false, hints: ['our rank', 'rank', 'position'] },
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number]['key'];
export type Mapping = Partial<Record<ImportField, number>>;

export const TEMPLATE_EXAMPLE = ['GEM/2025/B/1234567', '3 NAGA Regt', 'Indian Army', 'FPV Drone', '50', '18-12-2025', '4500000', 'Lost', '4200000', 'ABC Drones Pvt Ltd', '2'];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Best guess of which column holds each field, from the header row. */
export function suggestMapping(header: string[]): Mapping {
  const out: Mapping = {};
  const used = new Set<number>();
  for (const f of IMPORT_FIELDS) {
    const exact = header.findIndex((h, i) => !used.has(i) && (norm(h) === norm(f.label) || (f.hints as readonly string[]).includes(norm(h))));
    const loose = exact >= 0 ? exact : header.findIndex((h, i) => !used.has(i) && (f.hints as readonly string[]).some((x) => norm(h).includes(x)));
    if (loose >= 0) { out[f.key] = loose; used.add(loose); }
  }
  return out;
}

export type ImportState = 'WON' | 'WON_MATCHED' | 'LOST' | 'NO_BID' | 'CANCELLED' | 'DISQUALIFIED';
const RESULTS: [RegExp, ImportState][] = [
  [/^won.*(match|mse|mii)/, 'WON_MATCHED'], [/^(won|win|l1|awarded)$/, 'WON'], [/^(won)/, 'WON'],
  [/^(lost|lose|loss|l2|l3|not awarded)/, 'LOST'], [/^(no ?bid|not bid|did not bid|skipped)/, 'NO_BID'],
  [/^(cancel)/, 'CANCELLED'], [/^(disq|rejected|not qualified|tec rejected)/, 'DISQUALIFIED'],
];
export function parseResult(s: string): ImportState | null {
  const v = s.trim().toLowerCase();
  return RESULTS.find(([re]) => re.test(v))?.[1] ?? null;
}

/** "₹ 45,00,000.50" → 4500000.5; '' → null; anything else → NaN */
export function parseMoney(s: string): number | null {
  const v = s.replace(/[₹,\s]|rs\.?|inr/gi, '');
  if (!v) return null;
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/**
 * Dates as Indian sheets write them: 18-12-2025, 18/12/2025, 2025-12-18, 18 Dec 2025, or an Excel serial
 * (45000). A time like "14:00" may follow. Taken as IST; '' → null; unreadable → undefined.
 */
export function parseDate(s: string): Date | null | undefined {
  const v = s.trim();
  if (!v) return null;
  const IST = 330 * 60_000;
  const at = (y: number, m: number, d: number, hh = 0, mm = 0) => {
    if (m < 0 || m > 11 || d < 1 || d > 31 || y < 2000 || y > 2100) return undefined;
    return new Date(Date.UTC(y, m, d, hh, mm) - IST);
  };
  const time = /(\d{1,2}):(\d{2})/.exec(v);
  const [hh, mm] = time ? [Number(time[1]), Number(time[2])] : [0, 0];
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const serial = Number(v);
    const ms = Math.round((serial - 25569) * 86_400_000); // Excel day 25569 = 1 Jan 1970
    const d = new Date(ms);
    return at(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return at(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh, mm);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(v);
  if (m) return at(m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]) - 1, Number(m[1]), hh, mm);
  m = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-,]+(\d{4})/i.exec(v);
  if (m) return at(Number(m[3]), MONTHS.indexOf(m[2]!.toLowerCase()), Number(m[1]), hh, mm);
  return undefined;
}

export interface CheckedRow {
  line: number; // row number in the sheet (header = 1)
  status: 'ready' | 'duplicate' | 'error';
  problems: string[];
  values: {
    bidNo: string; customer: string | null; organisation: string | null; item: string | null; qty: number | null; bidCloses: Date | null;
    quoted: number | null; state: ImportState | null; l1Price: number | null; l1Bidder: string | null; ourRank: number | null;
  };
}

/** Checks every data row. `existing` = bid numbers already in the dashboard (lower-case). */
export function checkRows(rows: string[][], mapping: Mapping, existing: Set<string>): CheckedRow[] {
  const get = (r: string[], f: ImportField) => (mapping[f] === undefined ? '' : (r[mapping[f]!] ?? '').trim());
  const seen = new Set<string>();
  return rows.slice(1).map((r, i): CheckedRow => {
    const problems: string[] = [];
    const bidNo = get(r, 'bidNo');
    if (!bidNo) problems.push('Bid no. is missing');
    else if (bidNo.length > 100) problems.push('Bid no. is too long');
    const resultRaw = get(r, 'result');
    const state = resultRaw ? parseResult(resultRaw) : null;
    if (!resultRaw) problems.push('Result is missing');
    else if (!state) problems.push(`Result "${resultRaw}" isn't Won, Lost, No-bid, Cancelled or Disqualified`);
    const qtyRaw = get(r, 'qty');
    const qty = qtyRaw ? Number(qtyRaw.replace(/,/g, '')) : null;
    if (qty !== null && (!Number.isInteger(qty) || qty < 1)) problems.push(`Quantity "${qtyRaw}" isn't a whole number`);
    const money = (f: ImportField, label: string) => {
      const v = parseMoney(get(r, f));
      if (v !== null && Number.isNaN(v)) { problems.push(`${label} "${get(r, f)}" isn't an amount`); return null; }
      return v;
    };
    const quoted = money('quoted', 'Quoted price');
    const l1Price = money('l1Price', 'L1 price');
    const dateRaw = get(r, 'bidCloses');
    const bidCloses = parseDate(dateRaw);
    if (bidCloses === undefined) problems.push(`Bid closes "${dateRaw}" isn't a date (use 18-12-2025)`);
    const rankRaw = get(r, 'ourRank').replace(/^l/i, '');
    const ourRank = rankRaw ? Number(rankRaw) : null;
    if (ourRank !== null && (!Number.isInteger(ourRank) || ourRank < 1 || ourRank > 50)) problems.push(`Our rank "${get(r, 'ourRank')}" isn't a number like 1 or L2`);
    const key = bidNo.toLowerCase();
    const duplicate = !!bidNo && (existing.has(key) || seen.has(key));
    if (bidNo) seen.add(key);
    return {
      line: i + 2,
      status: problems.length ? 'error' : duplicate ? 'duplicate' : 'ready',
      problems: duplicate && !problems.length ? [existing.has(key) ? 'Already in the dashboard' : 'Appears twice in the file'] : problems,
      values: {
        bidNo, customer: get(r, 'customer') || null, organisation: get(r, 'organisation') || null, item: get(r, 'item') || null, qty,
        bidCloses: bidCloses ?? null, quoted, state, l1Price, l1Bidder: get(r, 'l1Bidder') || null, ourRank,
      },
    };
  }).filter((x) => x.values.bidNo || x.problems.length > 1); // skip empty lines
}
