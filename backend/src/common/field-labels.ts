/**
 * Field names as people see them on screen, so API errors read
 * "2IC phone must be a 10-digit Indian mobile number" instead of "secondInChargePhone must…".
 */
export const FIELD_LABELS: Record<string, string> = {
  bidNo: 'Bid No', bidReleaseDate: 'Bid Publish Date', bidEndDate: 'Bid Submission Deadline', bidOpeningAt: 'Bid Live Date and Time', quantity: 'Quantity',
  itemCategory: 'Item category', emdAmount: 'EMD amount', epbgPercent: 'ePBG %', epbgDuration: 'ePBG duration',
  customerName: 'Customer name', customerAddress: 'Customer address', prebidDateTime: 'Pre-bid date and time',
  prebidVenue: 'Pre-bid venue', reason: 'Reason', reviewOn: 'Review date',
  secondInChargeName: '2IC name', secondInChargePhone: '2IC phone', coName: 'CO name', coPhone: 'CO phone',
  prebidSkipReason: 'Reason for not attending', quotedPrice: 'Quoted price', tecDateTime: 'TEC from', tecDateTo: 'TEC to',
  tecVenue: 'TEC venue', description: 'Item description', make: 'Manufacturer / Brand', unitCost: 'Unit cost',
  costPrice: 'Cost price', projectManagerId: 'Project manager', bidderName: 'Bidder name',
  disqualifyReason: 'Reason for disqualification', finalPrice: 'Final price', orderNo: 'Order no',
  orderDate: 'Order date', durationMonths: 'Duration (months)', email: 'Email', password: 'Password', name: 'Name',
};

/** "secondInChargePhone must be …" → "2IC phone must be …" (first word only). */
export function humaniseError(msg: string): string {
  const m = /^(?:[\w.]+\.)?(\w+)(\s[\s\S]*)$/.exec(msg); // nested errors look like "items.0.quantity must…"
  if (!m) return msg;
  const label = FIELD_LABELS[m[1]!];
  return label ? label + m[2] : msg;
}
