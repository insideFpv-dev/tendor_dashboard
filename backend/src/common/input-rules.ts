/** Pure input rules, no dependencies, so they can be unit-tested on their own. */

/** Removes spaces, dashes and a +91 / 91 / 0 prefix: "+91 98765-43210" → "9876543210". */
export function normalisePhone(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const digits = v.replace(/[\s\-().]/g, '');
  return digits.replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');
}

/** Indian mobile number: 10 digits starting 6–9. */
export const INDIAN_PHONE = /^[6-9]\d{9}$/;
/** A person's name: letters (any script), spaces and . ' ( ) -, with at least 2 letters. */
export const PERSON_NAME = /^(?=(?:.*\p{L}){2})[\p{L}\s.'()-]+$/u;
/** A place: anything with at least 3 letters (so not just a phone number). */
export const PLACE = /^(?=(?:[^\p{L}]*\p{L}){3})[\s\S]+$/u;
/** GeM bid number, e.g. GEM/2026/B/8247394 */
export const GEM_BID_NO = /^GEM\/\d{4}\/[A-Z]\/\d+$/;
