/**
 * Field names as people see them on screen, so API errors read
 * "2IC phone must be a 10-digit Indian mobile number" instead of "secondInChargePhone must…".
 */
export const FIELD_LABELS: Record<string, string> = {
  bidNo: 'Bid No', bidReleaseDate: 'Bid Publish Date', bidEndDate: 'Bid Submission Deadline', bidOpeningAt: 'Bid Live Date and Time', quantity: 'Quantity',
  itemCategory: 'Item Category', emdAmount: 'EMD Amount', epbgPercent: 'ePBG %', epbgDuration: 'ePBG duration',
  customerName: 'Customer Name', customerAddress: 'Customer Address', prebidDateTime: 'Pre-Bid Date and Time',
  prebidVenue: 'Pre-Bid Venue', reason: 'Reason', reviewOn: 'Review Date',
  secondInChargeName: '2IC name', secondInChargePhone: '2IC phone', coName: 'CO Name', coPhone: 'CO Phone',
  prebidSkipReason: 'Reason for Not Attending', quotedPrice: 'Quoted Price', tecDateTime: 'TEC From', tecDateTo: 'TEC To',
  tecVenue: 'TEC Venue', description: 'Item Description', make: 'Manufacturer / Brand', unitCost: 'Unit Cost',
  costPrice: 'Cost Price', projectManagerId: 'Project Manager', bidderName: 'Bidder Name',
  disqualifyReason: 'Reason for Disqualification', finalPrice: 'Final Price', orderNo: 'Order No',
  orderDate: 'Order Date', durationMonths: 'Duration (months)', email: 'Email', password: 'Password', name: 'Name',
};

/** "secondInChargePhone must be …" → "2IC phone must be …" (first word only). */
export function humaniseError(msg: string): string {
  const m = /^(?:[\w.]+\.)?(\w+)(\s[\s\S]*)$/.exec(msg); // nested errors look like "items.0.quantity must…"
  if (!m) return msg;
  const label = FIELD_LABELS[m[1]!];
  return label ? label + m[2] : msg;
}
