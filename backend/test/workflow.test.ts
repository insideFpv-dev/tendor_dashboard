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
  assert.equal(fields.deliveryMonths, 1); // Delivery Days 30 in the consignee table
  assert.equal(fields.offerValidityDays, 180);
  assert.deepEqual([fields.ministry, fields.department, fields.organisation], ['Ministry Of Defence', 'Department Of Military Affairs', 'Indian Army']);
  assert.deepEqual([fields.reverseAuction, fields.raRule, fields.bidType], [true, 'H1-Highest Priced Bid Elimination', 'Two Packet Bid']);
  assert.deepEqual([fields.pastPerformancePct, fields.experienceYears], [30, 3]);
  assert.deepEqual([fields.miiClass1Required, fields.mseRelaxation, fields.startupRelaxation], [true, true, true]);
});

test('pre-bid venue: the page footer between label and venue is skipped, and a 4-line venue is kept', () => {
  const text = [
    'Bid Number: GEM/2026/B/1234567', 'Pre-Bid Detail(s)',
    'मूल्य भिन्नता खंड दस्तावेज़/Pre-Bid', 'Date and Time', 'प्री-बिड स्थान/Pre-Bid Venue',
    '5 / 12', '', '20-08-2026 16:00:00', '183 I Fd Wksp Coy', 'Madhapar Gate', 'Mil Stb Bhuj', 'Gujarat', '',
  ].join('\n');
  const { fields } = parseGemBidText(text);
  assert.equal(fields.prebidDateTime?.toISOString(), '2026-08-20T10:30:00.000Z'); // 20-08-2026 16:00 IST
  assert.equal(fields.prebidVenue, '183 I Fd Wksp Coy Madhapar Gate Mil Stb Bhuj Gujarat');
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

test('IST: a bid closing 18-12-2026 14:00 is stored once as UTC and shown as 14:00 IST', () => {
  // PDF text → stored value
  const { fields } = parseGemBidText('Bid End Date/Time 18-12-2026 14:00:00\nDated: 27-11-2026');
  assert.equal(fields.bidEndDate?.toISOString(), '2026-12-18T08:30:00.000Z');
  assert.equal(fmtIst(fields.bidEndDate), '18 Dec 2026 14:00 IST');
  assert.equal(fmtIstDate(fields.bidReleaseDate), '27 Nov 2026'); // was shown as 26 Nov

  // Browser form round trip: the field shows 14:00 and saving it keeps 14:00 (was 08:30, then 03:00)
  const stored = '2026-12-18T08:30:00.000Z';
  assert.equal(webIst.toIstInput(stored, 'datetime-local'), '2026-12-18T14:00');
  assert.equal(webIst.fromIstInput(webIst.toIstInput(stored, 'datetime-local')), stored);
  assert.equal(webIst.fromIstInput('2026-12-18T14:00'), stored);
  assert.equal(webIst.fmtDateTime(stored), '18 Dec 2026 14:00 IST');
  assert.equal(webIst.fmtDateTime('2027-01-16T00:56:00.000Z'), '16 Jan 2027 06:26 IST');
  assert.equal(webIst.fmtDateTime('2026-12-16T06:30:00.000Z'), '16 Dec 2026 12:00 IST');
  assert.equal(webIst.fmtDateTime('2026-12-15T18:30:00.000Z'), '16 Dec 2026 00:00 IST');

  // Date-only fields: 27 Nov stays 27 Nov
  const release = webIst.fromIstInput('2026-11-27')!;
  assert.equal(webIst.toIstInput(release, 'date'), '2026-11-27');
  assert.equal(webIst.fmtDate(release), '27 Nov 2026');
  assert.equal(webIst.fmtDate(webIst.addMonthsIst(release, 3)), '27 Feb 2027');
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
  // Apply on GeM (step 4) is finished once the tender is past it
  assert.deepEqual(
    c.planCorrection(4, { currentStep: 6, state: 'OPEN' }, { quotedPrice: 48000 }, current),
    [{ field: 'quotedPrice', oldValue: '50000', newValue: 48000 }],
  );
  // Same date written differently is not a change
  assert.deepEqual(c.planCorrection(6, { currentStep: 8, state: 'OPEN' }, { tecDateTime: '2026-12-16T16:00:00+05:30' }, current), []);
  assert.throws(() => c.planCorrection(4, { currentStep: 4, state: 'OPEN' }, { quotedPrice: 1 }, current), /Only finished steps/);
  assert.throws(() => c.planCorrection(4, { currentStep: 6, state: 'OPEN' }, { costPrice: 1 }, current), /can’t be corrected/);
  assert.throws(() => c.planCorrection(7, { currentStep: 9, state: 'OPEN' }, {}, current), /nothing that can be corrected/);
  // A closed tender: its last step counts as finished; pre-bid once recorded
  assert.equal(c.isStepFinished(8, { currentStep: 8, state: 'LOST' }), true);
  assert.equal(c.isStepFinished(11, { currentStep: 11, state: 'WON' }), false);
  assert.equal(c.isStepFinished(5, { currentStep: 6, state: 'OPEN', prebidRecorded: true }), true);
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

test('14-step flow: steps unlock in order and on their dates (Part B, audit A2)', async () => {
  const f = await import('../src/flow/steps');
  const { startOfIstDay } = await import('../src/common/ist');
  const fmt = { dateTime: fmtIst, date: fmtIstDate, startOfDay: startOfIstDay };
  const base = {
    state: 'OPEN' as const, currentStep: 1, onHold: false, prebid: 'none' as const,
    bidEndDate: new Date('2026-12-18T14:00:00+05:30'), tecDateTime: new Date('2026-12-16T11:00:00+05:30'), tecVenue: 'Dehradun',
    projectManagerId: null, salesAttendees: 0, techAttendees: 0, competitors: 0, qualified: null,
  };
  const dec5 = new Date('2026-12-05T12:00:00+05:30');
  const at = (currentStep: number, over = {}) => ({ ...base, currentStep, ...over });

  // In order
  assert.equal(f.blockedReason('submit', at(1), dec5, fmt), null);
  assert.match(f.blockedReason('cost', at(2), dec5, fmt)!, /unlocks after Feasibility/);
  assert.match(f.blockedReason('review', at(3), dec5, fmt)!, /already done/);
  assert.equal(f.blockedReason('apply', at(4), dec5, fmt), null);
  // Pre-bid: optional, any time before the bid closes
  assert.equal(f.blockedReason('prebid', at(2), dec5, fmt), null);
  assert.match(f.blockedReason('prebid', at(6), new Date('2026-12-18T15:00:00+05:30'), fmt)!, /bid closed/);
  // TEC team: both halves from step 6; competitors any time while the bid is open
  assert.match(f.blockedReason('tecSales', at(4), dec5, fmt)!, /unlocks once the bid is applied/);
  assert.equal(f.blockedReason('tecTech', at(6), dec5, fmt), null);
  assert.equal(f.blockedReason('competitors', at(1), dec5, fmt), null);
  assert.equal(f.blockedReason('competitors', at(9), dec5, fmt), null);
  // The audit case: who qualified before the TEC day, final prices before the bid closes
  assert.match(f.blockedReason('qualification', at(8), dec5, fmt)!, /from 16 Dec 2026/);
  assert.equal(f.blockedReason('qualification', at(8), new Date('2026-12-16T09:00:00+05:30'), fmt), null);
  assert.match(f.blockedReason('final', at(9), new Date('2026-12-17T10:00:00+05:30'), fmt)!, /after the bid closes on 18 Dec 2026 14:00 IST/);
  assert.equal(f.blockedReason('final', at(9), new Date('2026-12-18T14:05:00+05:30'), fmt), null);
  // Applying after the bid closed is refused
  assert.match(f.blockedReason('apply', at(4), new Date('2026-12-19T10:00:00+05:30'), fmt)!, /closed/);
  // Closed tenders refuse everything
  assert.match(f.blockedReason('apply', at(4, { state: 'NO_BID' }), dec5, fmt)!, /no-bid/);
  // No-bid only before applying
  assert.equal(f.blockedReason('noBid', at(3), dec5, fmt), null);
  assert.notEqual(f.blockedReason('noBid', at(6), dec5, fmt), null);

  // Step 6 is complete only with date, place, PM and both sides
  assert.equal(f.tecTeamComplete(at(6, { projectManagerId: 'u1', salesAttendees: 1, techAttendees: 0 })), false);
  assert.equal(f.tecTeamComplete(at(6, { projectManagerId: 'u1', salesAttendees: 1, techAttendees: 1 })), true);
  // Pre-bid is required: at step 5 the TEC team waits for it, and it can still be recorded after the bid closes
  assert.match(f.blockedReason('tecSales', at(5), dec5, fmt)!, /pre-bid first/);
  assert.equal(f.blockedReason('prebid', at(5), new Date('2026-12-19T10:00:00+05:30'), fmt), null);
  assert.match(f.blockedReason('prebid', at(6), new Date('2026-12-19T10:00:00+05:30'), fmt)!, /closed/);

  // Overview statuses
  const st = (n: number, over: object) => f.stepStatus(n, { ...base, ...over } as never);
  assert.deepEqual([1, 6, 7, 8].map((n) => st(n, { currentStep: 7 })), ['done', 'done', 'now', 'locked']);
  assert.equal(st(5, { currentStep: 7 }), 'todo'); // required, still open
  assert.equal(st(5, { currentStep: 5 }), 'now');
  assert.equal(st(7, { currentStep: 5 }), 'todo');
  assert.equal(st(5, { currentStep: 7, prebid: 'attending' }), 'done');
  // Attending needs the minutes of the meeting before the step is done
  assert.equal(st(5, { currentStep: 5, prebid: 'attending', prebidMom: 0 }), 'now');
  assert.equal(st(5, { currentStep: 5, prebid: 'attending', prebidMom: 1 }), 'done');
  assert.deepEqual([1, 2, 3].map((n) => st(n, { currentStep: 2, state: 'NO_BID' })), ['done', 'closed', 'locked']);
  // Reopen: only a no-bid or cancelled tender
  assert.equal(f.blockedReason('reopen', at(2, { state: 'NO_BID' }), dec5, fmt), null);
  assert.notEqual(f.blockedReason('reopen', at(6), dec5, fmt), null);
  assert.deepEqual([10, 11, 12].map((n) => st(n, { currentStep: 11, state: 'WON' })), ['done', 'now', 'locked']);
});

test('step 10: result is automatic from L1', async () => {
  const f = await import('../src/flow/steps');
  const ranked = f.rank([
    { name: 'Raphe', isUs: false, finalPrice: 46000 },
    { name: 'Inside FPV', isUs: true, finalPrice: 48500 },
    { name: 'Garuda', isUs: false, finalPrice: null },
  ]);
  assert.deepEqual(ranked.map((r) => [r.name, r.rank]), [['Raphe', 1], ['Inside FPV', 2], ['Garuda', null]]);
  assert.equal(f.resultOf(ranked), 'LOST');
  assert.equal(f.resultOf(f.rank([{ isUs: true, finalPrice: 100 }, { isUs: false, finalPrice: 100 }])), 'WON'); // tie at L1
});

import { ALL_PERMISSIONS, DEFAULT_ROLES, LEGACY_KEYS, MODULES, P, STEP_MODULES } from '../src/auth/permissions';

test('default roles only use real module permissions, and every edit comes with view', () => {
  for (const [role, keys] of Object.entries(DEFAULT_ROLES)) {
    for (const k of keys) assert.ok(ALL_PERMISSIONS.includes(k), `${role}: unknown ${k}`);
    for (const k of keys.filter((x) => x.endsWith('.edit'))) {
      assert.ok(keys.includes(k.replace('.edit', '.view')), `${role}: ${k} without view`);
    }
  }
  assert.equal(DEFAULT_ROLES.Admin!.length, ALL_PERMISSIONS.length - 2); // everything except the 'own only' and 'assigned' scopes
  assert.ok(DEFAULT_ROLES.Sales!.includes('tenders.own_only'));
  assert.ok(!DEFAULT_ROLES.Tech!.includes('tenders.own_only') && !DEFAULT_ROLES.Tech!.includes('tenders.view'));
});

// ── tender visibility ──
import { canSeeTender, scopeOf } from '../src/tenders/visibility';

const tender = (over: Partial<Parameters<typeof canSeeTender>[0]> = {}) => ({
  currentStep: 4, state: 'OPEN', ownerId: 'salesA', createdById: 'salesA', projectManagerId: null,
  tecAttendeeIds: [], prebidAttendeeIds: [], actorIds: [], ...over,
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

test('Admin sees everything; reassigned owner takes over', () => {
  assert.equal(canSeeTender(tender(), { id: 'admin', permissions: DEFAULT_ROLES.Admin! }), true);
  const moved = tender({ ownerId: 'salesB' });
  assert.equal(canSeeTender(moved, { id: 'salesB', permissions: salesPerms }), true);
  assert.equal(canSeeTender(moved, { id: 'salesA', permissions: salesPerms }), false);
});

test('Part D: who edits which step', () => {
  const edits = (r: string) => DEFAULT_ROLES[r]!.filter((k) => k.endsWith('.edit')).map((k) => k.split('.')[0]).sort();
  const stepsOf = (r: string) => Object.entries(STEP_MODULES)
    .filter(([, mods]) => mods.some((m) => DEFAULT_ROLES[r]!.includes(`${m}.edit`))).map(([n]) => Number(n));
  // 16 steps (brief v2): ePBG (12), CRAC and invoice (15) and payment (16) are Accounts'
  assert.deepEqual(stepsOf('Sales'), [1, 4, 5, 6, 7, 8, 9, 11, 13, 14]);
  assert.deepEqual(stepsOf('Tech'), [2, 3, 6, 14]);
  assert.deepEqual(stepsOf('Accounts'), [12, 15, 16]);
  assert.ok(edits('Sales').includes('customers') && edits('Sales').includes('competitors'));
  // Step 6 split: Sales the PM, date and Sales attendees; Tech only its attendees
  assert.ok(DEFAULT_ROLES.Sales!.includes('tec_team.edit') && !DEFAULT_ROLES.Sales!.includes('tec_tech.edit'));
  assert.ok(DEFAULT_ROLES.Tech!.includes('tec_tech.edit') && !DEFAULT_ROLES.Tech!.includes('tec_team.edit'));
});

test('Part D: what Tech and Sales can see', () => {
  const tech = DEFAULT_ROLES.Tech!;
  // Tech: only the tech spec (+ bid no, item, qty, closing date): never bid details, quoted, final prices
  for (const k of ['bid_upload.view', 'apply.view', 'final_prices.view', 'tec_team.view', 'customers.view', 'prebid.view']) {
    assert.ok(!tech.includes(k), `Tech must not have ${k}`);
  }
  // Sales: everything except cost
  assert.ok(!DEFAULT_ROLES.Sales!.includes('costing.view'));
  assert.ok(DEFAULT_ROLES.Sales!.includes('tech_review.view') && DEFAULT_ROLES.Sales!.includes('tec_tech.view'));
  // Old module keys all have a new home (custom roles are carried over)
  for (const news of Object.values(LEGACY_KEYS)) for (const k of news) assert.ok(MODULES.some((m) => m.key === k), k);
});

test('Tech sees tenders at its steps (2, 3, 6, 14) but not others unless involved', () => {
  const techPerms = DEFAULT_ROLES.Tech!;
  assert.equal(scopeOf(techPerms), 'STAGE');
  const see = (over: object, id = 'tech1') => canSeeTender(tender(over as never), { id, permissions: techPerms });
  assert.deepEqual([2, 3, 4, 6, 9].map((n) => see({ currentStep: n })), [true, true, false, true, false]);
  assert.equal(see({ currentStep: 2, state: 'NO_BID' }), false); // closed: only if involved
  assert.equal(see({ currentStep: 9, actorIds: ['tech1'] }), true); // did a step on it
  assert.equal(see({ currentStep: 14, state: 'WON' }), true); // ATP
  assert.equal(see({ currentStep: 14, state: 'WON_MATCHED' }), true);
});

test('Part D through the API: Tech gets no bid PDF details, EMD, contacts or prices; Sales no cost', async () => {
  const { redactTender } = await import('../src/flow/redact');
  const full = {
    bidNo: 'GEM/2026/B/8247394', itemCategory: 'FPV Drone', quantity: 1000, bidEndDate: new Date('2026-12-18T08:30:00Z'),
    emdAmount: '2700000', customerName: '3 NAGA Regt', customerAddress: 'Dehradun', coPhone: '9876543210',
    customer: { unitName: '3 NAGA Regt', contacts: [{ name: 'Col X', phone: '9876543210' }] },
    quotedPrice: '50000', costPrice: '40000', bomItems: [{ description: 'Motor' }],
    tecDateTime: new Date('2026-12-16T05:30:00Z'), tecVenue: 'Dehradun', projectManagerId: 'pm',
    tecAttendees: [{ side: 'SALES', userId: 's1' }, { side: 'TECH', userId: 't1' }],
    competitors: [{ name: 'Raphe', qualified: true, finalPrice: '46000', rank: 1 }],
    lostReason: 'L1 was Raphe at ₹46,000', rawExtractedText: 'secret',
  };
  const tech = redactTender(full, DEFAULT_ROLES.Tech!, 't1');
  // Tech keeps: bid no, item, quantity, closing date/time, its cost, the TEC date/place and Tech attendees
  assert.deepEqual([tech.bidNo, tech.itemCategory, tech.quantity, tech.bidEndDate], [full.bidNo, full.itemCategory, 1000, full.bidEndDate]);
  assert.equal(tech.costPrice, '40000');
  assert.equal(tech.tecVenue, 'Dehradun');
  assert.deepEqual(tech.tecAttendees, [{ side: 'TECH', userId: 't1' }]);
  // …and nothing else
  for (const k of ['emdAmount', 'customerName', 'customerAddress', 'coPhone', 'customer', 'quotedPrice', 'projectManagerId']) {
    assert.equal((tech as Record<string, unknown>)[k], null, `Tech got ${k}`);
  }
  assert.deepEqual(tech.competitors, []);
  assert.equal(tech.lostReason, 'Lost');
  assert.equal(tech.rawExtractedText, undefined);

  const sales = redactTender(full, DEFAULT_ROLES.Sales!, 's1');
  assert.equal(sales.costPrice, null);
  assert.deepEqual(sales.bomItems, []);
  assert.equal(sales.quotedPrice, '50000');
  assert.equal(sales.customer?.contacts.length, 1);
  assert.equal((sales.competitors as { finalPrice: string }[])[0]!.finalPrice, '46000');

  const admin = redactTender(full, DEFAULT_ROLES.Admin!, 'a');
  assert.equal(admin.costPrice, '40000');
  assert.equal(admin.emdAmount, '2700000');
});

// ── bid documents ──
import { UPLOAD_RULES, canViewDocument } from '../src/documents/document-rules';

test('documents: Tech sees the tech spec but not the bid PDF or application documents', () => {
  const tech = DEFAULT_ROLES.Tech!;
  assert.ok(!tech.includes('bid_upload.view'));
  assert.equal(canViewDocument('BID_SUBMISSION', tech), false);
  assert.equal(canViewDocument('BID_SUBMISSION', DEFAULT_ROLES.Sales!), true);
  assert.deepEqual(UPLOAD_RULES.BID_SUBMISSION!.steps, [4, 5, 6, 7, 8, 9]);
  assert.equal(canViewDocument('TECH_SPEC', tech), true);
  assert.equal(canViewDocument('BID_DOCUMENT', tech), false);
  assert.equal(canViewDocument('BID_DOCUMENT', DEFAULT_ROLES.Sales!), true);
  assert.equal(canViewDocument('TECH_SPEC', DEFAULT_ROLES.Sales!), true);
});

test('an unreadable or empty PDF gives empty fields, not an error', () => {
  const { fields, missing } = parseGemBidText('');
  assert.ok(Object.values(fields).every((v) => v === undefined));
  assert.equal(missing.length, 12);
});

test('Customers and Competitors: bids, wins, L1 count, price gap to us', async () => {
  const { customerStats, competitorStats } = await import('../src/records/stats');
  assert.deepEqual(
    customerStats([{ state: 'WON', currentStep: 11 }, { state: 'LOST', currentStep: 10 }, { state: 'OPEN', currentStep: 3 }, { state: 'WON', currentStep: 14 }]),
    { bids: 4, open: 1, won: 2, lost: 1, winRate: 67 },
  );
  assert.equal(customerStats([{ state: 'OPEN', currentStep: 1 }]).winRate, null);
  const s = competitorStats([
    { them: { qualified: true, finalPrice: 110, rank: 2 }, us: { qualified: true, finalPrice: 100, rank: 1 } }, // +10%
    { them: { qualified: true, finalPrice: 95, rank: 1 }, us: { qualified: true, finalPrice: 100, rank: 2 } }, // -5%
    { them: { qualified: false, finalPrice: null, rank: null }, us: { qualified: true, finalPrice: 100, rank: 1 } },
    { them: { qualified: null, finalPrice: null, rank: null }, us: null }, // only met at the TEC so far
  ]);
  assert.deepEqual(s, { met: 4, qualified: 2, l1: 1, avgGapPct: 2.5, beatUs: 1, weBeat: 1 });
});

test('orders: transit days, deliver-by / dispatch-by, delivery and ATP checks', async () => {
  const r = await import('../src/orders/order-rules');
  const { deliverBy, dispatchBy } = await import('../src/common/calc');
  const table = [{ key: 'dehradun', days: 4 }, { key: 'uttarakhand', days: 5 }, { key: 'jammu', days: 6 }];
  assert.equal(r.transitDaysFor(table, ' Dehradun ', 'Uttarakhand'), 4); // the city wins
  assert.equal(r.transitDaysFor(table, 'Haldwani', 'uttarakhand'), 5); // else the state
  assert.equal(r.transitDaysFor(table, 'Pune', 'Maharashtra'), null);
  // Order 1 Dec 2026 (IST), 90 days → deliver by 1 Mar 2027; Dehradun 4 days → dispatch by 25 Feb 2027
  const by = deliverBy(new Date('2026-12-01T00:00:00+05:30'), 90);
  assert.equal(fmtIstDate(by), '1 Mar 2027');
  assert.equal(fmtIstDate(dispatchBy(by, 4)!), '25 Feb 2027');
  assert.equal(dispatchBy(by, null), null);

  const d = { challan: true, acceptanceLetter: true, trainingSheet: false, lines: [{ orderedQty: 10, deliveredQty: 10 }, { orderedQty: 2, deliveredQty: null }] };
  assert.deepEqual(r.deliveryMissing(d), ['delivered quantities']);
  assert.deepEqual(r.deliveryMissing({ ...d, trainingSheet: true, lines: [{ orderedQty: 2, deliveredQty: 2 }] }), []);
  assert.deepEqual(r.deliveryMissing({ ...d, trainingSheet: true, lines: [] }), ['the deliverables list']);

  const a = { at: new Date(), location: 'Dehradun', dronesTested: 10, dronesPassed: 10, certificate: false };
  assert.deepEqual(r.atpMissing(a), ['drone acceptance certificate']);
  assert.deepEqual(r.atpMissing({ ...a, certificate: true }), []);
  assert.deepEqual(r.atpMissing({ ...a, certificate: true, trainingSheet: false }), ['training attendance sheet']);
  assert.equal(r.atpCountsError(5, 6), 'Drones passed can’t be more than drones tested');
  assert.equal(r.orderNext('COMPLETED', {}).who, 'Accounts');
});

test('ERPNext: BOM items become deliverables grouped by section; calendar invite is signed and in IST', async () => {
  const { bomLines } = await import('../src/integrations/erpnext');
  const lines = bomLines([
    { item_code: 'D1', item_name: 'FPV drone 7"', qty: 10, custom_section: 'drone' },
    { item_code: 'B1', item_name: 'Battery 6S', qty: 20, custom_section: 'DRONE' },
    { item_code: 'B1', item_name: 'Battery 6S', qty: 5, custom_section: 'DRONE' },
    { item_code: 'R1', item_name: 'Radio controller', qty: 10.0, custom_section: 'Controller' },
    { item_code: 'X', qty: 1 },
  ], 'custom_section');
  assert.deepEqual(lines, [
    { section: 'DRONE', item: 'FPV drone 7"', orderedQty: 10 },
    { section: 'DRONE', item: 'Battery 6S', orderedQty: 25 },
    { section: 'CONTROLLER', item: 'Radio controller', orderedQty: 10 },
    { section: 'OTHER', item: 'X', orderedQty: 1 },
  ]);

  const { generateKeyPairSync, createVerify } = await import('node:crypto');
  const { signedAssertion, eventBody } = await import('../src/integrations/google-calendar');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = signedAssertion({ email: 'svc@x.iam.gserviceaccount.com', key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }, 'bids@insidefpv.com', 1000);
  const [h, c, sig] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(sig!, 'base64url')));
  const claims = JSON.parse(Buffer.from(c!, 'base64url').toString());
  assert.equal(claims.sub, 'bids@insidefpv.com');
  assert.equal(claims.exp, 4600);
  const body = eventBody({ summary: 'TEC', description: '', location: 'Dehradun', start: new Date('2026-12-18T14:00:00+05:30'), end: new Date('2026-12-18T16:00:00+05:30'), attendees: ['Trials@insidefpv.com', 'trials@insidefpv.com', ''] });
  assert.equal(body.start.timeZone, 'Asia/Kolkata');
  assert.equal(body.start.dateTime, '2026-12-18T08:30:00.000Z'); // 14:00 IST
  assert.deepEqual(body.attendees, [{ email: 'trials@insidefpv.com' }]);
});

test('settings are checked before saving', async () => {
  const { settingError } = await import('../src/integrations/integrations.module').catch(() => ({ settingError: null as never }));
  if (!settingError) return; // needs Nest installed
  assert.equal(settingError('days', '3,1'), null);
  assert.notEqual(settingError('days', 'three'), null);
  assert.notEqual(settingError('email', 'bids'), null);
  assert.equal(settingError('url', ''), null);
});

test('My work: tasks by role and step, due dates, waiting on others', async () => {
  const w = await import('../src/work/work-rules');
  const now = new Date('2026-12-10T10:00:00+05:30');
  const base = {
    id: 't1', bidNo: 'GEM/2026/B/1', customerName: '3 NAGA Regt', itemCategory: 'FPV drone', quantity: 10, state: 'OPEN', currentStep: 2,
    onHold: false, ownerId: 'sales1', createdById: 'sales1', bidEndDate: new Date('2026-12-18T14:00:00+05:30'), bidOpeningAt: null,
    prebidDateTime: null, prebidVenue: null, prebidRecorded: false, tecDateTime: null, tecVenue: null, tecSalesDone: false, tecTechDone: false,
    reviewOn: null, atStepSince: now, order: null,
  };
  const tech = ['tech_review.edit', 'costing.edit', 'tec_tech.edit', 'atp.edit'];
  const sales = ['bid_upload.edit', 'apply.edit', 'prebid.edit', 'tec_team.edit', 'tec_competitors.edit', 'tec_outcome.edit', 'final_prices.edit', 'supply_orders.edit', 'delivery.edit', 'atp.edit'];
  assert.equal(w.tasksFor(base, tech, now)[0]!.text, 'Feasibility');
  assert.equal(w.tasksFor(base, sales, now).length, 0);
  assert.equal(w.waitingOnOthers(base, 'sales1', sales), true); // Sales owns it, Tech has to act
  // Step 6: both halves pending → Sales and Tech each get theirs
  const s6 = { ...base, currentStep: 6, tecDateTime: new Date('2026-12-16T11:00:00+05:30') };
  assert.equal(w.tasksFor(s6, sales, now)[0]!.step, 6);
  assert.equal(w.tasksFor({ ...s6, tecSalesDone: true }, sales, now).length, 0);
  assert.equal(w.tasksFor(s6, tech, now)[0]!.text, 'Pick who from Tech goes to the TEC');
  // Pre-bid ahead and not recorded: an optional task for Sales
  assert.equal(w.tasksFor({ ...base, prebidDateTime: new Date('2026-12-12T11:00:00+05:30') }, sales, now)[0]!.step, 5);
  // Orders: delivery due by dispatch-by; payment for Accounts
  const order = { id: 'o1', orderNo: 'SO-1', stage: 'DELIVERY', deliverBy: new Date('2027-03-01'), dispatchBy: new Date('2027-02-25'), atpAt: null, atpLocation: null };
  const won = { ...base, state: 'WON', currentStep: 12, order };
  assert.equal(w.tasksFor(won, sales, now)[0]!.dueLabel, 'Dispatch by');
  assert.equal(w.tasksFor({ ...won, currentStep: 15, order: { ...order, stage: 'COMPLETED', epbgDone: true } }, ['payment.edit'], now)[0]!.step, 15);
  // ePBG (step 12) runs alongside delivery and is Accounts' task until it's recorded
  assert.equal(w.tasksFor(won, ['epbg.edit'], now)[0]!.step, 12);
  assert.equal(w.tasksFor({ ...won, order: { ...order, epbgDone: true } }, ['epbg.edit'], now).length, 0);
  // Matched-L1 wins count as won; a pending representation and a matching offer are Sales tasks
  assert.equal(w.tasksFor({ ...won, state: 'WON_MATCHED' }, sales, now)[0]!.step, 13);
  assert.equal(w.tasksFor({ ...base, currentStep: 8, representationDeadline: new Date('2026-12-12') }, ['tec_outcome.edit'], now)[0]!.text, 'Representation: file it and record the outcome');
  assert.equal(w.tasksFor({ ...base, currentStep: 10, matchingRespondBy: new Date('2026-12-12') }, ['final_prices.edit'], now)[0]!.dueLabel, 'Respond by');
  // Coming up within 14 days
  assert.deepEqual(w.upcoming(s6, now).map((u) => u.kind), ['Bid closes', 'TEC']);
  // Reasons
  assert.equal(w.reasonGroup({ state: 'LOST', noBidReason: null, lostReason: 'L1 was X', qualified: true, techSaidNo: false }), 'Lost on price');
  assert.equal(w.reasonGroup({ state: 'NO_BID', noBidReason: 'x', lostReason: null, qualified: null, techSaidNo: true }), 'No-bid: Tech said no');
});

test('orders: ePBG, payment check, quantity change, lots (16-step flow)', async () => {
  const r = await import('../src/orders/order-rules');
  assert.equal(r.epbgAmount(1_000_000, 5), 50_000);
  assert.deepEqual(r.paymentCheck(100_000, [2_000, 1_000], 97_000), { due: 97_000, diff: 0, matches: true });
  assert.equal(r.paymentCheck(100_000, [2_000], 90_000).matches, false);
  const s = r.scaleForQuantity(10, 12, 1_000_000, [{ orderedQty: 10 }, { orderedQty: 20 }]);
  assert.equal(s.orderValue, 1_200_000);
  assert.deepEqual(s.lines, [12, 24]);
  assert.equal(r.STEP_OF_STAGE.INVOICED, 16);
  assert.equal(r.STEP_OF_STAGE.PAYMENT_RECEIVED, 17);
  const w = await import('../src/work/work-rules');
  assert.equal(w.reasonGroup({ state: 'NO_BID', noBidReason: 'x', lostReason: null, qualified: null, techSaidNo: false, noBidCategory: 'LOW_MARGIN' }), 'No-bid: low margin');
  assert.equal(w.reasonGroup({ state: 'DISQUALIFIED', noBidReason: null, lostReason: 'x', qualified: false, techSaidNo: false }), 'Disqualified at the TEC');
});

test('company and employee documents: status, Aadhaar masking, encryption, entry-pass IDs', async () => {
  const r = await import('../src/records/doc-rules');
  const now = new Date('2026-12-08T06:00:00Z');
  const day = 86_400_000;
  assert.equal(r.docStatus(null, now).status, 'NO_EXPIRY');
  assert.deepEqual(r.docStatus(new Date(now.getTime() + 21 * day), now), { status: 'EXPIRING', daysLeft: 21 });
  assert.equal(r.docStatus(new Date(now.getTime() + 90 * day), now).status, 'VALID');
  assert.equal(r.docStatus(new Date(now.getTime() - day), now).status, 'EXPIRED');
  assert.equal(r.canAttach(new Date(now.getTime() - day), now), false);
  assert.equal(r.canAttach(null, now), true);
  // Only the last 4 digits are kept; the full number never comes back
  assert.equal(r.maskAadhaar('2345 6789 4821'), 'XXXX XXXX 4821');
  assert.equal(r.maskAadhaar('234567894821'), 'XXXX XXXX 4821');
  assert.equal(r.maskAadhaar('1234 5678 9012'), null);
  assert.equal(r.maskAadhaar('98765'), null);
  // AES-256-GCM round trip; a changed byte is refused
  const key = r.encryptionKey('a'.repeat(64))!;
  assert.equal(key.length, 32);
  assert.equal(r.encryptionKey('short'), null);
  const blob = r.encrypt(Buffer.from('aadhaar scan'), key);
  assert.notEqual(blob.toString('utf8').includes('aadhaar'), true);
  assert.equal(r.decrypt(blob, key).toString(), 'aadhaar scan');
  blob[blob.length - 1] ^= 1;
  assert.throws(() => r.decrypt(blob, key));
  // Entry pass: an unexpired Aadhaar or company ID; police verification alone doesn't count
  assert.equal(r.hasEntryPassId([{ type: 'AADHAAR', validUntil: null }], now), true);
  assert.equal(r.hasEntryPassId([{ type: 'POLICE_VERIFICATION', validUntil: null }], now), false);
  assert.equal(r.hasEntryPassId([{ type: 'COMPANY_ID', validUntil: new Date(now.getTime() - day) }], now), false);
  assert.equal(r.hasEntryPassId([{ type: 'COMPANY_ID', validUntil: null }], now), false);
});

test('roles: several roles give the widest access; co-workers and Tech desk assignment', async () => {
  const { mergeRoles } = await import('../src/auth/auth-rules');
  const { canSeeTender, scopeOf } = await import('../src/tenders/visibility');
  // Sales (own only) + Accounts (all records): all records, both roles' modules
  const m = mergeRoles([
    { permissions: ['tenders.own_only', 'apply.edit'], sessionHours: 8, twoFactor: false },
    { permissions: ['tenders.view', 'payment.edit'], sessionHours: 4, twoFactor: true },
  ]);
  assert.equal(scopeOf(m.permissions), 'ALL');
  assert.ok(m.permissions.includes('apply.edit') && m.permissions.includes('payment.edit'));
  assert.ok(!m.permissions.includes('tenders.own_only'));
  assert.equal(m.sessionHours, 4);
  assert.equal(m.twoFactor, true);
  // Tech (assigned) + Sales (own): assigned is wider than own
  assert.equal(scopeOf(mergeRoles([{ permissions: ['tenders.assigned'], sessionHours: 8, twoFactor: false }, { permissions: ['tenders.own_only'], sessionHours: 8, twoFactor: false }]).permissions), 'ASSIGNED');

  const t = { currentStep: 2, state: 'OPEN', ownerId: 'o', createdById: 'o', projectManagerId: null, tecAttendeeIds: [], prebidAttendeeIds: [], actorIds: [], coWorkerIds: ['cw'], techAssigneeId: 'eng' };
  const sales = (id: string) => ({ id, permissions: ['tenders.own_only', 'bid_upload.edit'] });
  assert.equal(canSeeTender(t, sales('cw')), true); // co-worker = same access as the owner
  assert.equal(canSeeTender(t, sales('x')), false);
  const tech = (id: string) => ({ id, permissions: ['tenders.assigned', 'tech_review.edit'] });
  assert.equal(canSeeTender(t, tech('eng')), true);
  assert.equal(canSeeTender(t, tech('other')), false); // not assigned, even though it's at their step
  assert.equal(canSeeTender(t, { id: 'mgr', permissions: ['tech_review.edit'] }), true); // Tech Manager: at their steps
});

test('reminder rules: offsets in days and hours', async () => {
  const r = await import('../src/reminders/reminder-rules');
  assert.deepEqual(r.parseOffsets('3d,1d,6h'), [72, 24, 6].map((h) => h * 3_600_000));
  assert.equal(r.offsetsError('3d, 1d, 6h'), '');
  assert.match(r.offsetsError('3 days'), /isn't an offset/);
  const close = new Date('2026-12-18T08:30:00Z');
  const times = r.remindTimes(close, '3d,1d,6h', new Date('2026-12-16T00:00:00Z'));
  assert.deepEqual(times.map((t) => t.toISOString()), ['2026-12-17T08:30:00.000Z', '2026-12-18T02:30:00.000Z']); // 3 days before is past
  assert.equal(r.daysToOffsets('7, 1'), '7d,1d');
});

test('import past bids: columns, dates, results, duplicates; xlsx round trip', async () => {
  const ir = await import('../src/imports/import-rules');
  const x = await import('../src/imports/xlsx');
  const header = ['Bid No', 'Customer', 'Item', 'Qty', 'Bid Closes', 'Quoted Price', 'Result', 'L1 Price', 'L1 Bidder'];
  const m = ir.suggestMapping(header);
  assert.equal(m.bidNo, 0);
  assert.equal(m.result, 6);
  assert.equal(m.l1Bidder, 8);
  assert.equal(ir.parseResult('Won'), 'WON');
  assert.equal(ir.parseResult('won (matched L1)'), 'WON_MATCHED');
  assert.equal(ir.parseResult('No Bid'), 'NO_BID');
  assert.equal(ir.parseResult('maybe'), null);
  assert.equal(ir.parseMoney('₹ 45,00,000'), 4500000);
  assert.ok(Number.isNaN(ir.parseMoney('abc') as number));
  assert.equal(ir.parseDate('18-12-2025')!.toISOString(), '2025-12-17T18:30:00.000Z'); // midnight IST
  assert.equal(ir.parseDate('18 Dec 2025 14:00')!.toISOString(), '2025-12-18T08:30:00.000Z');
  assert.equal(ir.parseDate('46009')!.toISOString().slice(0, 10), '2025-12-17'); // Excel serial for 18 Dec 2025, as IST midnight
  assert.equal(ir.parseDate('soon'), undefined);
  const rows = [header,
    ['GEM/2025/B/1', '3 NAGA Regt', 'FPV Drone', '50', '18-12-2025', '4500000', 'Lost', '4200000', 'ABC Drones'],
    ['GEM/2025/B/2', '', '', '', '', '', 'Won', '', ''],
    ['GEM/2025/B/1', '', '', '', '', '', 'Lost', '', ''],
    ['GEM/2025/B/3', '', '', 'ten', '', '', 'Lost', '', ''],
    ['GEM/2025/B/4', '', '', '', '', '', 'Lost', '', ''],
  ];
  const checked = ir.checkRows(rows, m, new Set(['gem/2025/b/4']));
  assert.deepEqual(checked.map((c) => c.status), ['ready', 'ready', 'duplicate', 'error', 'duplicate']);
  const buf = x.writeXlsx(header, [rows[1]!]);
  assert.deepEqual(x.readXlsx(buf), [header, rows[1]]);
  assert.deepEqual(x.readCsv('Bid No;Result\n"GEM/1";"Won"\n'), [['Bid No', 'Result'], ['GEM/1', 'Won']]);
});

test('daily summary: empty sections are left out, all empty means no email', async () => {
  const { summaryText } = await import('../src/summary/summary-text');
  assert.equal(summaryText('Asha Rao', '8 Dec 2026', { counts: [{ label: 'closing in 3 days', n: 0 }], sections: [{ title: 'Bids closing in 3 days', lines: [] }] }, 'http://x'), null);
  const t = summaryText('Asha Rao', '8 Dec 2026', { counts: [{ label: 'closing in 3 days', n: 1 }, { label: 'payments overdue', n: 0 }], sections: [{ title: 'Bids closing in 3 days', lines: [{ text: '3 NAGA · GEM/1', href: '/tenders/t1' }] }, { title: 'Money', lines: [] }] }, 'http://x')!;
  assert.match(t, /Good morning Asha/);
  assert.match(t, /1 closing in 3 days\./);
  assert.ok(!t.includes('payments overdue') && !t.includes('MONEY'));
  assert.match(t, /http:\/\/x\/tenders\/t1/);
});

test('supply order PDF: GeM contract fields are read for the Add supply order form', async () => {
  const { parseSupplyOrder, parseDate } = await import('../src/documents/order-parser');
  const text = readFileSync(join(__dirname, 'fixtures', 'gem-contract.txt'), 'utf8');
  assert.deepEqual(parseSupplyOrder(text), {
    gemContractNo: 'GEMC-511687796238960', orderNo: 'GEMC-511687796238960', orderDate: '2025-10-03',
    quantity: 40, orderValue: 1560000, daysToDeliver: 120, deliveryState: 'Jammu and Kashmir', deliveryCity: 'Kupwara',
  });
  // A buyer's own letter
  assert.deepEqual(parseSupplyOrder('Supply Order No: 1234/Q/DRONE/2026 Dated 05.01.2026\nQty: 12 Nos\nGrand Total Rs. 15,60,000\nWarranty: 2 years\nDelivery period: 90 days\nConsignee: 12 Corps HQ, Jodhpur, Rajasthan'), {
    orderNo: '1234/Q/DRONE/2026', orderDate: '2026-01-05', quantity: 12, orderValue: 1560000, warrantyMonths: 24, daysToDeliver: 90,
    deliveryState: 'Rajasthan', deliveryCity: 'Jodhpur',
  });
  assert.equal(parseDate('03-Oct-2025'), '2025-10-03');
  assert.deepEqual(parseSupplyOrder(''), {});
});

test('Final BOM task: shows once open (L1 in RA or supply order) and empty, for Final BOM editors only', async () => {
  const { tasksFor } = await import('../src/work/work-rules');
  const base = {
    id: 't1', bidNo: 'B', customerName: 'C', itemCategory: 'I', quantity: 1, state: 'OPEN', currentStep: 9, onHold: false, ownerId: 'u', createdById: 'u',
    bidEndDate: null, bidOpeningAt: null, prebidDateTime: null, prebidVenue: null, prebidRecorded: true, tecDateTime: null, tecVenue: null,
    tecSalesDone: true, tecTechDone: true, reviewOn: null, atStepSince: new Date(), order: null, representationDeadline: null, matchingRespondBy: null, openQueries: [],
  } as never as Parameters<typeof tasksFor>[0];
  const edit = ['final_bom.edit'];
  assert.equal(tasksFor({ ...base, finalBom: { open: false, items: 0, deliveryDone: false } }, edit).length, 0);
  assert.equal(tasksFor({ ...base, finalBom: { open: true, items: 0, deliveryDone: false } }, edit)[0]!.text, 'Enter the Final BOM');
  assert.equal(tasksFor({ ...base, finalBom: { open: true, items: 3, deliveryDone: false } }, edit).length, 0);
  assert.equal(tasksFor({ ...base, finalBom: { open: true, items: 0, deliveryDone: true } }, edit).length, 0);
  assert.equal(tasksFor({ ...base, finalBom: { open: true, items: 0, deliveryDone: false } }, ['final_bom.view']).length, 0);
});

test('payments: credits and accepted deductions settle the invoice; pending ones do not', async () => {
  const r = await import('../src/orders/order-rules');
  const s1 = r.settlement(100000, [{ amount: 60000, deductions: [{ amount: 2000, status: 'ACCEPTED' }, { amount: 1000, status: 'PENDING' }] }]);
  assert.deepEqual([s1.cash, s1.accepted, s1.pending, s1.balance, s1.settled], [60000, 2000, 1000, 38000, false]);
  const s2 = r.settlement(100000, [{ amount: 60000, deductions: [{ amount: 2000, status: 'ACCEPTED' }] }, { amount: 38000, deductions: [] }]);
  assert.equal(s2.settled, true);
  assert.equal(r.settlement(100000, []).settled, false);
});

test('reverse auction waits for the TEC documents', async () => {
  const st = await import('../src/flow/steps');
  const fmt = { dateTime: (d: Date) => d.toISOString(), date: (d: Date) => d.toISOString(), startOfDay: (d: Date) => d };
  const f = { state: 'OPEN', currentStep: 9, onHold: false, bidEndDate: new Date('2020-01-01'), tecDateTime: null, tecVenue: null, prebid: 'no_prebid', projectManagerId: null,
    salesAttendees: 1, techAttendees: 1, competitors: 1, qualified: true } as Parameters<typeof st.blockedReason>[1];
  assert.match(st.blockedReason('ra', { ...f, tecDocs: 0 }, new Date(), fmt) ?? '', /TEC documents/);
  assert.equal(st.blockedReason('ra', { ...f, tecDocs: 1 }, new Date(), fmt), null);
  assert.equal(st.blockedReason('ra', f, new Date(), fmt), null); // not loaded: no block
  assert.match(st.nextAction({ ...f, tecDocs: 0 }, new Date(), fmt).blocked ?? '', /TEC documents/);
});

test('the TEC result can be edited at the reverse auction step', async () => {
  const st = await import('../src/flow/steps');
  const fmt = { dateTime: (d: Date) => d.toISOString(), date: (d: Date) => d.toISOString(), startOfDay: (d: Date) => d };
  const f = { state: 'OPEN', currentStep: 9, onHold: false, bidEndDate: null, tecDateTime: new Date('2020-01-01'), tecVenue: 'x', prebid: 'no_prebid', projectManagerId: null,
    salesAttendees: 1, techAttendees: 1, competitors: 1, qualified: true } as Parameters<typeof st.blockedReason>[1];
  assert.equal(st.blockedReason('qualification', f, new Date(), fmt), null);
  assert.match(st.blockedReason('qualification', { ...f, currentStep: 10 }, new Date(), fmt) ?? '', /already done/);
});

// ── Standard specs from the tech specification (OCR text: table borders, wrapped labels, slips).
// Made-up lines shaped like real scans; real tender text is not kept in this public repo.
test('specs: table rows from a scanned spec, units converted, heading "range" ignored', async () => {
  const { parseSpecs } = await import('../src/documents/spec-parser');
  const text = [
    'TECHNICAL SPECIFICATIONS OF SAMPLE UAS (RANGE 10 KM)',
    '1.6. | MTOW 3.5 Kg',
    '1.7. Payload capacity 1Kg',
    '| 2.4. | Battery weight 1.9 Kg',
    '8.1. | Minimum Speed 20 Kmph',
    '"8.2. | Maximum Speed ~ | 120Kmph',
    '8.3. | Operation Linear Range ha SRR 7.5 KMS sani',
    '8.3 | Operation Linear Range 75Kms', // one pass lost the decimal point
    '8.3. | Operation Linear Range .7.5 KMS',
    'TECHNICAL SPECIFICATIONS OF SAMPLE UAS (RANGE 10 KM)',
    'sa Maximum flight altitude ~~ 300M',
    '8.5. | Endurance 25 Mins',
    '8.9 Deployment Time <1 Minutes',
    'FT wind Resistance Level 7 (50kmph)',
    '6.1 | Working Frequency 915Mhz & 2.4Ghz',
  ].join('\n');
  const s = parseSpecs(text);
  assert.equal(s.rangeKm?.value, 7.5);
  assert.equal(s.flightTimeMin?.value, 25);
  assert.equal(s.payloadKg?.value, 1);
  assert.equal(s.weightKg?.value, 3.5);
  assert.equal(s.maxSpeedKmph?.value, 120);
  assert.equal(s.altitudeM?.value, 300);
  assert.equal(s.windKmph?.value, 50);
});

test('specs: photographed spec — metres to km, grams to kg, m/s and knots to km/h, minimum/up to kept', async () => {
  const { parseSpecs } = await import('../src/documents/spec-parser');
  const text = [
    '2. Physical 2.1. Weight without | Upto 2 Kg | Physical',
    'Payload Check',
    '3. Technical 3.1. Operational | Minimum 20 minutes | Physical',
    'Characteristics Endurance Check',
    '3.2. Launch Altitude | Minimum 5000m AMSL Physical',
    '3.3. Operational Altitude | Minimum 500m AGL',
    '- 3.4. Radius. of | Minimum 2000m - Physical',
    '3.5 Wind Resistance | 35 (+) 5 Knots',
    '3.6. Speed | More than 18 Meter/Second',
    '3.7. Operating Temperature | Minimum: Minus 20 degree + 5',
    'degree Maximum: Plus 40 degree + 5 degrees',
    '3.9. Payload | More than 1000 gm Physical',
    '18. | Warranty with | Three Years Vendor\'s',
    'Ingress protection Minimum IP 53',
    '5.5 In built rechargeable batteries with minimum 45 minutes backup.',
  ].join('\n');
  const s = parseSpecs(text);
  assert.deepEqual([s.rangeKm?.value, s.rangeKm?.bound], [2, '≥']);
  assert.deepEqual([s.flightTimeMin?.value, s.flightTimeMin?.bound], [20, '≥']);
  assert.deepEqual([s.payloadKg?.value, s.payloadKg?.bound], [1, '≥']);
  assert.deepEqual([s.weightKg?.value, s.weightKg?.bound], [2, '≤']);
  assert.equal(s.altitudeM?.value, 500);
  assert.equal(s.windKmph?.value, 64.82);
  assert.equal(s.maxSpeedKmph?.value, 64.8);
  assert.deepEqual([s.tempMinC?.value, s.tempMaxC?.value], [-20, 40]);
  assert.equal(s.warrantyYears?.value, 3);
  assert.equal(s.ipRating?.value, 'IP53');
});

test('specs: nothing found in text without specs', async () => {
  const { parseSpecs } = await import('../src/documents/spec-parser');
  assert.deepEqual(parseSpecs('Bid document\nQuantity 1000\nDelivery 90 days'), {});
});

test('specs: only the kept specs, all required (temperature as one)', async () => {
  const { standardSpecs, specsMissing } = await import('../src/documents/spec-parser');
  const kept = standardSpecs({ rangeKm: { value: 2 }, maxSpeedKmph: { value: 60 }, ipRating: { value: 'IP53' } });
  assert.deepEqual(Object.keys(kept), ['rangeKm']);
  assert.deepEqual(specsMissing(kept), ['Flight time', 'Payload', 'Weight / MTOW', 'Operating altitude', 'Operating temperature']);
  assert.deepEqual(specsMissing({ rangeKm: { value: 2 }, flightTimeMin: { value: 20 }, payloadKg: { value: 1 }, weightKg: { value: 2 }, altitudeM: { value: 500 }, tempMinC: { value: -20 }, tempMaxC: { value: 40 } }), []);
  assert.equal(specsMissing(null).length, 6); // five specs + temperature
});
