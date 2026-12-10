'use client';

/**
 * ATP on a phone (brief v2, Part C 19): photos from the camera, the certificate as a scan, and
 * everything kept on the phone when there is no signal, sent when it comes back.
 */
import { IconCamera, IconCloudUpload, IconFileText } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { DocList } from '@/components/Documents';
import { announceSaved } from '@/components/ui';
import { api } from '@/lib/api';
import { enqueue, flush, isOffline, pending, type Queued, type QueuedFile } from '@/lib/offline';
import type { Order, TenderDocument } from '@/lib/types';

const MAX_SIDE = 2000;

/** Camera photos can be 10 MB and HEIC; send a JPG no wider than 2000 px instead. */
export async function shrinkPhoto(f: File): Promise<File> {
  if (!f.type.startsWith('image/') || f.type === 'image/gif') return f;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) return f;
    return new File([blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    // The browser can't read it (e.g. HEIC on Chrome): send as it is; the server says if it's refused
    return f;
  }
}

/**
 * Sends now, or keeps it on the phone when there is no connection.
 * Returns 'sent' or 'kept'; a refusal from the server is thrown as usual.
 */
export async function sendOrKeep(item: Omit<Queued, 'id' | 'at'>): Promise<'sent' | 'kept'> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw new TypeError('offline');
    let body: unknown = item.json;
    if (item.files?.length || item.fields) {
      const fd = new FormData();
      Object.entries(item.fields ?? {}).forEach(([k, v]) => fd.append(k, v));
      (item.files ?? []).forEach((f) => fd.append(f.field, new File([f.blob], f.name, { type: f.type })));
      body = fd;
    }
    await api(item.path, { method: item.method, body });
    return 'sent';
  } catch (e) {
    if (!isOffline(e)) throw e;
    await enqueue(item);
    return 'kept';
  }
}

/** Upload form for order documents, as the uploader sends it. */
export const docUpload = (o: Order, type: TenderDocument['type'], files: File[], label: string): Omit<Queued, 'id' | 'at'> => ({
  orderId: o.id, label, path: `/orders/${o.id}/documents`, method: 'POST',
  fields: { type, titlesJson: JSON.stringify(files.map((f) => f.name.replace(/\.[^.]+$/, ''))) },
  files: files.map<QueuedFile>((f) => ({ field: 'files', name: f.name, type: f.type || 'application/octet-stream', blob: f })),
});

/** "Kept on this phone" strip: sends what's waiting as soon as the signal returns. */
export function OfflineStrip({ orderId, reload }: { orderId: string; reload: () => void }) {
  const [waiting, setWaiting] = useState<Queued[]>([]);
  const [online, setOnline] = useState(true);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    const look = () => pending(orderId).then((q) => alive && setWaiting(q));
    const send = async () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) return look();
      const r = await flush();
      if (r.sent) { announceSaved(`Sent ${r.sent} saved ${r.sent === 1 ? 'item' : 'items'} from this phone`); reload(); }
      setNote(r.refused.map((x) => `${x.label}: ${x.message}`).join(' · '));
      look();
    };
    const off = () => setOnline(false);
    send();
    window.addEventListener('online', send);
    window.addEventListener('offline', off);
    window.addEventListener('offline-queue', look);
    return () => { alive = false; window.removeEventListener('online', send); window.removeEventListener('offline', off); window.removeEventListener('offline-queue', look); };
  }, [orderId, reload]);

  if (!waiting.length && online && !note) return null;
  return (
    <div className={`alert ${note ? 'bad' : 'warn'}`} style={{ marginBottom: 12 }} role="status">
      {!online && <div><b>No signal.</b> You can keep working; entries and photos are kept on this phone.</div>}
      {waiting.length > 0 && (
        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
          <IconCloudUpload className="i" stroke={1.8} />
          <span>Kept on this phone, sent when online: {waiting.map((w) => w.label).join(', ')}</span>
        </div>
      )}
      {note && <div>Not accepted by the server: {note}</div>}
    </div>
  );
}

/** Big phone-friendly buttons: take photos / scan or attach a file. */
function PickButton({ icon, label, accept, capture, multiple, disabled, onPick }: {
  icon: React.ReactNode; label: string; accept: string; capture?: boolean; multiple?: boolean; disabled?: boolean; onPick: (f: File[]) => void;
}) {
  return (
    <label className="btn" style={{ minHeight: 44, flex: '1 1 160px', justifyContent: 'center', opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }} aria-disabled={disabled}>
      {icon}{label}
      <input type="file" hidden accept={accept} multiple={multiple} disabled={disabled}
        {...(capture ? { capture: 'environment' as const } : {})}
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onPick(f); }} />
    </label>
  );
}

/** Test photos and the certificate, taken on site. */
export function AtpFiles({ o, editable, canPhoto, reload, removeDoc, photos: showPhotos = true }: {
  o: Order; editable: boolean; canPhoto: boolean; reload: () => void; removeDoc: (d: TenderDocument) => Promise<void>;
  /** Test photos section (off on the order page) */
  photos?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const photos = o.documents.filter((d) => d.type === 'ATP_PHOTO');
  const certs = o.documents.filter((d) => d.type === 'ATP_CERTIFICATE');

  async function send(type: TenderDocument['type'], picked: File[], what: string) {
    setBusy(true);
    setError('');
    try {
      const big = picked.filter((f) => f.size > 25 * 1024 * 1024 && !f.type.startsWith('image/'));
      if (big.length) throw new Error(`Larger than 25 MB: ${big.map((f) => f.name).join(', ')}`);
      const files = await Promise.all(picked.map(shrinkPhoto));
      const label = files.length === 1 ? `1 ${what}` : `${files.length} ${what}s`;
      const r = await sendOrKeep(docUpload(o, type, files, label));
      if (r === 'sent') { announceSaved(`${label} attached`); reload(); } else announceSaved(`${label} kept on this phone`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {showPhotos && (
        <>
      <h3 className="sub" style={{ marginTop: 18 }}>Test photos <span className="hint">· Optional</span></h3>
      <DocList tender={o.tender} docs={photos} canRemove={canPhoto} onRemove={removeDoc} onChanged={reload} empty="No photos yet" />
      {canPhoto && (
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <PickButton icon={<IconCamera className="i" stroke={1.8} />} label="Take photos" accept="image/*" capture multiple disabled={busy} onPick={(f) => send('ATP_PHOTO', f, 'photo')} />
          <PickButton icon={<IconFileText className="i" stroke={1.8} />} label="Choose from gallery" accept="image/*" multiple disabled={busy} onPick={(f) => send('ATP_PHOTO', f, 'photo')} />
        </div>
      )}

        </>
      )}

      <h3 className="sub" style={{ marginTop: 18 }}>Drone acceptance certificate</h3>
      <DocList tender={o.tender} docs={certs} canRemove={editable} onRemove={removeDoc} onChanged={reload} empty="Not attached yet" />
      {editable && (
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <PickButton icon={<IconCamera className="i" stroke={1.8} />} label="Scan with camera" accept="image/*" capture disabled={busy} onPick={(f) => send('ATP_CERTIFICATE', f, 'certificate page')} />
          <PickButton icon={<IconFileText className="i" stroke={1.8} />} label="Attach a PDF or photo" accept="application/pdf,.pdf,image/jpeg,image/png" multiple disabled={busy} onPick={(f) => send('ATP_CERTIFICATE', f, 'certificate file')} />
        </div>
      )}
      {error && <div className="alert bad" style={{ marginTop: 8 }}>{error}</div>}
      {o.stage === 'ATP' && (
        <p className="hint" style={{ marginTop: 8 }}>
          {certs.length ? 'Certificate attached.' : 'The ATP is marked complete once the certificate is attached.'}
          {o.atpMissing.length ? ` Still needed: ${o.atpMissing.join(', ')}.` : ''}
        </p>
      )}
    </>
  );
}
