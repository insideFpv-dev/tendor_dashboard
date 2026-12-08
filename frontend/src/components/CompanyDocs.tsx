'use client';

/** Shared by the Company documents page and the bid's Application tab. */
import { api } from '@/lib/api';

export type CompanyDocType = 'REGISTRATION' | 'EMD_EXEMPTION' | 'MII' | 'QUALITY' | 'OEM' | 'FINANCIAL' | 'PAST_PERFORMANCE' | 'OTHER';
export const COMPANY_DOC_LABEL: Record<CompanyDocType, string> = {
  REGISTRATION: 'Registration', EMD_EXEMPTION: 'EMD exemption', MII: 'MII', QUALITY: 'Quality', OEM: 'OEM',
  FINANCIAL: 'Financial', PAST_PERFORMANCE: 'Past performance', OTHER: 'Other',
};
export type DocStatus = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY';
export interface CompanyDoc {
  id: string; type: CompanyDocType; title: string; number: string | null; validUntil: string | null; fileName: string; mimeType: string | null;
  size: number | null; owner?: { id: string; name: string } | null; usedInBids?: number; status: DocStatus; daysLeft: number | null;
}

/** Valid / 21 d left / Expired / No expiry, as in the mockup. */
export function StatusPill({ status, daysLeft }: { status: DocStatus | 'MISSING'; daysLeft: number | null }) {
  const [label, cls] = {
    VALID: ['Valid', 'st-green'], EXPIRING: [`${daysLeft} d left`, 'st-orange'], EXPIRED: ['Expired', 'st-red'],
    NO_EXPIRY: ['No expiry', 'st-grey'], MISSING: ['Missing', 'st-red'],
  }[status];
  return <span className={`st ${cls}`}>{label}</span>;
}

/** Open a company document (5-minute link from the server). */
export async function openCompanyDoc(path: string) {
  const w = window.open('', '_blank');
  try {
    const { url } = await api<{ url: string }>(path);
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) {
    w?.close();
    window.alert((e as Error).message);
  }
}

