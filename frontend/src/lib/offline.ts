/**
 * ATP on site (brief v2, Part C 19): when there is no signal, ATP entries and photos are kept on the
 * phone (IndexedDB) and sent when the connection returns. Only for the ATP screen.
 */
import { api } from './api';

export interface QueuedFile { field: string; name: string; type: string; blob: Blob }
export interface Queued {
  id: string;
  orderId: string;
  label: string; // "ATP details", "3 photos"
  path: string; // API path, e.g. /orders/x/atp
  method: string;
  json?: unknown;
  fields?: Record<string, string>;
  files?: QueuedFile[];
  at: number;
}

const DB = 'tender-offline';
const STORE = 'queue';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** A request that failed because there is no connection (not a refusal from the server). */
export const isOffline = (e: unknown) =>
  !(e as { status?: number })?.status && (e instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine));

export async function enqueue(item: Omit<Queued, 'id' | 'at'>) {
  const row: Queued = { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, at: Date.now() };
  await tx('readwrite', (s) => s.put(row));
  window.dispatchEvent(new Event('offline-queue'));
}

export async function pending(orderId?: string): Promise<Queued[]> {
  try {
    const all = await tx<Queued[]>('readonly', (s) => s.getAll() as IDBRequest<Queued[]>);
    return all.filter((q) => !orderId || q.orderId === orderId).sort((a, b) => a.at - b.at);
  } catch {
    return [];
  }
}

/**
 * Sends what was kept, oldest first. Stops at the first item that still can't go (no signal);
 * an item the server refuses is dropped and reported, so it doesn't block the rest.
 */
export async function flush(): Promise<{ sent: number; refused: { label: string; message: string }[] }> {
  const out = { sent: 0, refused: [] as { label: string; message: string }[] };
  for (const q of await pending()) {
    try {
      let body: unknown = q.json;
      if (q.files?.length || q.fields) {
        const fd = new FormData();
        Object.entries(q.fields ?? {}).forEach(([k, v]) => fd.append(k, v));
        (q.files ?? []).forEach((f) => fd.append(f.field, new File([f.blob], f.name, { type: f.type })));
        body = fd;
      }
      await api(q.path, { method: q.method, body });
      out.sent++;
    } catch (e) {
      if (isOffline(e)) break;
      out.refused.push({ label: q.label, message: (e as Error).message });
    }
    await tx('readwrite', (s) => s.delete(q.id));
  }
  if (out.sent || out.refused.length) window.dispatchEvent(new Event('offline-queue'));
  return out;
}
