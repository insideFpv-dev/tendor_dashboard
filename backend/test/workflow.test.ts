// Run: npx tsx --test test/workflow.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addMonths } from '../src/common/dates';
import { fmtIst, fmtIstDate } from '../src/common/ist';
import * as webIst from '../../frontend/src/lib/ist';
import { parseGemBid, parseGemBidText, splitBeneficiary } from '../src/documents/gem-parser';
import { layoutText } from '../src/documents/pdf-layout';
import { rankBidders, resultOutcome } from '../src/tenders/workflow';

test('beneficiary: text before first comma is customer name', () => {
  assert.deepEqual(splitBeneficiary('Indian Army, 12 Corps HQ, Jodhpur, Rajasthan'), {
    customerName: 'Indian Army',
    customerAddress: '12 Corps HQ, Jodhpur, Rajasthan',
  });
  assert.deepEqual(splitBeneficiary('Only Name'), { customerName: 'Only Name' });
});

test('delivery date = order date + duration in months', () => {
  // IST midnight 5 Dec 2026 + 3 months = IST midnight 5 Mar 2027, on any server time zone
  assert.equal(addMonths(new Date('2026-12-05T00:00:00+05:30'), 3).toISOString(), new Date('2027-03-05T00:00:00+05:30').toISOString());
  assert.equal(addMonths(new Date('2027-01-31T00:00:00+05:30'), 1).toISOString(), new Date('2027-02-28T00:00:00+05:30').toISOString());
});

test('L1 is our company → WON', () => {
  const ranked = rankBidders([
    { bidderName: 'Competitor A', finalPrice: 120000 },
    { bidderName: 'Inside FPV', isOurCompany: true, finalPrice: 100000 },
    { bidderName: 'Competitor B', finalPrice: 110000 },
  ]);
  assert.deepEqual(ranked.map((b) => [b.bidderName, b.rank]), [
    ['Inside FPV', 1], ['Competitor B', 2], ['Competitor A', 3],
  ]);
  assert.equal(resultOutcome(true, ranked), 'WON');
});

test('someone else is L1 → LOST; not qualified → DISQUALIFIED', () => {
  const ranked = rankBidders([
    { bidderName: 'Competitor A', finalPrice: 90000 },
    { bidderName: 'Inside FPV', isOurCompany: true, finalPrice: 100000 },
  ]);
  assert.equal(resultOutcome(true, ranked), 'LOST');
  assert.equal(resultOutcome(false, ranked), 'DISQUALIFIED');
});

test('parses a GeM-style bid text', () => {
  const sample = [
    'Bid Number/बोली क्रमांक (बिड संख्या): GEM/2026/B/1234567',
    'Dated/दिनांक : 01-12-2026',
    'Bid End Date/Time/बिड बंद होने की तारीख/समय 21-12-2026 15:00:00',
    'Total Quantity/कुल मात्रा 10',
    'Item Category/मद केटेगरी Drone Kit',
    'EMD Amount/ईएमडी राशि 50,000',
    'ePBG Percentage(%)/ईपीबीजी प्रतिशत (%) 3.00',
    'Duration of ePBG required (Months)/ईपीबीजी की आवश्यक अवधि (माह). 14',
    'Pre-Bid Date and Time/पूर्व-बोली दिनांक और समय 10-12-2026 11:00:00',
    'Pre-Bid Venue/पूर्व-बोली स्थल Conference Hall, Block A',
    'Beneficiary/लाभार्थी :',
    'Indian Army, 12 Corps HQ, Jodhpur',
  ].join('\n');
  const { fields, missing } = parseGemBidText(sample);
  assert.equal(fields.bidNo, 'GEM/2026/B/1234567');
  assert.equal(fields.quantity, 10);
  assert.equal(fields.itemCategory, 'Drone Kit');
  assert.equal(fields.emdAmount, 50000);
  assert.equal(fields.epbgPercent, 3);
  assert.equal(fields.epbgDuration, 14);
  assert.equal(fields.prebidVenue, 'Conference Hall, Block A');
  assert.equal(fields.customerName, 'Indian Army');
  assert.equal(fields.customerAddress, '12 Corps HQ, Jodhpur');
  assert.equal(fields.bidEndDate?.toISOString(), '2026-12-21T09:30:00.000Z');
  assert.deepEqual(missing, []);
});

test('parses a real GeM bid (GEM/2026/B/8247394, garbled Hindi, values on later lines)', () => {
  const text = readFileSync(join(__dirname, 'fixtures', 'gem-fpv-drone.txt'), 'utf8');
  const { fields, missing } = parseGemBidText(text);
  assert.equal(fields.bidNo, 'GEM/2026/B/8247394');
  assert.equal(fields.bidReleaseDate?.toISOString(), '2026-11-26T18:30:00.000Z'); // 27-11-2026 IST
  assert.equal(fields.bidEndDate?.toISOString(), '2026-12-18T08:30:00.000Z'); // 18-12-2026 14:00 IST
  assert.equal(fields.quantity, 1000);
  assert.equal(fields.itemCategory, 'FPV Drone');
  assert.equal(fields.emdAmount, 2700000);
  assert.equal(fields.epbgPercent, 5);
  assert.equal(fields.epbgDuration, 38);
  assert.equal(fields.customerName, '3 NAGA Regt');
  assert.equal(fields.customerAddress, '116 Inf Bde, Birpur Cantt, Dehradun Uttarakhand- 248003');
  assert.equal(fields.prebidDateTime?.toISOString(), '2026-12-04T06:30:00.000Z'); // 04-12-2026 12:00 IST
  assert.equal(
    fields.prebidVenue,
    '3 NAGA Regt, 116 Inf Bde Birpur Cant, Dehradun, Proj Offr Contact Number-9996320678',
  );
  assert.deepEqual(missing, []);
  // Phase 2: more from the bid
  assert.equal(fields.bidOpeningAt?.toISOString(), '2026-12-19T08:30:00.000Z'); // 19-12-2026 14:00 IST
  assert.equal(fields.offerValidityDays, 180);
  assert.deepEqual([fields.ministry, fields.department, fields.organisation], ['Ministry Of Defence', 'Department Of Military Affairs', 'Indian Army']);
  assert.deepEqual([fields.reverseAuction, fields.raRule, fields.bidType], [true, 'H1-Highest Priced Bid Elimination', 'Two Packet Bid']);
  assert.deepEqual([fields.pastPerformancePct, fields.experienceYears], [30, 3]);
  assert.deepEqual([fields.miiClass1Required, fields.mseRelaxation, fields.startupRelaxation], [true, true, true]);
});

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

test('the same real bid, read with text positions too, gives the same values', () => {
  const { fields, missing } = parseGemBid(
    fixture('gem-fpv-drone.txt'),
    layoutText(JSON.parse(fixture('gem-fpv-drone.positions.json'))),
  );
  assert.equal(fields.bidNo, 'GEM/2026/B/8247394');
  assert.equal(fields.customerName, '3 NAGA Regt');
  assert.equal(fields.epbgDuration, 38);
  assert.equal(fields.prebidDateTime?.toISOString(), '2026-12-04T06:30:00.000Z');
  assert.equal(fields.prebidVenue, '3 NAGA Regt, 116 Inf Bde Birpur Cant, Dehradun, Proj Offr Contact Number-9996320678');
  assert.deepEqual(missing, []);
});

test('a bid PDF edited after download: changed values are read from their place on the page', () => {
  const stored = fixture('gem-fpv-drone-edited.txt'); // edited text sits at the end of the page here

  // Stored order alone must not pick up a neighbouring label's value (it used to give the
  // bid OPENING date, quantity 0 and a junk item category).
  const alone = parseGemBidText(stored).fields;
  assert.equal(alone.bidEndDate, undefined);
  assert.equal(alone.quantity, undefined);
  assert.equal(alone.itemCategory, undefined);

  const { fields, missing } = parseGemBid(stored, layoutText(JSON.parse(fixture('gem-fpv-drone-edited.positions.json'))));
  assert.equal(fields.bidNo, 'GEM/2026/B/123456');
  assert.equal(fields.bidReleaseDate?.toISOString(), '2026-11-27T18:30:00.000Z'); // 28-11-2026 IST
  assert.equal(fields.bidEndDate?.toISOString(), '2026-12-28T08:30:00.000Z'); // 28-12-2026 14:00 IST
  assert.equal(fields.quantity, 2000);
  assert.equal(fields.itemCategory, 'FPV PROPELLER');
  assert.equal(fields.customerName, 'Army');
  assert.equal(fields.customerAddress, 'Shilong Mananli 354534');
  assert.equal(fields.epbgDuration, 38);
  assert.equal(fields.prebidDateTime?.toISOString(), '2026-12-04T06:30:00.000Z');
  assert.deepEqual(missing, []);
});

test('reading order: pieces sorted top to bottom, left to right', () => {
  assert.equal(
    layoutText([[
      { str: 'Beneficiary :', x: 40, y: 700, w: 60 },
      { str: '(Contact)', x: 40, y: 680, w: 40 },
      { str: 'Army, Shillong 793001', x: 40, y: 690, w: 90 }, // stored last, sits in the middle
      { str: 'Value', x: 200, y: 701, w: 30 },
    ]]),
    'Beneficiary : Value\nArmy, Shillong 793001\n(Contact)',
  );
});

test('IST: a bid closing 18-12-2026 14:00 is stored once as UTC and shown as 2:00 pm IST', () => {
  // PDF text → stored value
  const { fields } = parseGemBidText('Bid End Date/Time 18-12-2026 14:00:00\nDated: 27-11-2026');
  assert.equal(fields.bidEndDate?.toISOString(), '2026-12-18T08:30:00.000Z');
  assert.equal(fmtIst(fields.bidEndDate), '18 Dec 2026, 2:00 pm IST');
  assert.equal(fmtIstDate(fields.bidReleaseDate), '27 Nov 2026'); // was shown as 26 Nov

  // Browser form round trip: the field shows 14:00 and saving it keeps 14:00 (was 8:30 am, then 3:00 am)
  const stored = '2026-12-18T08:30:00.000Z';
  assert.equal(webIst.toIstInput(stored, 'datetime-local'), '2026-12-18T14:00');
  assert.equal(webIst.fromIstInput(webIst.toIstInput(stored, 'datetime-local')), stored);
  assert.equal(webIst.fromIstInput('2026-12-18T14:00'), stored);
  assert.equal(webIst.fmtDateTime(stored), '18 Dec 2026, 2:00 pm IST');
  assert.equal(webIst.fmtDateTime('2027-01-16T00:56:00.000Z'), '16 Jan 2027, 6:26 am IST');
  assert.equal(webIst.fmtDateTime('2026-12-16T06:30:00.000Z'), '16 Dec 2026, 12:00 pm IST');
  assert.equal(webIst.fmtDateTime('2026-12-15T18:30:00.000Z'), '16 Dec 2026, 12:00 am IST');

  // Date-only fields: 27 Nov stays 27 Nov
  const release = webIst.fromIstInput('2026-11-27')!;
  assert.equal(webIst.toIstInput(release, 'date'), '2026-11-27');
  assert.equal(webIst.fmtDate(release), '27 Nov 2026');
  assert.equal(webIst.fmtDate(webIst.addMonthsIst(release, 3)), '27 Feb 2027');
});

test('Sales cannot see cost price, BOM or margin by default', () => {
  assert.ok(!DEFAULT_ROLES.Sales!.includes('costing.view'));
  assert.ok(DEFAULT_ROLES.Tech!.includes('costing.view'));
});

test('date gates: TEC outcome from the TEC day, final prices after the bid closes', async () => {
  const { dateGate } = await import('../src/tenders/workflow');
  const { startOfIstDay } = await import('../src/common/ist');
  const fmt = { dateTime: fmtIst, date: fmtIstDate, startOfDay: startOfIstDay };
  const t = { tecDateTime: new Date('2026-12-16T15:53:00+05:30'), bidEndDate: new Date('2026-12-18T14:00:00+05:30') };

  // The audit case: marked Won on 5 Dec though the TEC is 16 Dec and the bid closes 18 Dec
  const dec5 = new Date('2026-12-05T12:00:00+05:30');
  assert.equal(dateGate('tecResult', t, dec5, fmt), 'The TEC outcome can be recorded from 16 Dec 2026, the day of the TEC.');
  assert.equal(dateGate('result', t, dec5, fmt), 'Final prices can be entered after the bid closes on 18 Dec 2026, 2:00 pm IST.');

  // On the TEC day (morning, before the meeting time) the outcome may be recorded
  assert.equal(dateGate('tecResult', t, new Date('2026-12-16T00:05:00+05:30'), fmt), null);
  assert.notEqual(dateGate('tecResult', t, new Date('2026-12-15T23:55:00+05:30'), fmt), null);
  // Final prices: one minute before / after the close
  assert.notEqual(dateGate('result', t, new Date('2026-12-18T13:59:00+05:30'), fmt), null);
  assert.equal(dateGate('result', t, new Date('2026-12-18T14:01:00+05:30'), fmt), null);
  // No TEC date at all
  assert.match(dateGate('tecResult', { tecDateTime: null, bidEndDate: null }, dec5, fmt)!, /not set/);
});

test('input rules: Indian phones, names, places, bid numbers', async () => {
  const r = await import('../src/common/input-rules');
  const phone = (v: string) => r.INDIAN_PHONE.test(String(r.normalisePhone(v)));
  for (const ok of ['9876543210', '+91 98765 43210', '098765-43210', '919876543210']) assert.ok(phone(ok), ok);
  for (const bad of ['demo', 'no', '12345', '5876543210', '98765432101']) assert.ok(!phone(bad), bad);
  assert.ok(r.PERSON_NAME.test('Maj. R. K. Singh'));
  assert.ok(!r.PERSON_NAME.test('9876543210'));
  assert.ok(r.PLACE.test('3 NAGA Regt, Dehradun'));
  assert.ok(!r.PLACE.test('9996320678')); // a phone number typed into a venue
  assert.ok(r.GEM_BID_NO.test('GEM/2026/B/8247394'));
  assert.ok(!r.GEM_BID_NO.test('DRAFT-1796465812787'));
});

test('form checks match the API rules', async () => {
  const f = await import('../../frontend/src/lib/rules');
  assert.equal(f.phoneError('+91 98765 43210'), '');
  assert.notEqual(f.phoneError('demo'), '');
  assert.notEqual(f.placeError('9996320678'), '');
  assert.equal(f.placeError('Mumbai'), '');
  assert.notEqual(f.bidNoError('DRAFT-1796465812787'), '');
  assert.equal(f.rangeError('5', 0, 100), '');
  assert.notEqual(f.rangeError('150', 0, 100), '');
  assert.notEqual(f.amountError('0'), '');
});

test('uploads: real PDFs only where a PDF is required; the same file twice is flagged', async () => {
  const fc = await import('../src/documents/file-checks');
  const pdf = Buffer.from('%PDF-1.4\n...');
  const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
  const exeRenamed = Buffer.from('MZ\x90\x00 not a pdf');
  assert.equal(fc.isPdf(pdf), true);
  assert.equal(fc.isPdf(docx), false);
  assert.equal(fc.contentMatches('application/pdf', exeRenamed), false);
  assert.equal(fc.contentMatches('application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx), true);
  assert.equal(fc.contentMatches('image/png', pdf), false);

  const h = fc.sha256(pdf);
  const marked = fc.markDuplicates([
    { fileName: 'b.pdf', title: 'Technical bid', sha256: h, uploadedAt: new Date('2026-12-07T10:00:00Z') },
    { fileName: 'a.pdf', title: null, sha256: h, uploadedAt: new Date('2026-12-07T09:00:00Z') },
    { fileName: 'c.pdf', title: null, sha256: fc.sha256(docx), uploadedAt: new Date('2026-12-07T11:00:00Z') },
  ]);
  assert.deepEqual(marked.map((d) => [d.fileName, d.duplicateOf]), [['a.pdf', null], ['b.pdf', 'a.pdf'], ['c.pdf', null]]);
});

test('login rules: cookie parsing, password rule, attempt limiter', async () => {
  const a = await import('../src/auth/auth-rules');
  assert.deepEqual(a.parseCookies('theme=dark; tender_session=abc.def.ghi'), { theme: 'dark', tender_session: 'abc.def.ghi' });
  assert.deepEqual(a.parseCookies(undefined), {});
  assert.notEqual(a.passwordProblem('short1'), '');
  assert.notEqual(a.passwordProblem('onlyletterslong'), '');
  assert.notEqual(a.passwordProblem('raghav2026xyz', 'raghav@insidefpv.com'), '');
  assert.notEqual(a.passwordProblem('1234567890'), '');
  assert.equal(a.passwordProblem('Drone-Tender-42'), '');
  const lim = new a.AttemptLimiter(3, 1000);
  assert.deepEqual([1, 2, 3, 4].map(() => lim.hit('x', 0)), [true, true, true, false]);
  assert.equal(lim.hit('x', 2000), true); // window passed
  assert.ok(a.ALLOWED_BEFORE_PASSWORD_SET.includes('/auth/change-password'));
});

test('Admin corrections: finished steps only, allowed fields only, real changes only', async () => {
  const c = await import('../src/tenders/corrections');
  const current = { quotedPrice: '50000', tecVenue: 'Mumbai', tecDateTime: new Date('2026-12-16T10:30:00Z') };
  // Quotation (step 3) is finished once the tender is at cost price (step 4)
  assert.deepEqual(
    c.planCorrection(3, 'COSTING', { quotedPrice: 48000, tecVenue: 'Mumbai' }, current),
    [{ field: 'quotedPrice', oldValue: '50000', newValue: 48000 }],
  );
  // Same date written differently is not a change
  assert.deepEqual(c.planCorrection(3, 'COSTING', { tecDateTime: '2026-12-16T16:00:00+05:30' }, current), []);
  assert.throws(() => c.planCorrection(3, 'QUOTATION', { quotedPrice: 1 }, current), /Only finished steps/);
  assert.throws(() => c.planCorrection(3, 'COSTING', { costPrice: 1 }, current), /can’t be corrected/);
  assert.throws(() => c.planCorrection(6, 'WON', {}, current), /nothing that can be corrected/);
  // A closed tender: its last step counts as finished
  assert.equal(c.isStepFinished(7, 'DISQUALIFIED'), true);
  assert.equal(c.isStepFinished(9, 'WON'), false);
  assert.equal(c.isStepFinished(9, 'ORDER_RECEIVED'), true);
});

test('Phase 2 mapping: every old status lands on the approved new step', async () => {
  const { mapTender, STEP_FOR_STATUS, nameKey, daysBetween } = await import('../src/migration/map-to-14-steps');
  const base = { quotedPrice: null, disqualifyReason: null, techDecisions: [], bidResults: [] };
  const step = (status: keyof typeof STEP_FOR_STATUS) => { const m = mapTender({ ...base, status }); return [m.currentStep, m.state]; };
  assert.deepEqual(step('DRAFT'), [1, 'OPEN']);
  assert.deepEqual(step('PENDING_TECH_REVIEW'), [2, 'OPEN']);
  assert.deepEqual(step('BID_PREPARATION'), [3, 'OPEN']);
  assert.deepEqual(step('QUOTATION'), [3, 'OPEN']);
  assert.deepEqual(step('COSTING'), [3, 'OPEN']);
  assert.deepEqual(step('TEAM_ASSIGNMENT'), [6, 'OPEN']);
  assert.deepEqual(step('TEC'), [6, 'OPEN']);
  assert.deepEqual(step('TEC_OUTCOME'), [7, 'OPEN']);
  assert.deepEqual(step('RESULT_AWAITED'), [9, 'OPEN']);
  assert.deepEqual(step('WON'), [11, 'WON']);
  assert.deepEqual(step('LOST'), [10, 'LOST']);
  assert.deepEqual(step('ORDER_RECEIVED'), [12, 'WON']);
  assert.equal(mapTender({ ...base, status: 'ON_HOLD' }).onHold, true);

  const noBid = mapTender({ ...base, status: 'NOT_BIDDING', techDecisions: [
    { decision: 'ON_HOLD', reason: 'query to buyer', createdAt: new Date('2026-12-01') },
    { decision: 'NO', reason: 'Spec needs thermal camera we don’t make', createdAt: new Date('2026-12-02') },
  ] });
  assert.deepEqual([noBid.state, noBid.noBidReason], ['NO_BID', 'Spec needs thermal camera we don’t make']);
  assert.equal(mapTender({ ...base, status: 'DISQUALIFIED', disqualifyReason: 'Flight time short' }).lostReason, 'Disqualified at TEC: Flight time short');
  assert.equal(mapTender({ ...base, status: 'LOST', bidResults: [
    { bidderName: 'Raphe', isOurCompany: false, rank: 1, finalPrice: '46000' },
    { bidderName: 'Inside FPV', isOurCompany: true, rank: 2, finalPrice: '48500' },
  ] }).lostReason, 'L1 was Raphe at ₹46,000');
  assert.equal(mapTender({ ...base, status: 'TEAM_ASSIGNMENT' }).applied, true);
  assert.equal(mapTender({ ...base, status: 'COSTING' }).applied, false);

  assert.equal(nameKey('3  NAGA Regt.'), nameKey('3 naga regt'));
  assert.equal(nameKey('raphe'), nameKey('Raphe'));
  assert.equal(daysBetween(new Date('2026-12-05T00:00:00+05:30'), new Date('2027-03-05T00:00:00+05:30')), 90);
});

test('calculated values: deliver-by, dispatch-by, days left, margin, at risk', async () => {
  const c = await import('../src/common/calc');
  const order = new Date('2026-11-15T00:00:00+05:30');
  const by = c.deliverBy(order, 30);
  assert.equal(fmtIstDate(by), '15 Dec 2026');
  assert.equal(fmtIstDate(c.dispatchBy(by, 4)!), '11 Dec 2026'); // Surat → e.g. Dehradun, 4 days
  assert.equal(c.dispatchBy(by, null), null);
  const now = new Date('2026-12-07T23:30:00+05:30');
  assert.equal(c.daysLeft(new Date('2026-12-18T14:00:00+05:30'), now), 11);
  assert.equal(c.daysLeft(new Date('2026-12-08T09:00:00+05:30'), now), 1); // tomorrow, even if < 24 h away
  assert.equal(c.daysLeft(new Date('2026-12-06T09:00:00+05:30'), now), -1);
  assert.deepEqual(c.margin('234567890', '234567878'), { amount: 12, pct: 0 }); // the audit case: ₹12, 0.0%
  assert.deepEqual(c.margin(50000, 40000), { amount: 10000, pct: 20 });
  const open = { state: 'OPEN', currentStep: 3, bidEndDate: new Date('2026-12-14T14:00:00+05:30') };
  assert.equal(c.isAtRisk(open, now), true); // 7 days, cost price not done
  assert.equal(c.isAtRisk({ ...open, currentStep: 6 }, now), false); // already applied
  assert.equal(c.isAtRisk({ ...open, bidEndDate: new Date('2026-12-30T14:00:00+05:30') }, now), false);
  assert.deepEqual([c.urgency(2), c.urgency(6), c.urgency(12)], ['red', 'amber', 'none']);
});

test('ranking keeps TEC flags and ranks every competitor', () => {
  const ranked = rankBidders([
    { bidderName: 'Inside FPV', isOurCompany: true, qualified: true, attendedTec: true, finalPrice: 100000 },
    { bidderName: 'Competitor A', qualified: false, attendedTec: true, finalPrice: 95000 },
    { bidderName: 'Competitor B', qualified: true, attendedTec: true, finalPrice: 110000 },
  ]);
  assert.deepEqual(ranked.map((b) => [b.bidderName, b.rank, b.qualified, b.attendedTec]), [
    ['Competitor A', 1, false, true], ['Inside FPV', 2, true, true], ['Competitor B', 3, true, true],
  ]);
  assert.equal(resultOutcome(true, ranked), 'LOST');
});

// ── module permissions ──
import { ALL_PERMISSIONS, DEFAULT_ROLES, MODULES, STATUS_MODULE } from '../src/auth/permissions';

test('default roles only use real module permissions, and every edit comes with view', () => {
  for (const [role, keys] of Object.entries(DEFAULT_ROLES)) {
    for (const k of keys) assert.ok(ALL_PERMISSIONS.includes(k), `${role}: unknown ${k}`);
    for (const k of keys.filter((x) => x.endsWith('.edit'))) {
      assert.ok(keys.includes(k.replace('.edit', '.view')), `${role}: ${k} without view`);
    }
  }
  assert.equal(DEFAULT_ROLES.Admin!.length, ALL_PERMISSIONS.length - 1); // everything except 'own only'
  assert.ok(DEFAULT_ROLES.Sales!.includes('tenders.own_only'));
  assert.ok(!DEFAULT_ROLES.Tech!.includes('tenders.own_only') && !DEFAULT_ROLES.Tech!.includes('tenders.view'));
});

test('every stage that needs work maps to a module that has edit', () => {
  for (const [status, mod] of Object.entries(STATUS_MODULE)) {
    const m = MODULES.find((x) => x.key === mod);
    assert.ok(m?.edit, `${status} → ${mod} has no edit`);
  }
});

test('Sales and Tech split the stages as agreed', () => {
  const edits = (r: string) => DEFAULT_ROLES[r]!.filter((k) => k.endsWith('.edit')).map((k) => k.split('.')[0]).sort();
  assert.deepEqual(edits('Sales'), ['atp', 'bid_prep', 'bid_upload', 'competitors', 'customers', 'delivery', 'final_prices', 'orders', 'quotation', 'supply_orders', 'tec', 'tec_outcome']);
  assert.deepEqual(edits('Tech'), ['atp', 'costing', 'team', 'tech_review']);
  // Accounts (new): records the payment, sees orders; no bid steps, no cost
  assert.deepEqual(edits('Accounts'), ['payment']);
  assert.ok(!DEFAULT_ROLES.Accounts!.some((k) => k.startsWith('costing') || k.startsWith('bid_upload')));
});

// ── tender visibility ──
import { canSeeTender, scopeOf } from '../src/tenders/visibility';

const tender = (over: Partial<Parameters<typeof canSeeTender>[0]> = {}) => ({
  status: 'QUOTATION', ownerId: 'salesA', createdById: 'salesA', projectManagerId: null,
  teamUserIds: [], tecAttendeeIds: [], prebidAttendeeIds: [], actorIds: [], ...over,
});
const salesPerms = DEFAULT_ROLES.Sales!;
const techPerms = DEFAULT_ROLES.Tech!;

test('Sales "only their own": A sees own tender, B does not', () => {
  assert.equal(scopeOf(salesPerms), 'OWN');
  assert.equal(canSeeTender(tender(), { id: 'salesA', permissions: salesPerms }), true);
  assert.equal(canSeeTender(tender(), { id: 'salesB', permissions: salesPerms }), false);
});

test('Sales B sees it when added to the TEC or pre-bid', () => {
  assert.equal(canSeeTender(tender({ tecAttendeeIds: ['salesB'] }), { id: 'salesB', permissions: salesPerms }), true);
  assert.equal(canSeeTender(tender({ prebidAttendeeIds: ['salesB'] }), { id: 'salesB', permissions: salesPerms }), true);
});

test('Tech sees any tender waiting for Tech review, but not others unless involved', () => {
  assert.equal(scopeOf(techPerms), 'STAGE');
  assert.equal(canSeeTender(tender({ status: 'PENDING_TECH_REVIEW' }), { id: 'tech1', permissions: techPerms }), true);
  assert.equal(canSeeTender(tender({ status: 'QUOTATION' }), { id: 'tech1', permissions: techPerms }), false);
  assert.equal(canSeeTender(tender({ status: 'QUOTATION', teamUserIds: ['tech1'] }), { id: 'tech1', permissions: techPerms }), true);
  // The Tech who said Yes still sees it after it moves on to Sales
  assert.equal(canSeeTender(tender({ status: 'BID_PREPARATION', actorIds: ['tech1'] }), { id: 'tech1', permissions: techPerms }), true);
  assert.equal(canSeeTender(tender({ status: 'BID_PREPARATION', actorIds: ['tech1'] }), { id: 'tech2', permissions: techPerms }), false);
});

test('Admin sees everything; reassigned owner takes over', () => {
  assert.equal(canSeeTender(tender(), { id: 'admin', permissions: DEFAULT_ROLES.Admin! }), true);
  const moved = tender({ ownerId: 'salesB' });
  assert.equal(canSeeTender(moved, { id: 'salesB', permissions: salesPerms }), true);
  assert.equal(canSeeTender(moved, { id: 'salesA', permissions: salesPerms }), false);
});

// ── bid documents ──
import { UPLOAD_RULES, canViewDocument } from '../src/documents/document-rules';

test('bid documents: Sales uploads after Tech Yes until final prices; Tech cannot see them', () => {
  const rule = UPLOAD_RULES.BID_SUBMISSION!;
  assert.ok(DEFAULT_ROLES.Sales!.includes(rule.edit));
  assert.ok(!DEFAULT_ROLES.Tech!.includes(rule.edit));
  assert.ok(!canViewDocument('BID_SUBMISSION', DEFAULT_ROLES.Tech!));
  assert.ok(canViewDocument('BID_SUBMISSION', DEFAULT_ROLES.Sales!));
  assert.ok(rule.statuses.includes('BID_PREPARATION') && rule.statuses.includes('RESULT_AWAITED'));
  assert.ok(!rule.statuses.includes('PENDING_TECH_REVIEW' as never) && !rule.statuses.includes('WON' as never));
});

test('Tech sees the tech spec PDF but not the bid PDF or full bid details', () => {
  const tech = DEFAULT_ROLES.Tech!;
  assert.ok(!tech.includes('bid_upload.view'));
  assert.equal(canViewDocument('TECH_SPEC', tech), true);
  assert.equal(canViewDocument('BID_DOCUMENT', tech), false);
  assert.equal(canViewDocument('BID_DOCUMENT', DEFAULT_ROLES.Sales!), true);
  assert.equal(canViewDocument('TECH_SPEC', DEFAULT_ROLES.Sales!), true);
});

test('TEC outcome is its own step after the TEC, with its own module', async () => {
  const { STAGE_RULES } = await import('../src/tenders/workflow');
  const { STATUS_MODULE } = await import('../src/auth/permissions');
  assert.equal(STAGE_RULES.tecAttendees.to, 'TEC_OUTCOME');
  assert.deepEqual([...STAGE_RULES.tecResult.from], ['TEC_OUTCOME']);
  assert.equal(STATUS_MODULE.TEC_OUTCOME, 'tec_outcome');
  assert.ok(DEFAULT_ROLES.Sales!.includes('tec_outcome.edit'));
  assert.ok(DEFAULT_ROLES.Tech!.includes('tec_outcome.view') && !DEFAULT_ROLES.Tech!.includes('tec_outcome.edit'));
});

test('an unreadable or empty PDF gives empty fields, not an error', () => {
  const { fields, missing } = parseGemBidText('');
  assert.ok(Object.values(fields).every((v) => v === undefined));
  assert.equal(missing.length, 12);
});
