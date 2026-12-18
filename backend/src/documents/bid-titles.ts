import { BID_DOCUMENT_TITLES } from './document-rules';

/**
 * Bid document type from its file name, e.g. "turnover-CA.pdf" gives the turnover certificate;
 * otherwise the file name without its extension. Same rules as the upload box in the dashboard.
 */
export function guessBidTitle(fileName: string): string {
  const n = fileName.toLowerCase();
  const rules: [RegExp, string][] = [
    [/oem.*turnover|turnover.*oem/, 'OEM Annual Turnover'],
    [/turnover|\bca\b/, 'Bidder turnover (CA certificate, last 3 years)'],
    [/past.?perf|performance.?cert/, 'Past Performance (Order + Performance Certificate)'],
    [/experience|supply.?order/, 'Experience (Supply Orders, Last 3 Years)'],
    [/oem|authori[sz]ation/, 'OEM Authorisation / OEM Declaration'],
    [/mii|make.?in.?india|local.?content|class.?1/, 'Make in India Class-1 local content certificate'],
    [/dpiit|startup/, 'DPIIT Startup Recognition'],
    [/technical|boq|datasheet|compliance/, 'Technical Bid (BoQ Compliance, Datasheet)'],
  ];
  const hit = rules.find(([re]) => re.test(n));
  return hit && (BID_DOCUMENT_TITLES as readonly string[]).includes(hit[1]) ? hit[1] : fileName.replace(/\.[^.]+$/, '');
}
