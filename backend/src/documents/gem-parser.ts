/**
 * Reads the text of a GeM bid document. GeM PDFs are text-based and bilingual
 * ("English label/Hindi label  value"), so pattern matching on the English label works.
 *
 * No dependencies, so it can be unit-tested on its own.
 * Tuned against a real GeM bid (GEM/2026/B/8247394, see test/fixtures). In real PDFs the
 * Hindi text comes out garbled and a value is often on a later line than its label.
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
  // More from the bid (rebuild brief Part E). Optional: not listed as "missing" when absent.
  bidOpeningAt?: Date;
  offerValidityDays?: number;
  deliveryMonths?: number;
  ministry?: string;
  department?: string;
  organisation?: string;
  reverseAuction?: boolean;
  raRule?: string;
  bidType?: string;
  pastPerformancePct?: number;
  experienceYears?: number;
  miiClass1Required?: boolean;
  mseRelaxation?: boolean;
  startupRelaxation?: boolean;
}

/** Read when present; a bid without them isn't "missing" anything. */
const EXTRA_FIELDS: (keyof ExtractedBid)[] = [
  'bidOpeningAt', 'offerValidityDays', 'deliveryMonths', 'ministry', 'department', 'organisation', 'reverseAuction', 'raRule',
  'bidType', 'pastPerformancePct', 'experienceYears', 'miiClass1Required', 'mseRelaxation', 'startupRelaxation',
];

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
    bidNo:
      match(t, /Bid Number[\s\S]{0,80}?(GEM\/\d{4}\/[A-Z]\/\d+)/i) ??
      match(t, /(GEM\/\d{4}\/[A-Z]\/\d+)/),
    bidReleaseDate: toDate(match(t, /Dated[^\d\n]*(\d{2}-\d{2}-\d{4})/i)),
    // Same line, short gap, so a missing value isn't filled from the next label's value.
    bidEndDate: toDate(match(t, new RegExp(`Bid End Date\\/Time[^\\d\\n]{0,40}${DATE_TIME}`, 'i'))),
    quantity: toNumber(match(t, /Total Quantity[^\d\n]{0,15}([\d,]+)/i)),
    itemCategory: valueAfterLabel(t, /Item Category/i),
    emdAmount: toNumber(match(t, /EMD Amount[^\d]*([\d,]+(?:\.\d+)?)/i)),
    epbgPercent: toNumber(match(t, /ePBG Percentage[^\d]*([\d.]+)/i)),
    epbgDuration: toNumber(match(t, /Duration of ePBG(?:\s+required)?[^\d]{0,60}(\d+)/i)),
    ...preBid(t),
    ...splitBeneficiary(beneficiary(t)),
    ...extras(t),
  };
  fields.deliveryMonths = deliveryMonths(t, fields.quantity);
  for (const k of EXTRA_FIELDS) if (fields[k] === undefined || fields[k] === '') delete fields[k];

  const missing = ALL_FIELDS.filter((k) => fields[k] === undefined || fields[k] === '');
  return { fields, missing, rawText: t };
}

/** The rest of the line after an English label, without garbled Hindi or stray symbols. */
function sameLine(t: string, label: RegExp): string | undefined {
  const m = new RegExp(label.source + String.raw`\s*([^\n]*)`, 'i').exec(t);
  const v = m?.[1]?.replace(DEVANAGARI, '').replace(/^[\s/:\-.]+/, '').trim();
  return v && !/^\*+$/.test(v) ? v : undefined;
}
const yesNo = (v: string | undefined) => (v === undefined ? undefined : /^yes/i.test(v) ? true : /^no/i.test(v) ? false : undefined);

/**
 * Delivery time in months, from the consignee table's "Delivery Days" column. The PDF text runs
 * the row's cells together ("…Dehradun100030" = quantity 1000, 30 days), so the days are what
 * follows the quantity. 30 days = 1 month, kept to one decimal.
 */
function deliveryMonths(t: string, quantity: number | undefined): number | undefined {
  const at = t.search(/Delivery\s*Days/i);
  if (at < 0 || !quantity) return undefined;
  const row = new RegExp(`${quantity}(\\d{1,4})(?!\\d)`).exec(t.slice(at, at + 600).replace(/,/g, ''));
  const days = row ? Number(row[1]) : NaN;
  if (!(days > 0 && days <= 1500)) return undefined;
  return Math.round((days / 30) * 10) / 10;
}

/** Ministry, RA, bid type, experience, MII/MSE/startup… (rebuild brief Part E) */
function extras(t: string): Partial<ExtractedBid> {
  return {
    bidOpeningAt: toDate(match(t, new RegExp(`Bid Opening\\s*Date\\/Time[^\\d]{0,40}${DATE_TIME}`, 'i'))),
    offerValidityDays: toNumber(match(t, /Bid Offer\s*Validity[^\d]{0,40}(\d+)\s*\(Days\)/i)),
    ministry: sameLine(t, /Ministry\/State Name/),
    department: sameLine(t, /Department Name/),
    organisation: sameLine(t, /Organisation Name/),
    reverseAuction: yesNo(sameLine(t, /Bid to RA enabled/)),
    raRule: sameLine(t, /RA Qualification Rule/),
    bidType: sameLine(t, /Type of Bid/),
    pastPerformancePct: toNumber(match(t, /Past Performance\s*(\d+)\s*%/i)),
    experienceYears: toNumber(match(t, /Years of Past Experience Required[\s\S]{0,80}?(\d+)\s*Year/i)),
    miiClass1Required: yesNo(match(t, /participation only from Class 1\s*\/\s*Class 2[\s\S]{0,400}?\n(Yes|No)\b/i)),
    mseRelaxation: yesNo(match(t, /MSE\s*Relaxation for Years Of Experience\s*(Yes|No)/i)),
    startupRelaxation: yesNo(match(t, /Startup\s*Relaxation for Years Of Experience\s*(Yes|No)/i)),
  };
}

/**
 * Reads both versions of the text and combines them, field by field:
 * the reading-order text (built from positions) wins, the stored-order text fills gaps.
 * Reading order is right for edited PDFs; stored order is better for multi-line labels
 * and the pre-bid table, where columns interleave.
 */
export function parseGemBid(storedText: string, readingOrderText?: string): ExtractionResult {
  const stored = parseGemBidText(storedText);
  if (!readingOrderText) return stored;
  const reading = parseGemBidText(readingOrderText).fields;
  const fields: ExtractedBid = { ...stored.fields };
  for (const k of [...ALL_FIELDS, ...EXTRA_FIELDS]) {
    const v = reading[k];
    if (v !== undefined && v !== '') (fields as Record<string, unknown>)[k] = v;
  }
  const missing = ALL_FIELDS.filter((k) => fields[k] === undefined || fields[k] === '');
  return { fields, missing, rawText: stored.rawText };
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
  return text
    .replace(/\r/g, '')
    // Garbled Hindi from pdf-parse comes out as control characters; drop them.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[ \t]+/g, ' ');
}

const DATE_TIME_RE = new RegExp(DATE_TIME);
/** A page footer GeM prints between lines, e.g. "5 / 12" */
const PAGE_MARK = /^\d{1,3}\s*\/\s*\d{1,3}$/;
const LINE_STOP = /[\u0900-\u097F]|\(\s*\d+\s*Units?\s*\)|Bid splitting/i;

/**
 * Lines that make up a value: the rest of the label line, then following lines,
 * stopping at a blank line, Hindi text, the next section or after `max` lines.
 * Lines ending in "-" are joined without a space ("Contact Number-9996320678").
 */
function collectLines(lines: string[], max: number, skip: (l: string) => boolean = () => false): string | undefined {
  const out: string[] = [];
  let paged = false; // just passed a page footer ("5 / 12"): the blank lines around it aren't the end
  for (const raw of lines) {
    const line = raw.trim();
    if (PAGE_MARK.test(line)) { paged = true; continue; }
    if (!line && paged) continue;
    paged = false;
    if ((!out.length && !line) || (line && skip(line))) continue;
    if (!line || LINE_STOP.test(line) || /^\(.*\)$/.test(line)) break;
    out.push(line);
    if (out.length >= max) break;
  }
  if (!out.length) return undefined;
  return out.reduce((acc, l) => (acc.endsWith('-') ? acc + l : `${acc} ${l}`)).trim();
}

/**
 * Pre-bid block. Two layouts seen:
 *   "Pre-Bid Date and Time … 10-12-2026 11:00:00" / "Pre-Bid Venue … Hall A"   (one per line)
 *   "Pre-Bid\nDate and Time\n…/Pre-Bid Venue\n04-12-2026 12:00:00\n<venue>\n<phone>" (real GeM)
 */
function preBid(t: string): Pick<ExtractedBid, 'prebidDateTime' | 'prebidVenue'> {
  const label = /Pre-?\s*Bid\s+Date\s+and\s+Time/i.exec(t);
  if (!label) return {};
  const after = t.slice(label.index + label[0].length);
  const prebidDateTime = toDate(match(after.slice(0, 300), DATE_TIME_RE));

  const venueLabel = /Pre-?\s*Bid\s+Venue/i.exec(after);
  if (!venueLabel) return { prebidDateTime };
  const lines = after.slice(venueLabel.index + venueLabel[0].length).split('\n');
  lines[0] = lines[0].replace(DEVANAGARI, '').replace(/^[\s/:()\-.]+/, '');
  // Skip the date line and, in reading order, the "Date and Time" label that lands here.
  const prebidVenue = collectLines(lines, 4, (l) =>
    new RegExp(`^${DATE_TIME}$`).test(l) || /^Date and Time$/i.test(l));
  return { prebidDateTime, prebidVenue };
}

/**
 * "Beneficiary :" block. Needs the colon so the sentence "…in favour of Beneficiary, wherever…"
 * is not mistaken for it. Skips a "Consignee" heading line; stops before the "(contact name)" line.
 */
function beneficiary(t: string): string | undefined {
  const m = /Beneficiary[^\n,]{0,30}:/i.exec(t);
  if (!m) return undefined;
  const lines = t.slice(m.index + m[0].length).split('\n');
  lines[0] = lines[0].replace(DEVANAGARI, '');
  return collectLines(lines, 3, (l) => /^(Consignee|Buyer)$/i.test(l));
}

function match(text: string, re: RegExp): string | undefined {
  return re.exec(text)?.[1]?.trim();
}

const DEVANAGARI = /[ऀ-ॿ]+/g;
const DEVANAGARI_ANY = /[ऀ-ॿ]/;

/** Value printed after a label: rest of the label line, or the next line if that is empty. Hindi text removed. */
function valueAfterLabel(text: string, label: RegExp): string | undefined {
  const m = label.exec(text);
  if (!m) return undefined;
  const after = text.slice(m.index + m[0].length).split('\n');
  for (const [i, line] of after.slice(0, 3).entries()) {
    if (i > 0 && DEVANAGARI_ANY.test(line)) return undefined; // next label, not a value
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
