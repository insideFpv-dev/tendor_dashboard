/**
 * Company and employee documents (brief v2, Part C 13 and 16): status from the validity date,
 * Aadhaar masking, file encryption, and whether someone's ID is on file for an entry pass. Pure, so tested.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const DAY = 86_400_000;
export const EXPIRY_WARN_DAYS = 30;

export const COMPANY_DOC_TYPES = ['REGISTRATION', 'EMD_EXEMPTION', 'MII', 'QUALITY', 'OEM', 'FINANCIAL', 'PAST_PERFORMANCE', 'OTHER'] as const;
export type CompanyDocType = (typeof COMPANY_DOC_TYPES)[number];
export const EMPLOYEE_DOC_TYPES = ['AADHAAR', 'COMPANY_ID', 'POLICE_VERIFICATION'] as const;
export type EmployeeDocType = (typeof EMPLOYEE_DOC_TYPES)[number];
/** Documents that count as an ID for a defence unit's gate pass */
/** Units ask for the Aadhaar for gate passes */
export const ENTRY_PASS_TYPES: EmployeeDocType[] = ['AADHAAR'];

export type DocStatus = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY';

/** Valid / expiring within 30 days / expired / no expiry date, with whole days left (IST days don't matter here). */
export function docStatus(validUntil: Date | null, now = new Date()): { status: DocStatus; daysLeft: number | null } {
  if (!validUntil) return { status: 'NO_EXPIRY', daysLeft: null };
  const daysLeft = Math.ceil((validUntil.getTime() - now.getTime()) / DAY);
  if (daysLeft < 0) return { status: 'EXPIRED', daysLeft };
  return { status: daysLeft <= EXPIRY_WARN_DAYS ? 'EXPIRING' : 'VALID', daysLeft };
}

/** An expired company document can't be attached to an application. */
export const canAttach = (validUntil: Date | null, now = new Date()) => docStatus(validUntil, now).status !== 'EXPIRED';

/**
 * Aadhaar: 12 digits (spaces or dashes allowed), not starting with 0 or 1. Only the last 4 are kept:
 * "XXXX XXXX 1234". The full number is never stored or logged. Returns null if it isn't a valid Aadhaar.
 */
export function maskAadhaar(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^[2-9]\d{11}$/.test(digits)) return null;
  return `XXXX XXXX ${digits.slice(8)}`;
}

/** ID on file for a gate pass: an Aadhaar that hasn't expired. */
export function hasEntryPassId(docs: { type: string; validUntil: Date | null }[], now = new Date()): boolean {
  return docs.some((d) => (ENTRY_PASS_TYPES as string[]).includes(d.type) && docStatus(d.validUntil, now).status !== 'EXPIRED');
}

// ───── Encryption at rest (AES-256-GCM): [12-byte IV][16-byte tag][ciphertext] ─────

/** The key from EMPLOYEE_DOC_KEY: 64 hex characters (openssl rand -hex 32) or 32 bytes in base64. */
export function encryptionKey(raw = process.env.EMPLOYEE_DOC_KEY): Buffer | null {
  if (!raw) return null;
  const v = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, 'hex');
  const b = Buffer.from(v, 'base64');
  return b.length === 32 ? b : null;
}

export function encrypt(plain: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

export function decrypt(blob: Buffer, key: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}
