import type { DocumentType, TenderStatus } from '@prisma/client';
import { P } from '../auth/permissions';

/** Document types people upload during the flow, and the choices shown in the "Type" dropdown. */
export const BID_DOCUMENT_TITLES = [
  'Technical bid',
  'Financial bid / BOQ',
  'EMD / bid security',
  'OEM authorisation',
  'Certificates (ISO, GST, PAN, MSME)',
  'Past performance / work orders',
  'Undertakings / declarations',
];

export const UPLOAD_RULES: Partial<Record<DocumentType, { edit: string; statuses: TenderStatus[]; folder: string }>> = {
  // after Tech says Yes, until the final prices are recorded
  BID_SUBMISSION: {
    edit: P.bidPrep.edit,
    statuses: ['BID_PREPARATION', 'QUOTATION', 'COSTING', 'TEAM_ASSIGNMENT', 'TEC', 'TEC_OUTCOME', 'RESULT_AWAITED'],
    folder: 'bid-submission',
  },
  // at and after the TEC (minutes, letters, competitor sheets…)
  TEC_DOCUMENT: { edit: P.tec.edit, statuses: ['TEC', 'TEC_OUTCOME', 'RESULT_AWAITED'], folder: 'tec' },
};

/** Which module's View is needed to see / download each document type. */
/** Who can see (preview / download) each kind of document: any one of these permissions. */
export const VIEW_PERMISSION: Record<DocumentType, string[]> = {
  BID_DOCUMENT: [P.bidUpload.view],
  // Tech reviews the tech spec, so Tech review View is enough for it (not for the bid PDF)
  TECH_SPEC: [P.bidUpload.view, P.techReview.view],
  // Bid documents Sales uploads after Tech's Yes: same access as the bid PDF, so not Tech
  BID_SUBMISSION: [P.bidUpload.view],
  TEC_DOCUMENT: [P.tec.view],
  ORDER_DOCUMENT: [P.orders.view, P.supplyOrders.view],
  OTHER: [P.bidUpload.view],
  DELIVERY_CHALLAN: [P.delivery.view],
  ACCEPTANCE_LETTER: [P.delivery.view],
  TRAINING_SHEET: [P.delivery.view],
  ATP_CERTIFICATE: [P.atp.view],
};

export const canViewDocument = (type: DocumentType, permissions: string[]) =>
  VIEW_PERMISSION[type].some((p) => permissions.includes(p));

export const ALLOWED_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/png',
  'application/zip',
  'application/x-zip-compressed',
];
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 20;

/** Which stage a document belongs to (Documents tab and library filter by this). */
export function stageOf(type: DocumentType): 'BID' | 'TEC' | 'ORDER' | 'DELIVERY' | 'ATP' {
  switch (type) {
    case 'TEC_DOCUMENT': return 'TEC';
    case 'ORDER_DOCUMENT': return 'ORDER';
    case 'DELIVERY_CHALLAN': case 'ACCEPTANCE_LETTER': case 'TRAINING_SHEET': return 'DELIVERY';
    case 'ATP_CERTIFICATE': return 'ATP';
    default: return 'BID';
  }
}
