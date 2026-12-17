/**
 * Reads the standard drone specs out of a tender's technical specification
 * (range, flight time, payload, weight, speed, altitude, wind, temperature, warranty, IP rating).
 *
 * The text usually comes from OCR of a scanned or photographed page, so it is noisy: table borders
 * read as "|", a label can wrap onto the next line, and a digit or a decimal point can go missing.
 * The text may hold several OCR passes of the same page. Every match is a vote; the value with the
 * most votes wins, so one bad pass doesn't decide the value. Units are converted to the ones the
 * dashboard shows (km, min, kg, km/h, m, °C, years). Sales checks and corrects the result.
 */

export type SpecKey =
  | 'rangeKm' | 'flightTimeMin' | 'payloadKg' | 'weightKg' | 'maxSpeedKmph'
  | 'altitudeM' | 'windKmph' | 'tempMinC' | 'tempMaxC' | 'warrantyYears' | 'ipRating';

/** ≥ when the spec says "minimum / more than / at least", ≤ for "up to / less than / not more than". */
export type SpecBound = '≥' | '≤';

export interface SpecValue {
  value: number | string;
  bound?: SpecBound;
  /** The line the value was read from, so Sales can check it against the PDF. */
  line?: string;
}

export type Specs = Partial<Record<SpecKey, SpecValue>>;

/**
 * The standard specs the dashboard keeps (order and labels as shown). All are required before the bid
 * goes to Tech. The parser also reads speed, wind, warranty and IP rating, but those aren't kept.
 */
export const SPEC_FIELDS: { key: SpecKey; label: string; unit: string }[] = [
  { key: 'rangeKm', label: 'Range', unit: 'km' },
  { key: 'flightTimeMin', label: 'Flight time', unit: 'min' },
  { key: 'payloadKg', label: 'Payload', unit: 'kg' },
  { key: 'weightKg', label: 'Weight / MTOW', unit: 'kg' },
  { key: 'altitudeM', label: 'Operating altitude', unit: 'm' },
  { key: 'tempMinC', label: 'Min temperature', unit: '°C' },
  { key: 'tempMaxC', label: 'Max temperature', unit: '°C' },
];

/** Only the kept specs, from a parse. */
export function standardSpecs(all: Specs): Specs {
  const out: Specs = {};
  for (const { key } of SPEC_FIELDS) if (all[key]) out[key] = all[key];
  return out;
}

/** Labels of the required specs that are still empty ([] = complete). */
export function specsMissing(specs: unknown): string[] {
  const s = (specs ?? {}) as Record<string, { value?: unknown } | undefined>;
  const empty = (k: SpecKey) => s[k]?.value == null || s[k]?.value === '';
  const out = SPEC_FIELDS.filter(({ key }) => key !== 'tempMinC' && key !== 'tempMaxC' && empty(key)).map((f) => f.label);
  if (empty('tempMinC') || empty('tempMaxC')) out.push('Operating temperature');
  return out;
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const END = String.raw`(?![a-z])`; // "m" must not be the start of "mins", "mah", "mhz"…

const LENGTH: Record<string, number> = { km: 1, m: 0.001, ft: 0.0003048 };
const lengthUnit = (u: string) =>
  /^k/i.test(u) ? 'km' : /^f/i.test(u) ? 'ft' : 'm';
const LENGTH_RE = String.raw`(kilomet(?:er|re)s?|kms?|mtrs?|met(?:er|re)s?|m|ft|feet)${END}`;

const MASS_RE = String.raw`(kgs?|kilo(?:gram)?s?|gms?|grams?|g)${END}`;
const massKg = (n: number, u: string) => (/^k/i.test(u) ? n : n / 1000);

const TIME_RE = String.raw`(minutes?|mins?|hours?|hrs?)${END}`;
const timeMin = (n: number, u: string) => (/^h/i.test(u) ? n * 60 : n);

const SPEED_RE = String.raw`(kmph|km\s?\/\s?hr?|kmh|kph|m\s?\/\s?s|met(?:er|re)s?\s?\/\s?sec(?:ond)?|knots?|kts|kn)${END}`;
const speedKmph = (n: number, u: string) =>
  /^kn|^kt/i.test(u) ? n * 1.852 : /^m/i.test(u) ? n * 3.6 : n;

const round = (n: number) => Math.round(n * 100) / 100;

const BOUND_MIN = /\b(min(?:imum)?|more than|at ?least|not less than|above|greater than)\b|>|≥/i;
const BOUND_MAX = /\b(up ?to|upto|less than|not more than|not exceeding|below|within|max(?:imum)?)\b|<|≤/i;
const boundOf = (between: string): SpecBound | undefined =>
  BOUND_MIN.test(between) ? '≥' : BOUND_MAX.test(between) ? '≤' : undefined;

interface Rule {
  key: SpecKey;
  /** Keywords with a weight: a specific name counts more than a bare word. */
  keys: [RegExp, number][];
  /** Lines that use a keyword for something else. */
  skip?: RegExp;
  /** A line before or after that matches this holds a different spec's value. */
  notNear?: RegExp;
  unit: string;
  convert: (n: number, unit: string) => number;
  /** Plausible range after conversion; anything outside is an OCR slip or a different number. */
  min: number;
  max: number;
}

const RULES: Rule[] = [
  {
    key: 'rangeKm',
    keys: [
      [/\b(linear|operation(?:al)?|operating|flight|mission|effective)\s+range\b/i, 3],
      [/\brange\s+of\s+operation\b/i, 3],
      [/\bradius\b/i, 3],
      [/\brange\b/i, 0.5],
    ],
    skip: /frequen|temperat|video|transmission|communication|telemetry|camera|zoom|voltage|radio|\bfov\b|detection/i,
    unit: LENGTH_RE,
    convert: (n, u) => n * LENGTH[lengthUnit(u)],
    min: 0.1, max: 500,
  },
  {
    key: 'flightTimeMin',
    keys: [[/\bendurance\b/i, 3], [/\b(flight|flying|hover(?:ing)?|air)\s*time\b/i, 3]],
    skip: /battery backup|backup|charging|charge time|deployment/i,
    unit: TIME_RE,
    convert: timeMin,
    min: 1, max: 1440,
  },
  {
    key: 'payloadKg',
    keys: [[/\bpay\s?load\b/i, 3]],
    skip: /without\s+pay\s?load|camera|characteristics/i,
    notNear: /weight|without/i,
    unit: MASS_RE,
    convert: massKg,
    min: 0.01, max: 500,
  },
  {
    key: 'weightKg',
    keys: [
      [/\bmtow\b|max(?:imum)?\.?\s+take.?off\s+weight|all.?up\s+weight|\bauw\b|gross\s+weight/i, 3],
      [/weight\s+without\b|empty\s+weight|dry\s+weight/i, 2],
      [/\b(drone|uav|aircraft|total)\s+weight\b/i, 1],
    ],
    skip: /battery|frame|props?\b|camera|controller|\bgcs\b|remote/i,
    unit: MASS_RE,
    convert: massKg,
    min: 0.05, max: 1000,
  },
  {
    key: 'maxSpeedKmph',
    keys: [[/\b(max(?:imum)?|top|cruise|cruising)\.?\s*speed\b/i, 3], [/\bspeed\b/i, 1]],
    skip: /\bmin(?:imum)?\.?\s*speed|wind|data|transfer|shutter|fan/i,
    unit: SPEED_RE,
    convert: speedKmph,
    min: 5, max: 1000,
  },
  {
    key: 'altitudeM',
    keys: [
      [/\b(max(?:imum)?|operating|operational|flight|service)\s+(flight\s+)?(altitude|ceiling)\b/i, 3],
      [/\b(altitude|ceiling)\b/i, 1],
    ],
    skip: /launch|hold|amsl|take.?off/i,
    unit: LENGTH_RE,
    convert: (n, u) => n * LENGTH[lengthUnit(u)] * 1000,
    min: 5, max: 10000,
  },
  {
    key: 'windKmph',
    keys: [[/\bwind\b/i, 3]],
    unit: SPEED_RE,
    convert: speedKmph,
    min: 5, max: 200,
  },
];

const WORD_NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Cleans one OCR line: table borders and stray symbols to spaces, one space between words. */
const clean = (s: string) =>
  s
    // A tolerance is dropped: "35 (+) 5 Knots", "35 ± 5 knots" → "35 Knots"
    .replace(/(\d)\s*(?:\(\s*[+±]\s*\)|±|\+\s*\/\s*-|®)\s*\d+(?:\.\d+)?/g, '$1')
    .replace(/[|[\]{}“”"‘’`~_]/g, ' ').replace(/—|–/g, '-').replace(/\s+/g, ' ').trim();

type Votes = Map<string, { score: number; value: number | string; bound?: SpecBound; line: string; first: number }>;

function vote(votes: Votes, value: number | string, weight: number, bound: SpecBound | undefined, line: string, order: number) {
  const k = String(value);
  const v = votes.get(k);
  if (v) {
    v.score += weight;
    if (!v.bound && bound) v.bound = bound;
  } else votes.set(k, { score: weight, value, bound, line, first: order });
}

function winner(votes: Votes): SpecValue | undefined {
  let best: { score: number; value: number | string; bound?: SpecBound; line: string; first: number } | undefined;
  for (const v of votes.values()) {
    if (!best || v.score > best.score || (v.score === best.score && v.first < best.first)) best = v;
  }
  return best && { value: best.value, ...(best.bound ? { bound: best.bound } : {}), line: best.line.slice(0, 160) };
}

/**
 * The value for a keyword: first on the same line after the keyword, else on the next line, else
 * on the line before (a label that wraps leaves its value on the label's first line).
 */
function findValue(lines: string[], i: number, afterKey: number, rule: Rule):
  { n: number; unit: string; bound?: SpecBound; line: string; weight: number } | undefined {
  const re = new RegExp(String.raw`${NUM}\s?${rule.unit}`, 'i');
  const tries: [string, number, number][] = [
    [lines[i].slice(afterKey), 1, i],
    [lines[i + 1] ?? '', 0.6, i + 1],
    [lines[i - 1] ?? '', 0.4, i - 1],
  ];
  for (const [text, weight, at] of tries) {
    if (at !== i && (rule.skip?.test(text) || rule.notNear?.test(text))) continue;
    // A neighbouring line that names a different spec holds that spec's value, not this one's
    if (at !== i && RULES.some((r) => r !== rule && r.keys.some(([k, w]) => w >= 3 && k.test(text)))) continue;
    const m = re.exec(text);
    if (!m) continue;
    const n = Number(m[1]);
    const before = text.slice(0, m.index);
    return { n, unit: m[2], bound: boundOf(before.slice(-40)), line: lines[at], weight };
  }
  return undefined;
}

export function parseSpecs(text: string): Specs {
  const lines = text.split(/\r?\n/).map(clean).filter((l) => l.length > 1);
  const out: Specs = {};

  for (const rule of RULES) {
    // Votes kept per keyword weight: a bare word ("range" in a page heading) only counts when no
    // specific name ("operation linear range") gave a value anywhere in the document
    const tiers = new Map<number, Votes>();
    lines.forEach((line, i) => {
      if (rule.skip?.test(line)) return;
      let keyWeight = 0;
      let afterKey = 0;
      for (const [k, w] of rule.keys) {
        const m = k.exec(line);
        if (m && w > keyWeight) { keyWeight = w; afterKey = m.index + m[0].length; }
      }
      if (!keyWeight) return;
      const found = findValue(lines, i, afterKey, rule);
      if (!found) return;
      const value = round(rule.convert(found.n, found.unit));
      if (value < rule.min || value > rule.max) return;
      if (!tiers.has(keyWeight)) tiers.set(keyWeight, new Map());
      vote(tiers.get(keyWeight)!, value, found.weight, found.bound, found.line, i);
    });
    const top = Math.max(0, ...tiers.keys());
    const best = top ? winner(tiers.get(top)!) : undefined;
    if (best) out[rule.key] = best;
  }

  // Operating temperature: "-20 to +40", "Minus 20 degree … Plus 40 degree", "-10°C to 40°C"
  {
    const lo: Votes = new Map();
    const hi: Votes = new Map();
    lines.forEach((line, i) => {
      if (!/temperat/i.test(line) || /battery|charging|storage/i.test(line)) return;
      const block = [line.replace(/^.*?temperat\w*/i, ''), lines[i + 1] ?? '', lines[i + 2] ?? '', lines[i + 3] ?? '']
        .join(' ')
        // "Minus 20 degree ± 5": the tolerance after the unit isn't a second temperature
        .replace(/(deg\w*|°\s*c?|º\s*c?)\s*(?:\(\s*[+±]\s*\)|±|\+)\s*\d+/gi, '$1');
      const nums = [...block.matchAll(/(minus|plus|[-−+])?\s*(\d{1,2})(?:\.\d+)?\s*(?:°|º|deg|degree|c\b)/gi)]
        .map((m) => (/minus|-|−/i.test(m[1] ?? '') ? -1 : 1) * Number(m[2]));
      if (nums.length < 2) return;
      const [a, b] = [Math.min(...nums.slice(0, 2)), Math.max(...nums.slice(0, 2))];
      if (a < -60 || b > 80 || a === b) return;
      vote(lo, a, 1, undefined, line, i);
      vote(hi, b, 1, undefined, line, i);
    });
    const a = winner(lo);
    const b = winner(hi);
    if (a) out.tempMinC = a;
    if (b) out.tempMaxC = b;
  }

  // Warranty in years: "3 years", "Three Years", "36 months"
  {
    const votes: Votes = new Map();
    lines.forEach((line, i) => {
      if (!/warrant/i.test(line)) return;
      const block = `${line.replace(/^.*?warrant\w*/i, '')} ${lines[i + 1] ?? ''}`;
      const m = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:\(\w+\)\s*)?(years?|yrs?|months?)\b/i.exec(block);
      if (!m) return;
      const n = /^\d/.test(m[1]) ? Number(m[1]) : WORD_NUMS[m[1].toLowerCase()];
      const years = /^m/i.test(m[2]) ? round(n / 12) : n;
      if (years > 0 && years <= 15) vote(votes, years, 1, undefined, line, i);
    });
    const best = winner(votes);
    if (best) out.warrantyYears = best;
  }

  // IP rating: "IP 53", "IP-67"
  {
    const votes: Votes = new Map();
    lines.forEach((line, i) => {
      const m = /\bIP\s?-?([0-6][0-9])\b/.exec(line);
      if (m) vote(votes, `IP${m[1]}`, 1, undefined, line, i);
    });
    const best = winner(votes);
    if (best) out.ipRating = best;
  }

  return out;
}
