/**
 * Reads a supply order PDF's text (a GeM contract, or a buyer's own supply order letter) and finds
 * what the Add supply order form needs. Pure, so it's unit-tested. Every field is optional: what
 * isn't found stays empty and Sales types it in. Labels differ between buyers, so each field tries
 * several common labels; the first match wins.
 */

export interface OrderFields {
  orderNo?: string;
  gemContractNo?: string;
  orderDate?: string; // yyyy-mm-dd
  quantity?: number;
  orderValue?: number;
  warrantyMonths?: number;
  daysToDeliver?: number;
  deliveryCity?: string;
  deliveryState?: string;
}

const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const num = (s: string) => Number(s.replace(/[,\s]/g, ''));
/** An amount with Indian or western grouping; stops at a doubled number ("1,560,0001,560,000" → "1,560,000"). */
const AMT = String.raw`(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
const pad = (n: number) => String(n).padStart(2, '0');

/** "10-Dec-2026", "10 Dec 2026", "10/12/2026", "10.12.2026", "2026-12-10" → "2026-12-10" (day first, Indian style). */
export function parseDate(s: string): string | undefined {
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2]!)}-${pad(+m[3]!)}`;
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-./]+([A-Za-z]{3,9})[\s\-.,/]+(\d{2,4})/);
  const mo = m ? MONTHS[m[2]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[2]!.slice(0, 3).toLowerCase()] : undefined;
  if (m && mo) {
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    return `${y}-${pad(mo)}-${pad(+m[1]!)}`;
  }
  m = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m && +m[2]! >= 1 && +m[2]! <= 12 && +m[1]! >= 1 && +m[1]! <= 31) {
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    return `${y}-${pad(+m[2]!)}-${pad(+m[1]!)}`;
  }
  return undefined;
}

const DATE_RX = String.raw`(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)?[\s\-./]+[A-Za-z]{3,9}[\s\-.,/]+\d{2,4}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})`;

/** First capture of the first pattern that matches. */
function first(text: string, patterns: RegExp[]): string | undefined {
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) return m[1].trim();
  }
  return undefined;
}

export function parseSupplyOrder(raw: string): OrderFields {
  const text = raw.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\s&\s/g, ' and ');
  const flat = text.replace(/\n/g, ' ');
  const out: OrderFields = {};

  // GeM contract number: GEMC-511687712345678
  const gemc = flat.match(/\bGEMC-\d{8,}\b/i)?.[0];
  if (gemc) out.gemContractNo = gemc.toUpperCase();

  // Order number: the buyer's supply order / contract reference; a GeM contract's own number otherwise
  const orderNo = first(flat, [
    /Supply\s*Order\s*(?:No|Number)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-.()]{3,60}[A-Z0-9)])/i,
    /\bS\.?\s?O\.?\s*(?:No|Number)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-.()]{3,60}[A-Z0-9)])/i,
    /\b(?:Purchase\s*)?Order\s*(?:No|Number)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-.()]{3,60}[A-Z0-9)])/i,
    /Contract\s*(?:No|Number)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-.()]{3,60}[A-Z0-9)])/i,
  ]);
  if (orderNo && !/^(date|dated)$/i.test(orderNo)) out.orderNo = orderNo;
  else if (gemc) out.orderNo = gemc.toUpperCase();

  // Order date
  const dateStr = first(flat, [
    new RegExp(String.raw`Generated\s*Date[^0-9]{0,40}?${DATE_RX}`, 'i'), // GeM contract
    new RegExp(String.raw`(?:Supply\s*)?Order\s*Date\s*[:\-]?\s*${DATE_RX}`, 'i'),
    new RegExp(String.raw`\bDated?\s*[:\-]?\s*${DATE_RX}`, 'i'),
  ]);
  if (dateStr) out.orderDate = parseDate(dateStr);

  // Quantity
  const qty = first(text, [
    // GeM contract product row: "1 40 set 39,000 NA 1,560,000"
    /^\s*\d{1,3}\s+(\d[\d,]{0,7})\s+(?:sets?|nos?\.?|numbers?|units?|each|pcs|pieces|kits?|pairs?|lots?)\s+[\d,]+/im,
    // GeM consignee row: quantity, then delivery start and completion dates
    new RegExp(String.raw`(\d[\d,]{0,7})\s+${DATE_RX}\s+${DATE_RX}`, 'i'),
  ]) ?? first(flat, [
    /Ordered\s*Quantity\s*[:\-]?\s*(\d[\d,]{0,7})/i,
    /(?:Order|Total)\s*Quantity\s*[:\-]?\s*(\d[\d,]{0,7})/i,
    /\bQty\.?\s*[:\-]?\s*(\d[\d,]{0,7})\s*(?:Nos?|Units?|Each|Pcs|Sets?)?\b/i,
    /\bQuantity\s*[:\-]?\s*(\d[\d,]{0,7})/i,
  ]);
  if (qty && num(qty) > 0) out.quantity = num(qty);

  // Order value (₹)
  const value = first(flat, [
    new RegExp(String.raw`Total\s*(?:Order|Contract)\s*Value(?:\s*\(in\s*INR\))?[^0-9₹]{0,30}(?:₹|Rs\.?|INR)?\s*${AMT}`, 'i'),
    new RegExp(String.raw`Grand\s*Total[^0-9₹]{0,30}(?:₹|Rs\.?|INR)?\s*${AMT}`, 'i'),
    new RegExp(String.raw`Total\s*(?:Amount|Value|Cost)[^0-9₹]{0,30}(?:₹|Rs\.?|INR)?\s*${AMT}`, 'i'),
  ]);
  if (value && num(value) > 0) out.orderValue = Math.round(num(value));

  // Warranty: "Warranty: 24 months", "warranty of 2 years", "2 (Two) years warranty"
  const w = flat.match(/warranty[^.\n]{0,60}?(\d{1,3})\s*(?:\([A-Za-z ]+\)\s*)?(months?|years?|yrs?)/i)
    ?? flat.match(/(\d{1,3})\s*(?:\([A-Za-z ]+\)\s*)?(months?|years?|yrs?)\s*(?:comprehensive\s*|onsite\s*|on-site\s*)?warranty/i);
  if (w) out.warrantyMonths = /^y/i.test(w[2]!) ? +w[1]! * 12 : +w[1]!;

  // Days to deliver: "Delivery Days: 90", "within 60 days", "Delivery period: 90 days", or the completion date
  const days = first(flat, [
    /Delivery\s*Days\s*[:\-]?\s*(\d{1,4})/i,
    /Delivery\s*(?:Period|Schedule|Time)\s*[:\-]?\s*(?:within\s*)?(\d{1,4})\s*days/i,
    /(?:deliver(?:ed|y)?|supply|supplied)[^.\n]{0,60}?within\s*(\d{1,4})\s*(?:\([A-Za-z ]+\)\s*)?days/i,
    /within\s*(\d{1,4})\s*(?:\([A-Za-z ]+\)\s*)?days[^.\n]{0,40}(?:deliver|supply)/i,
  ]);
  if (days && +days > 0) out.daysToDeliver = +days;
  if (!out.daysToDeliver && out.orderDate) {
    // GeM consignee row ends with "Delivery Start After" and "Delivery To Be Completed By" dates
    const row = text.match(new RegExp(String.raw`\d[\d,]{0,7}\s+${DATE_RX}\s+${DATE_RX}`, 'i'));
    const done = row?.[2] ?? first(flat, [new RegExp(String.raw`Delivery\s*(?:Completion|Completed\s*by|Last)\s*Date\s*[:\-]?\s*${DATE_RX}`, 'i')]);
    const end = done ? parseDate(done) : undefined;
    if (end) {
      const d = Math.round((Date.parse(end) - Date.parse(out.orderDate)) / 86_400_000);
      if (d > 0) out.daysToDeliver = d;
    }
  }

  // Delivery place: a state named near Consignee / Delivery address (else anywhere after it); city from "City:" or the words before the state
  const findState = (where: string) => {
    let st: string | undefined;
    let at = Infinity;
    for (const s of STATES) {
      const i = where.search(new RegExp(`\\b${s.replace(/ /g, '\\s+')}\\b`, 'i'));
      if (i >= 0 && i < at) { at = i; st = s; }
    }
    return { st, at };
  };
  // The consignee's address first (GeM), then a delivery address, then anywhere in the order
  let scope = flat;
  let state: string | undefined;
  let best = Infinity;
  for (const rx of [/Consignee\s*Detail|Consignee/i, /Delivery\s*(?:Address|Place|Location|at)|Ship\s*to|Place\s*of\s*Delivery/i]) {
    const i = flat.search(rx);
    if (i < 0) continue;
    const r = findState(flat.slice(i, i + 900));
    if (r.st) { scope = flat.slice(i, i + 900); state = r.st; best = r.at; break; }
  }
  if (!state) ({ st: state, at: best } = findState(flat));
  if (state) {
    out.deliveryState = state;
    const city = first(scope, [/\bCity\s*[:\-]\s*([A-Za-z][A-Za-z .]{1,40}?)(?=\s*(?:,|District|State|Pin|PIN|\d|$))/i])
      ?? scope.slice(0, best).match(/([A-Z][A-Za-z.]+(?:\s[A-Z][A-Za-z.]+)?)\s*[,\-]?\s*(?:\(?\s*Dist(?:rict)?\.?\s*[A-Za-z ]+\)?\s*[,\-]?\s*)?$/)?.[1];
    if (city && !STATES.some((s) => s.toLowerCase() === city.toLowerCase()) && !/consignee|address|delivery/i.test(city)) out.deliveryCity = city.trim();
  }
  return out;
}
