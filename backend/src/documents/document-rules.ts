import type { DocumentType } from '@prisma/client';
import { P } from '../auth/permissions';

/**
 * Application documents GeM drone bids ask for (the bid's "Document required from seller" line and its ATC),
 * shown in the "Type" dropdown. "Other…" stays available for anything else a bid asks for.
 * Keep in the same order as BID_TITLES in frontend/src/components/Documents.tsx.
 */
export const BID_DOCUMENT_TITLES = [
  'Technical bid (BoQ compliance, datasheet)',
  'Experience (supply orders, last 3 years)',
  'Past performance (order + performance certificate)',
  'Bidder turnover (CA certificate, last 3 years)',
  'OEM authorisation / OEM declaration',
  'OEM annual turnover',
  'Make in India Class-1 local content certificate',
  'DPIIT startup recognition',
  'Udyam (MSE) certificate',
  'Land-border country declaration (GFR 144(xi))',
  'No land-border-country components undertaking',
  'Not banned / debarred undertaking',
  'GST, PAN and incorporation certificate',
  'ISO 9001:2015 certificate',
  'Drone type certificate (QCI) and UIN',
  'Warranty undertaking / price break-up',
];

/** Who may upload / remove each kind of document, and at which steps (16-step flow). */
export const UPLOAD_RULES: Partial<Record<DocumentType, { edit: string | string[]; steps: number[]; folder: string }>> = {
  // Step 4: application documents (technical bid, BOQ, EMD, certificates…); more can follow until final bidding
  BID_SUBMISSION: { edit: P.apply.edit, steps: [4, 5, 6, 7, 8, 9], folder: 'bid-submission' },
  // Minutes of the pre-bid meeting: required to finish step 5 when we attend
  PREBID_MOM: { edit: P.prebid.edit, steps: [1, 2, 3, 4, 5, 6, 7, 8, 9], folder: 'prebid' },
  // At and after the TEC (minutes, letters, competitor sheets…)
  TEC_DOCUMENT: { edit: [P.tecTeam.edit, P.tecOutcome.edit], steps: [6, 7, 8, 9], folder: 'tec' }, // the reverse auction waits for them
  // Changes the buyer publishes before the bid closes
  CORRIGENDUM: { edit: P.bidUpload.edit, steps: [1, 2, 3, 4, 5, 6, 7, 8, 9], folder: 'corrigenda' },
  // Our letter against a disqualification (step 8)
  REPRESENTATION_LETTER: { edit: P.tecOutcome.edit, steps: [8], folder: 'tec' },
};

/** Who can see (preview / download) each kind of document: any one of these permissions (Part D). */
export const VIEW_PERMISSION: Record<DocumentType, string[]> = {
  BID_DOCUMENT: [P.bidUpload.view],
  // Tech reviews the tech spec, so step 2 View is enough for it (never the bid PDF)
  TECH_SPEC: [P.bidUpload.view, P.techReview.view],
  BID_SUBMISSION: [P.apply.view],
  TEC_DOCUMENT: [P.tecTeam.view, P.tecOutcome.view],
  PREBID_MOM: [P.prebid.view],
  ORDER_DOCUMENT: [P.supplyOrders.view],
  OTHER: [P.bidUpload.view],
  DELIVERY_CHALLAN: [P.delivery.view],
  ACCEPTANCE_LETTER: [P.delivery.view],
  TRAINING_SHEET: [P.delivery.view],
  ATP_CERTIFICATE: [P.atp.view],
  PERFORMANCE_CERTIFICATE: [P.atp.view, P.supplyOrders.view],
  ATP_PHOTO: [P.atp.view],
  EPBG_DOCUMENT: [P.epbg.view],
  INVOICE_DOCUMENT: [P.payment.view],
  CRAC_CERTIFICATE: [P.payment.view],
  PAYMENT_DOCUMENT: [P.payment.view],
  CORRIGENDUM: [P.bidUpload.view, P.techReview.view],
  REPRESENTATION_LETTER: [P.tecOutcome.view],
  BUYER_LETTER: [P.supplyOrders.view],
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
    case 'TEC_DOCUMENT': case 'REPRESENTATION_LETTER': return 'TEC';
    case 'ORDER_DOCUMENT': case 'EPBG_DOCUMENT': case 'INVOICE_DOCUMENT': case 'CRAC_CERTIFICATE': case 'PAYMENT_DOCUMENT': case 'BUYER_LETTER': return 'ORDER';
    case 'DELIVERY_CHALLAN': case 'ACCEPTANCE_LETTER': case 'TRAINING_SHEET': return 'DELIVERY';
    case 'ATP_CERTIFICATE': case 'PERFORMANCE_CERTIFICATE': case 'ATP_PHOTO': return 'ATP';
    default: return 'BID';
  }
}
