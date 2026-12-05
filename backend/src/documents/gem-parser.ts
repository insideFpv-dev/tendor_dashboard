/**
 * Reads the text of a GeM bid document. GeM PDFs are text-based and bilingual
 * ("English label/Hindi label  value"), so pattern matching on the English label works.
 *
 * No dependencies, so it can be unit-tested on its own.
 * TODO: tune every pattern against 5–10 real bid PDFs before go-live.
 */

export interface ExtractedBid {
  bidNo?: string;
  bidReleaseDate?: Date;
  bidEndDate?: Date;
  quantity?: number;
  itemCategory?: string;
  emdAmount?: number;
  epbgPercent?: number;
  epbgDuration?: number;
  customerName?: string;
  customerAddress?: string;
  prebidDateTime?: Date;
  prebidVenue?: string;
}

export interface ExtractionResult {
  fields: ExtractedBid;
  missing: (keyof ExtractedBid)[]; // shown to Sales as "please fill in"
  rawText: string;
}

const ALL_FIELDS: (keyof ExtractedBid)[] = [
  'bidNo', 'bidReleaseDate', 'bidEndDate', 'quantity', 'itemCategory', 'emdAmount',
  'epbgPercent', 'epbgDuration', 'customerName', 'customerAddress', 'prebidDateTime', 'prebidVenue',
];

const DATE_TIME = String.raw`(\d{2}-\d{2}-\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?)`;

export function parseGemBidText(text: string): ExtractionResult {
  const t = normalize(text);

  const fields: ExtractedBid = {
    bidNo: match(t, /Bid Number[^\n]*?(GEM\/\d{4}\/[A-Z]\/\d+)/i),
    bidReleaseDate: toDate(match(t, /Dated[^\d\n]*(\d{2}-\d{2}-\d{4})/i)),
    bidEndDate: toDate(match(t, new RegExp(`Bid End Date\\/Time[^\\d]*${DATE_TIME}`, 'i'))),
    quantity: toNumber(match(t, /Total Quantity[^\d]*([\d,]+)/i)),
    itemCategory: valueAfterLabel(t, /Item Category/i),
    emdAmount: toNumber(match(t, /EMD Amount[^\d]*([\d,]+(?:\.\d+)?)/i)),
    epbgPercent: toNumber(match(t, /ePBG Percentage[^\d]*([\d.]+)/i)),
    epbgDuration: toNumber(match(t, /Duration of ePBG required[^\d]*(\d+)/i)),
    prebidDateTime: toDate(match(t, new RegExp(`Pre-?Bid Date and Time[^\\d]*${DATE_TIME}`, 'i'))),
    prebidVenue: valueAfterLabel(t, /Pre-?Bid Venue/i),
    ...splitBeneficiary(valueAfterLabel(t, /Beneficiary/i)),
  };

  const missing = ALL_FIELDS.filter((k) => fields[k] === undefined || fields[k] === '');
  return { fields, missing, rawText: t };
}

/** Beneficiary: text before the FIRST comma = customer name, everything after = address. */
export function splitBeneficiary(value?: string): Pick<ExtractedBid, 'customerName' | 'customerAddress'> {
  if (!value) return {};
  const i = value.indexOf(',');
  if (i === -1) return { customerName: value.trim() };
  return {
    customerName: value.slice(0, i).trim(),
    customerAddress: value.slice(i + 1).trim(),
  };
}

// ── helpers ──────────────────────────────────────────────

function normalize(text: string): string {
  return text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
}

function match(text: string, re: RegExp): string | undefined {
  return re.exec(text)?.[1]?.trim();
}

const DEVANAGARI = /[ऀ-ॿ]+/g;

/** Value printed after a label: rest of the label line, or the next line if that is empty. Hindi text removed. */
function valueAfterLabel(text: string, label: RegExp): string | undefined {
  const m = label.exec(text);
  if (!m) return undefined;
  const after = text.slice(m.index + m[0].length).split('\n');
  for (const line of after.slice(0, 3)) {
    const clean = line.replace(DEVANAGARI, '').replace(/^[\s/:()\-.]+/, '').trim();
    if (clean) return clean;
  }
  return undefined;
}

function toNumber(v?: string): number | undefined {
  if (!v) return undefined;
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/** GeM dates are DD-MM-YYYY [HH:mm[:ss]] in IST. */
function toDate(v?: string): Date | undefined {
  if (!v) return undefined;
  const m = /(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v);
  if (!m) return undefined;
  const [, dd, mm, yyyy, hh = '00', mi = '00', ss = '00'] = m;
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+05:30`);
}
