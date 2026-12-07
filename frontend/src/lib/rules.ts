/**
 * Form checks, the same rules the API enforces (backend/src/common/input-rules.ts).
 * Each returns an error message, or '' when the value is fine (or still empty).
 */
export const INDIAN_PHONE = /^[6-9]\d{9}$/;
const PERSON_NAME = /^(?=(?:.*\p{L}){2})[\p{L}\s.'()-]+$/u;
const PLACE = /^(?=(?:[^\p{L}]*\p{L}){3})[\s\S]+$/u;
export const GEM_BID_NO = /^GEM\/\d{4}\/[A-Z]\/\d+$/;

/** "+91 98765-43210" → "9876543210" */
export const normalisePhone = (v: string) => v.replace(/[\s\-().]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');

export const phoneError = (v: string) =>
  !v.trim() ? '' : INDIAN_PHONE.test(normalisePhone(v)) ? '' : 'Enter a 10-digit mobile number, e.g. 98765 43210';
export const nameError = (v: string) => (!v.trim() ? '' : PERSON_NAME.test(v.trim()) ? '' : 'Enter a name (letters only)');
export const placeError = (v: string) => (!v.trim() ? '' : PLACE.test(v.trim()) ? '' : 'Enter a place name, not a number');
export const bidNoError = (v: string) => (!v.trim() ? '' : GEM_BID_NO.test(v.trim()) ? '' : 'Use the GeM format, e.g. GEM/2026/B/1234567');
export const amountError = (v: string, { min = 1, max = 1e13 } = {}) =>
  v === '' ? '' : Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max ? '' : `Enter an amount from ₹${min.toLocaleString('en-IN')}`;
export const rangeError = (v: string, min: number, max: number, unit = '') =>
  v === '' ? '' : Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max ? '' : `Enter a number from ${min} to ${max}${unit}`;
export const futureError = (isoValue: string | undefined) =>
  !isoValue ? '' : new Date(isoValue) > new Date() ? '' : 'Choose a date and time in the future';
