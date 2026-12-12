/**
 * Read-only database audit: checks that saved data is complete and consistent.
 * It never writes anything. Output shows only counts and bid / order numbers (no personal data).
 *
 *   cd ~/tender-system/backend && npx ts-node --transpile-only scripts/db-audit.ts > ~/db-audit.txt
 */
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { PrismaClient } from '@prisma/client';

try { require('dotenv').config(); } catch { /* Prisma reads .env itself */ }

const prisma = new PrismaClient();
const SHOW = 15; // bid numbers listed per check
type Level = 'PASS' | 'FAIL' | 'WARN' | 'INFO';
const results: { level: Level; area: string; text: string; count: number; ids: string[] }[] = [];

function check(area: string, text: string, ids: string[], level: Exclude<Level, 'PASS'> = 'FAIL') {
  const u = [...new Set(ids)];
  results.push({ level: u.length ? level : 'PASS', area, text, count: u.length, ids: u });
}
function info(area: string, text: string, count: number) {
  results.push({ level: 'INFO', area, text, count, ids: [] });
}
const n = (v: unknown) => (v == null ? null : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The bid step each supply-order stage should leave the bid on. */
const STAGE_STEP: Record<string, number[]> = {
  SUPPLY_ORDER: [12, 13], DELIVERY: [13], ATP: [14], COMPLETED: [15], INVOICED: [16], PAYMENT_RECEIVED: [17],
};
const AFTER = (stage: string, from: string) => {
  const order = ['SUPPLY_ORDER', 'DELIVERY', 'ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'];
  return order.indexOf(stage) >= order.indexOf(from);
};

async function main() {
  const started = Date.now();
  const tenders = await prisma.tender.findMany({
    select: {
      id: true, bidNo: true, state: true, status: true, currentStep: true, onHold: true, ownerId: true, importBatchId: true,
      costPrice: true, quotedPrice: true, appliedAt: true, qualified: true, prebidHeld: true, prebidAttending: true,
      specsStatus: true, createdAt: true,
      items: { select: { qty: true, costPerUnit: true, quotedPerUnit: true } },
      competitors: { select: { competitor: { select: { isOurCompany: true } } } },
      raResult: { select: { closingRank: true } },
      matchingOffer: { select: { id: true } },
      coWorkers: { select: { userId: true } },
      supplyOrder: { select: { id: true } },
      _count: { select: { documents: true, activityLogs: true } },
    },
  });
  const bid = new Map(tenders.map((t) => [t.id, t.bidNo]));
  const live = tenders.filter((t) => !t.importBatchId);
  info('Totals', 'bids in the database', tenders.length);
  info('Totals', 'bids imported from the old sheet', tenders.length - live.length);
  info('Totals', 'bids still open', tenders.filter((t) => t.state === 'OPEN').length);

  // ───── 1. Bids: state, step and status agree ─────
  const A = '1. Bids';
  check(A, 'step number outside 1–17', tenders.filter((t) => t.currentStep < 1 || t.currentStep > 17).map((t) => t.bidNo));
  check(A, 'won but before step 11', tenders.filter((t) => (t.state === 'WON' || t.state === 'WON_MATCHED') && t.currentStep < 11).map((t) => t.bidNo));
  check(A, 'lost but status is not LOST', tenders.filter((t) => t.state === 'LOST' && t.status !== 'LOST').map((t) => t.bidNo));
  check(A, 'disqualified but status is not DISQUALIFIED', tenders.filter((t) => t.state === 'DISQUALIFIED' && t.status !== 'DISQUALIFIED').map((t) => t.bidNo));
  check(A, 'no-bid but status is not NOT_BIDDING', tenders.filter((t) => t.state === 'NO_BID' && t.status !== 'NOT_BIDDING').map((t) => t.bidNo));
  check(A, 'open but status says closed (LOST / DISQUALIFIED / NOT_BIDDING)',
    tenders.filter((t) => t.state === 'OPEN' && ['LOST', 'DISQUALIFIED', 'NOT_BIDDING'].includes(t.status)).map((t) => t.bidNo));
  check(A, 'on hold but not at feasibility (step 2)', tenders.filter((t) => t.onHold && t.currentStep !== 2 && t.state === 'OPEN').map((t) => t.bidNo), 'WARN');
  check(A, 'no owner', live.filter((t) => !t.ownerId).map((t) => t.bidNo), 'WARN');
  check(A, 'owner also listed as a team member', tenders.filter((t) => t.ownerId && t.coWorkers.some((c) => c.userId === t.ownerId)).map((t) => t.bidNo), 'WARN');
  check(A, 'specs stuck on "Reading"', tenders.filter((t) => t.specsStatus === 'READING' && Date.now() - t.createdAt.getTime() > 30 * 60_000).map((t) => t.bidNo), 'WARN');
  check(A, 'no activity recorded at all', live.filter((t) => t._count.activityLogs === 0).map((t) => t.bidNo), 'WARN');

  // ───── 2. Bids: each finished step has its data ─────
  const B = '2. Step data';
  check(B, 'past cost price (step 3) but no cost price', live.filter((t) => t.currentStep >= 4 && t.state !== 'NO_BID' && t.costPrice == null).map((t) => t.bidNo));
  check(B, 'past apply (step 4) but no quoted price', live.filter((t) => t.currentStep >= 5 && t.quotedPrice == null).map((t) => t.bidNo));
  check(B, 'past apply (step 4) but no applied date', live.filter((t) => t.currentStep >= 5 && !t.appliedAt).map((t) => t.bidNo), 'WARN');
  check(B, 'past pre-bid (step 5) but pre-bid not recorded (old bids, before it was required)',
    live.filter((t) => t.currentStep >= 6 && t.state === 'OPEN' && t.prebidHeld == null && t.prebidAttending == null).map((t) => t.bidNo), 'WARN');
  check(B, 'past TEC result (step 8) but not marked qualified', live.filter((t) => t.currentStep >= 9 && t.state === 'OPEN' && t.qualified !== true).map((t) => t.bidNo));
  const step9 = live.filter((t) => t.currentStep === 9 && t.state === 'OPEN').map((t) => t.id);
  const withTec = new Set((await prisma.tenderDocument.findMany({ where: { tenderId: { in: step9 }, type: 'TEC_DOCUMENT' }, select: { tenderId: true } })).map((d) => d.tenderId));
  check(B, 'at step 9 but no TEC document (blocked from the reverse auction)', step9.filter((id) => !withTec.has(id)).map((id) => bid.get(id)!), 'WARN');
  check(B, 'won on price but RA rank is not L1 and no matching offer',
    tenders.filter((t) => t.state === 'WON' && !t.importBatchId && t.raResult && t.raResult.closingRank !== 1 && !t.matchingOffer).map((t) => t.bidNo));
  check(B, 'won by matching offer but no matching offer saved', tenders.filter((t) => t.state === 'WON_MATCHED' && !t.matchingOffer).map((t) => t.bidNo));
  check(B, 'our company missing from the competitor list (after step 7)',
    live.filter((t) => t.currentStep >= 8 && !t.competitors.some((c) => c.competitor.isOurCompany)).map((t) => t.bidNo), 'WARN');

  // ───── 3. Bid items and totals ─────
  const C = '3. Prices';
  check(C, 'item with quantity 0 or less', tenders.filter((t) => t.items.some((i) => i.qty <= 0)).map((t) => t.bidNo));
  check(C, 'cost price differs from the item costs added up', tenders.filter((t) => {
    if (t.costPrice == null || !t.items.length || t.items.some((i) => i.costPerUnit == null)) return false;
    return Math.abs(t.items.reduce((s, i) => s + Number(i.costPerUnit) * i.qty, 0) - Number(t.costPrice)) > 1;
  }).map((t) => t.bidNo));
  check(C, 'quoted price differs from the item prices added up', tenders.filter((t) => {
    if (t.quotedPrice == null || !t.items.length || t.items.some((i) => i.quotedPerUnit == null)) return false;
    return Math.abs(t.items.reduce((s, i) => s + Number(i.quotedPerUnit) * i.qty, 0) - Number(t.quotedPrice)) > 1;
  }).map((t) => t.bidNo));
  check(C, 'quoted below cost', tenders.filter((t) => t.costPrice != null && t.quotedPrice != null && Number(t.quotedPrice) < Number(t.costPrice)).map((t) => t.bidNo), 'WARN');
  check(C, 'zero or negative price saved', tenders.filter((t) => [t.costPrice, t.quotedPrice].some((v) => v != null && Number(v) <= 0)).map((t) => t.bidNo));

  // ───── 4. Supply orders ─────
  const D = '4. Supply orders';
  const orders = await prisma.supplyOrder.findMany({
    include: {
      tender: { select: { bidNo: true, state: true, currentStep: true } },
      delivery: { include: { lines: true } },
      atp: true, invoice: true, epbg: true,
      payments: { include: { deductions: true } },
      documents: { select: { id: true, type: true, tenderId: true } },
    },
  });
  const label = (o: (typeof orders)[number]) => `${o.tender.bidNo}${o.orderNo ? ` (SO ${o.orderNo})` : ''}`;
  info('Totals', 'supply orders', orders.length);
  check(D, 'order on a bid that is not won', orders.filter((o) => !['WON', 'WON_MATCHED'].includes(o.tender.state)).map(label));
  check(D, 'bid step does not match the order stage', orders.filter((o) => !STAGE_STEP[o.stage]?.includes(o.tender.currentStep)).map((o) => `${label(o)} ${o.stage}/step ${o.tender.currentStep}`));
  check(D, 'confirmed but no order number', orders.filter((o) => AFTER(o.stage, 'DELIVERY') && !o.orderNo).map(label));
  check(D, 'confirmed but no supply order PDF', orders.filter((o) => AFTER(o.stage, 'DELIVERY') && !o.documents.some((d) => d.type === 'ORDER_DOCUMENT')).map(label));
  check(D, 'past delivery but delivery not marked done', orders.filter((o) => AFTER(o.stage, 'ATP') && !o.delivery?.doneAt).map(label));
  check(D, 'delivered more than ordered on a line', orders.filter((o) => o.delivery?.lines.some((l) => (l.deliveredQty ?? 0) > l.orderedQty || (l.deliveredQty ?? 0) < 0)).map(label));
  check(D, 'past ATP but ATP not completed', orders.filter((o) => AFTER(o.stage, 'COMPLETED') && !o.atp?.completedAt).map(label));
  check(D, 'past ATP but no ATP certificate', orders.filter((o) => AFTER(o.stage, 'COMPLETED') && !o.atp?.certificateDocId).map(label));
  check(D, 'drones passed more than tested', orders.filter((o) => o.atp && o.atp.dronesPassed != null && o.atp.dronesTested != null && o.atp.dronesPassed > o.atp.dronesTested).map(label));
  check(D, 'warranty end before its start', orders.filter((o) => o.warrantyStartsOn && o.warrantyEndsOn && o.warrantyEndsOn < o.warrantyStartsOn).map(label));
  check(D, 'ePBG valid-until before submitted', orders.filter((o) => o.epbg && o.epbg.validUntil < o.epbg.submittedOn).map(label));
  check(D, 'ePBG expired while the order is still open', orders.filter((o) => o.epbg && o.epbg.validUntil.getTime() < Date.now() && o.stage !== 'PAYMENT_RECEIVED').map(label), 'WARN');
  check(D, 'delivery date before the order date', orders.filter((o) => o.deliverBy < o.orderDate).map(label));

  // ───── 5. Invoice and payments ─────
  const E = '5. Money';
  check(E, 'invoiced but no invoice saved', orders.filter((o) => AFTER(o.stage, 'INVOICED') && !o.invoice).map(label));
  check(E, 'payment recorded before the invoice stage', orders.filter((o) => o.payments.length && !AFTER(o.stage, 'INVOICED')).map(label));
  check(E, 'zero or negative payment / deduction', orders.filter((o) => o.payments.some((p) => Number(p.amount) <= 0 || p.deductions.some((d) => Number(d.amount) < 0))).map(label));
  check(E, 'same bank reference (UTR) twice on one order', orders.filter((o) => {
    const refs = o.payments.map((p) => p.bankRef.toUpperCase());
    return new Set(refs).size !== refs.length;
  }).map(label));
  check(E, 'deduction with an unknown status', orders.filter((o) => o.payments.some((p) => p.deductions.some((d) => !['PENDING', 'ACCEPTED'].includes(d.status)))).map(label));
  const settle = orders.map((o) => {
    const total = n(o.invoice?.amount ?? o.orderValue);
    const cash = r2(o.payments.reduce((s, p) => s + Number(p.amount), 0));
    const accepted = r2(o.payments.reduce((s, p) => s + p.deductions.filter((d) => d.status === 'ACCEPTED').reduce((m, d) => m + Number(d.amount), 0), 0));
    const balance = total == null ? null : r2(total - cash - accepted);
    return { o, total, balance, settled: balance != null && balance < 1 && o.payments.length > 0 };
  });
  check(E, 'marked "Payment received" but money is still owed', settle.filter((s) => s.o.stage === 'PAYMENT_RECEIVED' && !s.settled).map((s) => `${label(s.o)} owed ₹${s.balance}`));
  check(E, 'fully paid but still "Invoiced"', settle.filter((s) => s.o.stage === 'INVOICED' && s.settled).map((s) => label(s.o)));
  check(E, 'paid more than the invoice', settle.filter((s) => s.balance != null && s.balance < -1).map((s) => `${label(s.o)} over by ₹${-s.balance!}`));
  check(E, 'no invoice amount and no order value (balance cannot be worked out)', settle.filter((s) => AFTER(s.o.stage, 'INVOICED') && s.total == null).map((s) => label(s.o)), 'WARN');
  check(E, 'expected payment date before the invoice date', orders.filter((o) => o.invoice?.expectedPaymentOn && o.invoice.expectedPaymentOn < o.invoice.invoiceDate).map(label));

  // ───── 6. Documents and files ─────
  const F = '6. Documents';
  const docs = await prisma.tenderDocument.findMany({ select: { id: true, tenderId: true, fileUrl: true, supplyOrderId: true, size: true } });
  const docIds = new Set(docs.map((d) => d.id));
  info('Totals', 'documents', docs.length);
  const dir = resolve(process.env.UPLOAD_DIR || 'uploads');
  const local = docs.filter((d) => d.fileUrl.startsWith('local:'));
  const missing = local.filter((d) => !existsSync(join(dir, d.fileUrl.slice('local:'.length))));
  check(F, `file missing on disk (${local.length} on disk checked; files on S3 not checked)`, missing.map((d) => bid.get(d.tenderId) ?? '?'));
  check(F, 'document linked to another bid’s supply order', orders.flatMap((o) => o.documents.filter((d) => d.tenderId !== o.tenderId).map(() => label(o))));
  check(F, 'empty file (0 bytes)', docs.filter((d) => d.size === 0).map((d) => bid.get(d.tenderId) ?? '?'));
  const ref = (id: string | null | undefined) => !!id && !docIds.has(id);
  check(F, 'invoice / ATP certificate / ePBG / delivery points to a deleted document', orders.filter((o) =>
    ref(o.invoice?.docId) || ref(o.atp?.certificateDocId) || ref(o.atp?.perfCertDocId) || ref(o.epbg?.docId)
    || ref(o.delivery?.challanDocId) || ref(o.delivery?.trainingSheetDocId) || ref(o.delivery?.acceptanceLetterDocId)
    || o.payments.some((p) => p.docIds.some((id) => !docIds.has(id)))).map(label));

  // ───── 7. Final BOM ─────
  const G = '7. Final BOM';
  const bomLines = await prisma.finalBomLine.groupBy({ by: ['tenderId'], _count: true });
  const bomCount = new Map(bomLines.map((b) => [b.tenderId, b._count]));
  check(G, 'Final BOM and delivery list have different line counts (before delivery is done)', orders.filter((o) =>
    ['SUPPLY_ORDER', 'DELIVERY'].includes(o.stage) && bomCount.has(o.tenderId) && o.delivery && !o.delivery.doneAt
    && bomCount.get(o.tenderId) !== o.delivery.lines.length).map(label), 'WARN');

  // ───── 8. Reminders ─────
  const H = '8. Reminders';
  const open = await prisma.reminder.findMany({ where: { isDone: false }, select: { tenderId: true, remindAt: true, message: true } });
  info('Totals', 'reminders waiting to be sent', open.length);
  check(H, 'reminder more than 2 hours late (is the backend running?)', open.filter((r) => r.remindAt.getTime() < Date.now() - 2 * 3_600_000).map((r) => bid.get(r.tenderId) ?? '?'));
  const closed = new Set(tenders.filter((t) => t.state !== 'OPEN' && !t.supplyOrder).map((t) => t.id));
  check(H, 'reminder still waiting on a closed bid', open.filter((r) => closed.has(r.tenderId)).map((r) => bid.get(r.tenderId)!), 'WARN');
  const paid = new Set(orders.filter((o) => o.stage === 'PAYMENT_RECEIVED').map((o) => o.tenderId));
  check(H, '"payment expected" reminder on an order already paid', open.filter((r) => paid.has(r.tenderId) && r.message.startsWith('Payment for invoice ')).map((r) => bid.get(r.tenderId)!), 'WARN');

  // ───── 9. Users and roles (counts only) ─────
  const I = '9. Users and roles';
  const admins = await prisma.user.count({ where: { isActive: true, role: { name: 'Admin' } } });
  results.push({ level: admins >= 1 ? 'PASS' : 'FAIL', area: I, text: `active Admin users: ${admins}`, count: admins >= 1 ? 0 : 1, ids: [] });
  const emptyRoles = await prisma.role.findMany({ where: { users: { some: { isActive: true } }, permissions: { none: {} } }, select: { name: true } });
  check(I, 'role in use with no permissions at all', emptyRoles.map((r) => r.name), 'WARN');
  const expired = await prisma.user.count({ where: { isActive: true, accessUntil: { lt: new Date() } } });
  results.push({ level: expired ? 'WARN' : 'PASS', area: I, text: 'active users whose access date has passed', count: expired, ids: [] });
  info('Totals', 'active users', await prisma.user.count({ where: { isActive: true } }));

  // ───── Print ─────
  const out: string[] = [];
  out.push(`DB AUDIT  ${new Date().toISOString()}  (read-only, ${((Date.now() - started) / 1000).toFixed(1)} s)`);
  out.push('');
  let area = '';
  for (const r of results) {
    if (r.area !== area) { area = r.area; out.push(`── ${area}`); }
    if (r.level === 'INFO') { out.push(`  INFO  ${r.text}: ${r.count}`); continue; }
    const list = r.ids.length ? `  → ${r.ids.slice(0, SHOW).join(', ')}${r.ids.length > SHOW ? `, +${r.ids.length - SHOW} more` : ''}` : '';
    out.push(`  ${r.level.padEnd(4)}  ${r.text}${r.level === 'PASS' ? '' : ` (${r.count})`}${list}`);
  }
  const count = (l: Level) => results.filter((r) => r.level === l).length;
  out.push('');
  out.push(`SUMMARY: ${count('PASS')} pass, ${count('FAIL')} fail, ${count('WARN')} warn`);
  console.log(out.join('\n'));
}

main()
  .catch((e) => { console.error('Audit stopped:', (e as Error).message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
