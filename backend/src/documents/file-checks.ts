import { createHash } from 'crypto';

/**
 * What a file really is, from its first bytes (audit A10). The browser's file type can be
 * wrong or faked, so uploads are checked against the content as well.
 */
export type FileKind = 'pdf' | 'png' | 'jpg' | 'zip' | 'ole' | 'unknown';

export function sniff(buf: Buffer): FileKind {
  const head = buf.subarray(0, 1024);
  if (head.includes(Buffer.from('%PDF-'))) return 'pdf'; // allowed a little junk before the header, as readers do
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) return 'zip'; // also .docx / .xlsx
  if (buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'ole'; // old .doc / .xls
  return 'unknown';
}

/** The content kind each allowed browser type must actually have. */
const KIND_FOR_MIME: Record<string, FileKind> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'zip',
  'application/msword': 'ole',
  'application/vnd.ms-excel': 'ole',
};

/** True if the content matches the declared type (e.g. a .exe renamed to .pdf fails). */
export function contentMatches(mime: string, buf: Buffer): boolean {
  const want = KIND_FOR_MIME[mime];
  return !!want && sniff(buf) === want;
}

export const isPdf = (buf: Buffer) => sniff(buf) === 'pdf';

/** Fingerprint used to spot the same file uploaded twice on one tender. */
export const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

/**
 * Flags files uploaded more than once on the same tender: every copy after the first gets
 * `duplicateOf` = the earlier copy's name, so the UI can show "Same file as …".
 */
export function markDuplicates<T extends { sha256: string | null; fileName: string; title: string | null; uploadedAt: Date }>(
  docs: T[],
): (T & { duplicateOf: string | null })[] {
  const first = new Map<string, T>();
  return [...docs]
    .sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime())
    .map((d) => {
      const earlier = d.sha256 ? first.get(d.sha256) : undefined;
      if (d.sha256 && !earlier) first.set(d.sha256, d);
      return { ...d, duplicateOf: earlier ? (earlier.title ?? earlier.fileName) : null };
    });
}
