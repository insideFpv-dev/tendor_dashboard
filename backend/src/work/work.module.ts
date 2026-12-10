import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { DocumentType, Prisma } from '@prisma/client';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { daysLeft, margin } from '../common/calc';
import { startOfIstDay } from '../common/ist';
import { canViewDocument } from '../documents/document-rules';
import { markDuplicates } from '../documents/file-checks';
import { CalendarSyncService } from '../integrations/integrations.module';
import { PrismaService } from '../prisma/prisma.module';
import { visibilityWhere } from '../tenders/visibility';
import { hasEntryPassId } from '../records/doc-rules';
import { STEPS } from '../flow/steps';
import { byDue, reasonGroup, tasksFor, upcoming, waitingOnOthers, type Task, type WorkTender } from './work-rules';

const DAY = 86_400_000;
const STEP_TITLES = ['', 'Upload', 'Feasibility', 'Cost price', 'Apply on GeM', 'Pre-bid', 'TEC team', 'Competitors', 'Clarifications and Qualifications',
  'RA and final prices', 'Result', 'Supply order', 'ePBG', 'Delivery', 'ATP', 'CRAC and invoice', 'Payment', 'Paid'];

@Injectable()
export class WorkService {
  constructor(private prisma: PrismaService, private calendar: CalendarSyncService) {}

  /** Tenders the user can see, shaped for the work rules. */
  private async tenders(user: AuthUser, where: Prisma.TenderWhereInput = {}): Promise<WorkTender[]> {
    const rows = await this.prisma.tender.findMany({
      where: { AND: [where, visibilityWhere(user), { importBatchId: null }] }, // imported past bids have no tasks
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, state: true, currentStep: true, onHold: true,
        ownerId: true, createdById: true, bidEndDate: true, bidOpeningAt: true, prebidDateTime: true, prebidVenue: true,
        prebidHeld: true, prebidAttending: true, tecDateTime: true, tecVenue: true, projectManagerId: true, tecOtherSales: true, tecOtherTech: true,
        createdAt: true,
        tecAttendees: { select: { side: true } },
        techDecisions: { orderBy: { createdAt: 'desc' }, take: 1, select: { decision: true, reviewOn: true } },
        stepLogs: { where: { action: 'DONE' }, orderBy: { at: 'desc' }, take: 1, select: { at: true } },
        supplyOrder: {
          select: {
            id: true, orderNo: true, stage: true, deliverBy: true, dispatchBy: true, atp: { select: { at: true, location: true } },
            epbg: { select: { id: true } }, invoice: { select: { expectedPaymentOn: true } },
            delivery: { select: { doneAt: true, _count: { select: { lines: true } } } },
          },
        },
        representation: { select: { outcome: true, deadline: true } },
        matchingOffer: { select: { decision: true, respondBy: true } },
        queries: { where: { repliedAt: null }, select: { question: true, replyDue: true } },
        raResult: { select: { closingRank: true } },
        _count: { select: { finalBomLines: true } },
      },
    });
    const bid = user.permissions.includes(P.bidUpload.view);
    return rows.map((t) => ({
      id: t.id, bidNo: t.bidNo, customerName: bid ? t.customerName : null, itemCategory: t.itemCategory, quantity: t.quantity,
      state: t.state, currentStep: t.currentStep, onHold: t.onHold, ownerId: t.ownerId, createdById: t.createdById,
      bidEndDate: t.bidEndDate, bidOpeningAt: t.bidOpeningAt, prebidDateTime: t.prebidDateTime, prebidVenue: t.prebidVenue,
      prebidRecorded: t.prebidHeld != null || t.prebidAttending != null,
      tecDateTime: t.tecDateTime, tecVenue: t.tecVenue,
      tecSalesDone: !!t.tecDateTime && !!t.projectManagerId && (t.tecAttendees.some((a) => a.side === 'SALES') || t.tecOtherSales.length > 0),
      tecTechDone: t.tecAttendees.some((a) => a.side === 'TECH') || t.tecOtherTech.length > 0,
      reviewOn: t.techDecisions[0]?.decision === 'ON_HOLD' ? t.techDecisions[0].reviewOn : null,
      atStepSince: t.stepLogs[0]?.at ?? t.createdAt,
      order: t.supplyOrder ? {
        id: t.supplyOrder.id, orderNo: t.supplyOrder.orderNo, stage: t.supplyOrder.stage, deliverBy: t.supplyOrder.deliverBy,
        dispatchBy: t.supplyOrder.dispatchBy, atpAt: t.supplyOrder.atp?.at ?? null, atpLocation: t.supplyOrder.atp?.location ?? null,
        epbgDone: !!t.supplyOrder.epbg, expectedPaymentOn: t.supplyOrder.invoice?.expectedPaymentOn ?? null,
      } : null,
      representationDeadline: t.representation?.outcome === 'PENDING' ? (t.representation.deadline ?? t.bidEndDate) : null,
      matchingRespondBy: t.matchingOffer && !t.matchingOffer.decision ? t.matchingOffer.respondBy : null,
      openQueries: t.state === 'OPEN' ? t.queries : [],
      finalBom: {
        open: t.raResult?.closingRank === 1 || t.state === 'WON' || t.state === 'WON_MATCHED' || !!t.supplyOrder,
        items: t._count.finalBomLines + (t.supplyOrder?.delivery?._count.lines ?? 0),
        deliveryDone: !!t.supplyOrder?.delivery?.doneAt,
      },
    }));
  }

  // ───── My work ─────

  async myWork(user: AuthUser) {
    const now = new Date();
    const all = await this.tenders(user, { OR: [{ state: 'OPEN' }, { state: { in: ['WON', 'WON_MATCHED'] }, currentStep: { lte: 16 } }] });
    const idTasks = user.permissions.includes(P.employeeDocs.edit) ? await this.missingIdTasks(now) : [];
    const tasks = [...all.flatMap((t) => tasksFor(t, user.permissions, now)), ...idTasks].sort(byDue)
      // "locked": can't be done yet (who qualified opens on the TEC day, final prices after the bid closes)
      .map((x) => ({ ...x, daysLeft: daysLeft(x.due, now), locked: !!x.opensOn && now < (x.step === 8 ? startOfIstDay(x.opensOn) : x.opensOn) }));
    const waiting = all.filter((t) => waitingOnOthers(t, user.id, user.permissions)).map((t) => ({
      tenderId: t.id, bidNo: t.bidNo, title: t.customerName ?? t.itemCategory ?? t.bidNo, step: t.currentStep,
      stepTitle: STEP_TITLES[Math.min(t.currentStep, 17)], since: t.atStepSince, orderId: t.order?.id ?? null,
    })).sort((a, b) => a.since.getTime() - b.since.getTime());
    const coming = all.flatMap((t) => upcoming(t, now)).sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 12);
    const due = (n: number) => tasks.filter((x) => x.daysLeft != null && x.daysLeft <= n).length;
    return {
      summary: {
        dueIn3Days: due(3),
        dueThisWeek: due(7),
        waitingOnOthers: waiting.length,
        closingIn7Days: all.filter((t) => t.state === 'OPEN' && t.currentStep <= 9 && t.bidEndDate && t.bidEndDate >= now && t.bidEndDate.getTime() - now.getTime() <= 7 * DAY).length,
      },
      tasks, waiting, upcoming: coming,
    };
  }

  /**
   * HR / Admin: people going to a TEC or ATP in the next 14 days without an ID on file for the
   * gate pass (brief v2, Part C 16). One task per person and meeting.
   */
  private async missingIdTasks(now: Date): Promise<Task[]> {
    const until = new Date(now.getTime() + 14 * DAY);
    const [tecs, atps] = await Promise.all([
      this.prisma.tender.findMany({
        where: { state: 'OPEN', tecDateTime: { gte: now, lte: until } },
        select: { id: true, bidNo: true, customerName: true, itemCategory: true, tecDateTime: true, tecAttendees: { select: { user: { select: { id: true, name: true } } } } },
      }),
      this.prisma.supplyOrder.findMany({
        where: { stage: 'ATP', atp: { at: { gte: now, lte: until } } },
        select: { id: true, orderNo: true, atp: { select: { at: true, techTeam: true, salesTeam: true } }, tender: { select: { id: true, bidNo: true, customerName: true, itemCategory: true } } },
      }),
    ]);
    const atpNames = [...new Set(atps.flatMap((o) => [...(o.atp?.techTeam ?? []), ...(o.atp?.salesTeam ?? [])]))];
    const atpUsers = atpNames.length ? await this.prisma.user.findMany({ where: { name: { in: atpNames } }, select: { id: true, name: true } }) : [];
    const ids = [...new Set([...tecs.flatMap((t) => t.tecAttendees.map((a) => a.user.id)), ...atpUsers.map((u) => u.id)])];
    if (!ids.length) return [];
    const docs = await this.prisma.employeeDocument.findMany({ where: { userId: { in: ids } }, select: { userId: true, type: true, validUntil: true } });
    const missing = (uid: string) => !hasEntryPassId(docs.filter((d) => d.userId === uid), now);
    const out: Task[] = [];
    for (const t of tecs) {
      for (const a of t.tecAttendees) {
        if (!missing(a.user.id)) continue;
        out.push({ tenderId: t.id, orderId: null, bidNo: t.bidNo, title: t.customerName ?? t.itemCategory ?? t.bidNo, step: 6,
          text: `Add ${a.user.name}'s ID for the TEC gate pass`, due: t.tecDateTime, dueLabel: 'TEC', opensOn: null, href: `/employee-documents?user=${a.user.id}` });
      }
    }
    for (const o of atps) {
      for (const n of [...(o.atp?.techTeam ?? []), ...(o.atp?.salesTeam ?? [])]) {
        const u = atpUsers.find((x) => x.name === n);
        if (!u || !missing(u.id)) continue;
        out.push({ tenderId: o.tender.id, orderId: o.id, bidNo: o.tender.bidNo, title: o.tender.customerName ?? o.tender.itemCategory ?? o.tender.bidNo, step: 14,
          text: `Add ${u.name}'s ID for the ATP gate pass`, due: o.atp!.at, dueLabel: 'ATP', opensOn: null, href: `/employee-documents?user=${u.id}` });
      }
    }
    return out;
  }

  // ───── Calendar ─────

  async calendarEvents(user: AuthUser, from: Date, to: Date) {
    if (to.getTime() - from.getTime() > 100 * DAY) throw new BadRequestException('Ask for at most 100 days at a time');
    const can = (p: string) => user.permissions.includes(p);
    const inRange = { gte: from, lt: to };
    const rows = await this.prisma.tender.findMany({
      where: {
        AND: [visibilityWhere(user), { state: { in: ['OPEN', 'WON', 'WON_MATCHED'] } }, {
          OR: [
            { bidEndDate: inRange }, { bidOpeningAt: inRange }, { prebidDateTime: inRange }, { tecDateTime: inRange },
            { supplyOrder: { OR: [{ deliverBy: inRange }, { dispatchBy: inRange }, { atp: { at: inRange } }, { epbg: { validUntil: inRange } }, { warrantyEndsOn: inRange }] } },
            { queries: { some: { repliedAt: null, replyDue: inRange } } }, { representation: { deadline: inRange } },
            { raResult: { at: inRange } }, { matchingOffer: { respondBy: inRange } },
          ],
        }],
      },
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, state: true, currentStep: true,
        bidEndDate: true, bidOpeningAt: true, prebidDateTime: true, prebidVenue: true, tecDateTime: true, tecVenue: true,
        calendarEvents: { where: { status: 'SCHEDULED', kind: 'TEC' }, select: { googleEventId: true, syncError: true } },
        queries: { where: { repliedAt: null }, select: { replyDue: true } },
        representation: { select: { deadline: true, outcome: true } },
        raResult: { select: { at: true } },
        matchingOffer: { select: { respondBy: true, decision: true } },
        supplyOrder: {
          select: {
            id: true, orderNo: true, stage: true, deliverBy: true, dispatchBy: true, deliveryCity: true, warrantyEndsOn: true,
            epbg: { select: { validUntil: true } },
            atp: { select: { at: true, location: true } },
            calendarEvents: { where: { status: 'SCHEDULED', kind: 'ATP' }, select: { googleEventId: true, syncError: true } },
          },
        },
      },
    });
    const events: { kind: string; at: Date; allDay: boolean; title: string; bidNo: string; place: string | null; href: string; google: 'sent' | 'error' | null }[] = [];
    const within = (d: Date | null): d is Date => !!d && d >= from && d < to;
    for (const t of rows) {
      const title = (can(P.bidUpload.view) ? t.customerName : null) ?? `${t.itemCategory ?? 'Item'} × ${t.quantity ?? '—'}`;
      const base = { title, bidNo: t.bidNo, href: `/tenders/${t.id}` };
      const g = (e?: { googleEventId: string | null; syncError: string | null }) => (e?.syncError ? 'error' as const : e?.googleEventId ? 'sent' as const : null);
      if (t.state === 'OPEN') {
        if (within(t.bidEndDate) && t.currentStep <= 9) events.push({ ...base, kind: 'Bid closes', at: t.bidEndDate, allDay: false, place: null, google: null });
        if (within(t.bidOpeningAt) && can(P.bidUpload.view)) events.push({ ...base, kind: 'Bid opens', at: t.bidOpeningAt, allDay: false, place: null, google: null });
        if (within(t.prebidDateTime) && (can(P.prebid.view) || can(P.bidUpload.view))) events.push({ ...base, kind: 'Pre-bid', at: t.prebidDateTime, allDay: false, place: t.prebidVenue, google: null });
        if (within(t.tecDateTime) && (can(P.tecTeam.view) || can(P.tecTech.view))) events.push({ ...base, kind: 'TEC', at: t.tecDateTime, allDay: false, place: t.tecVenue, google: g(t.calendarEvents[0]) });
        if (can(P.tecOutcome.view) || can(P.techReview.view)) for (const q of t.queries) if (within(q.replyDue)) events.push({ ...base, kind: 'Clarification due', at: q.replyDue, allDay: false, place: null, google: null });
        if (t.representation?.outcome === 'PENDING' && within(t.representation.deadline) && can(P.tecOutcome.view)) events.push({ ...base, kind: 'Representation due', at: t.representation.deadline, allDay: false, place: null, google: null });
        if (within(t.raResult?.at ?? null) && can(P.finalPrices.view)) events.push({ ...base, kind: 'Reverse auction', at: t.raResult!.at!, allDay: false, place: null, google: null });
        if (t.matchingOffer && !t.matchingOffer.decision && within(t.matchingOffer.respondBy) && can(P.finalPrices.view)) events.push({ ...base, kind: 'Matching offer due', at: t.matchingOffer.respondBy, allDay: false, place: null, google: null });
      }
      const o = t.supplyOrder;
      if (o && (t.state === 'WON' || t.state === 'WON_MATCHED')) {
        const href = `/orders/${o.id}`;
        const orderTitle = `${title}${o.orderNo ? ` · ${o.orderNo}` : ''}`;
        const pending = o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY';
        if (pending && (can(P.supplyOrders.view) || can(P.delivery.view))) {
          if (within(o.dispatchBy)) events.push({ ...base, title: orderTitle, href, kind: 'Dispatch by', at: o.dispatchBy, allDay: true, place: o.deliveryCity, google: null });
          if (within(o.deliverBy)) events.push({ ...base, title: orderTitle, href, kind: 'Deliver by', at: o.deliverBy, allDay: true, place: o.deliveryCity, google: null });
        }
        if (o.atp?.at && within(o.atp.at) && can(P.atp.view)) events.push({ ...base, title: orderTitle, href, kind: 'ATP', at: o.atp.at, allDay: false, place: o.atp.location, google: g(o.calendarEvents[0]) });
        if (o.epbg && within(o.epbg.validUntil) && can(P.epbg.view)) events.push({ ...base, title: orderTitle, href, kind: 'ePBG expires', at: o.epbg.validUntil, allDay: true, place: null, google: null });
        if (within(o.warrantyEndsOn) && can(P.supplyOrders.view)) events.push({ ...base, title: orderTitle, href, kind: 'Warranty ends', at: o.warrantyEndsOn, allDay: true, place: null, google: null });
      }
    }
    events.sort((a, b) => a.at.getTime() - b.at.getTime());
    const sync = await this.calendar.status();
    return { events, google: { on: sync.configured && sync.enabled, group: sync.group, pending: sync.pending, lastError: sync.lastError } };
  }

  // ───── Documents library ─────

  async documents(user: AuthUser, f: { type?: string; stage?: string; q?: string }) {
    const types = Object.values(DocumentType) as string[];
    const stages = ['BID', 'TEC', 'ORDER', 'DELIVERY', 'ATP'];
    const q = f.q?.trim().slice(0, 80);
    const rows = await this.prisma.tenderDocument.findMany({
      where: {
        tender: visibilityWhere(user),
        ...(f.type && types.includes(f.type) ? { type: f.type as DocumentType } : {}),
        ...(f.stage && stages.includes(f.stage) ? { stage: f.stage as 'BID' } : {}),
        ...(q ? { OR: [{ fileName: { contains: q, mode: 'insensitive' } }, { title: { contains: q, mode: 'insensitive' } }, { tender: { bidNo: { contains: q, mode: 'insensitive' } } }] } : {}),
      },
      orderBy: { uploadedAt: 'desc' },
      take: 500,
      include: {
        uploadedBy: { select: { name: true } },
        tender: { select: { id: true, bidNo: true, customerName: true, itemCategory: true } },
        supplyOrder: { select: { id: true, orderNo: true } },
      },
    });
    const visible = rows.filter((d) => canViewDocument(d.type, user.permissions));
    // Duplicates: the same file twice on one tender
    const byTender = new Map<string, typeof visible>();
    for (const d of visible) byTender.set(d.tenderId, [...(byTender.get(d.tenderId) ?? []), d]);
    const marked = [...byTender.values()].flatMap((list) => markDuplicates(list));
    const bid = user.permissions.includes(P.bidUpload.view);
    return marked
      .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())
      .map(({ fileUrl: _k, sha256: _h, ...d }) => ({ ...d, tender: { ...d.tender, customerName: bid ? d.tender.customerName : null } }));
  }

  // ───── Reports ─────

  /**
   * One row per visible bid with the dates and amounts the Reports page needs; the page filters,
   * groups and drills down in the browser. Amounts the user may not see are null (and flagged in `can`).
   */
  async reportRecords(user: AuthUser) {
    const can = (p: string) => user.permissions.includes(p);
    const seeQuote = can(P.apply.view);
    const seeCost = can(P.costing.view);
    const seeOrder = can(P.supplyOrders.view) || can(P.payment.view);
    const seePay = can(P.payment.view);
    const rows = await this.prisma.tender.findMany({
      where: visibilityWhere(user),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, bidNo: true, state: true, currentStep: true, createdAt: true, bidEndDate: true, appliedAt: true, qualified: true,
        quotedPrice: true, costPrice: true, reverseAuction: true, itemCategory: true, quantity: true, organisation: true, customerName: true,
        noBidReason: true, lostReason: true, noBidCategory: true, lossCategory: true,
        customer: { select: { id: true, unitName: true, organisation: true } },
        owner: { select: { id: true, name: true, role: { select: { name: true } } } },
        techDecisions: { orderBy: { createdAt: 'desc' }, take: 1, select: { decision: true, createdAt: true } },
        stepLogs: { where: { action: 'DONE', step: { in: [2, 10] } }, select: { step: true, at: true } },
        competitors: { where: { competitor: { isOurCompany: true } }, select: { finalPrice: true } },
        supplyOrder: {
          select: {
            id: true, orderNo: true, orderDate: true, deliverBy: true, orderValue: true, stage: true,
            extensions: { where: { approved: true }, orderBy: { newDeliverBy: 'desc' }, take: 1, select: { newDeliverBy: true } },
            delivery: { select: { doneAt: true } }, atp: { select: { completedAt: true } },
            invoice: { select: { invoiceDate: true, expectedPaymentOn: true, cracDate: true } },
            payments: { select: { receivedOn: true, amount: true, deductions: { select: { amount: true, status: true } } } }, epbg: { select: { validUntil: true } },
          },
        },
      },
    });
    const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
    const num = (v: unknown, ok: boolean) => (ok && v != null ? Number(v) : null);
    const OUTCOME: Record<string, string> = { OPEN: 'Open', WON: 'Won', WON_MATCHED: 'Won', LOST: 'Lost', DISQUALIFIED: 'Lost', NO_BID: 'Passed', CANCELLED: 'Cancelled' };
    const ORDER_STAGE: Record<string, string> = { SUPPLY_ORDER: 'Supply Order', DELIVERY: 'Delivery', ATP: 'ATP', COMPLETED: 'CRAC & Invoice', INVOICED: 'Payment', PAYMENT_RECEIVED: 'Warranty' };
    const records = rows.map((t) => {
      const o = t.supplyOrder;
      const outcome = OUTCOME[t.state] ?? 'Open';
      const decision = t.stepLogs.find((l) => l.step === 2)?.at ?? t.techDecisions[0]?.createdAt ?? null;
      const final = t.competitors[0]?.finalPrice ?? null;
      const wonValue = outcome === 'Won' ? (o?.orderValue ?? final ?? t.quotedPrice) : null;
      const m = outcome === 'Won' && seeCost ? margin(final ?? t.quotedPrice, t.costPrice) : null;
      const stage = o ? ORDER_STAGE[o.stage] ?? 'Supply Order' : outcome === 'Open' ? (STEPS[t.currentStep - 1]?.title ?? 'Open') : outcome === 'Won' ? 'Supply Order' : outcome;
      const invoice = o?.invoice ?? null;
      const pays = o?.payments ?? [];
      const settled = o?.stage === 'PAYMENT_RECEIVED';
      const lastPay = pays.reduce((m: Date | null, p: { receivedOn: Date }) => (!m || p.receivedOn > m ? p.receivedOn : m), null as Date | null);
      // Received = bank credits plus accepted deductions (what settles the invoice)
      const credited = pays.reduce((n, p) => n + Number(p.amount) + p.deductions.filter((d) => d.status !== 'PENDING').reduce((m, d) => m + Number(d.amount), 0), 0);
      const payDue = invoice ? invoice.expectedPaymentOn ?? new Date(invoice.invoiceDate.getTime() + 30 * DAY) : null;
      return {
        id: t.id, bidNo: t.bidNo, uploaded: day(t.createdAt), close: day(t.bidEndDate),
        customerId: t.customer?.id ?? null, customer: t.customer?.unitName ?? t.customerName ?? '—',
        org: t.customer?.organisation ?? t.organisation ?? '—', category: t.itemCategory ?? '—', quantity: t.quantity,
        ownerId: t.owner?.id ?? null, owner: t.owner?.name ?? 'Unassigned', team: t.owner?.role.name ?? '—',
        decision: day(decision), pass: t.techDecisions[0]?.decision === 'YES' || t.currentStep >= 3, submitted: day(t.appliedAt),
        qualified: t.qualified === true, outcome, resolved: day(t.stepLogs.find((l) => l.step === 10)?.at),
        ra: t.reverseAuction == null ? null : t.reverseAuction ? 'Yes' : 'No', stage,
        reason: reasonGroup({ ...t, techSaidNo: t.techDecisions[0]?.decision === 'NO' }) ?? '',
        quoted: num(t.quotedPrice, seeQuote), won: num(wonValue, seeOrder || seeQuote), marginPct: m?.pct ?? null,
        orderId: o?.id ?? null, orderNo: o?.orderNo ?? null, so: day(o?.orderDate), orderValue: num(o?.orderValue, seeOrder),
        deliveryDue: day(o?.extensions[0]?.newDeliverBy ?? o?.deliverBy), delivered: day(o?.delivery?.doneAt), atp: day(o?.atp?.completedAt),
        invoice: day(invoice?.invoiceDate), payDue: day(payDue), paid: settled ? day(lastPay) : null, received: num(pays.length ? credited : invoice ? 0 : null, seePay),
        epbg: day(o?.epbg?.validUntil),
      };
    });
    return { asOf: new Date().toISOString(), can: { quoted: seeQuote, cost: seeCost, order: seeOrder, payment: seePay }, records };
  }

  async reports(user: AuthUser, f: { months?: number; org?: string; item?: string } = {}) {
    const can = (p: string) => user.permissions.includes(p);
    const now = new Date();
    const yearAgo = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() + 1, 1));
    // Filters (brief v2 mockup 15): period (bids uploaded in the last N months), organisation, item category
    const since = f.months ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - f.months, now.getUTCDate())) : null;
    const options = await this.prisma.tender.findMany({ where: visibilityWhere(user), select: { organisation: true, itemCategory: true, customer: { select: { organisation: true } } } });
    const rows = await this.prisma.tender.findMany({
      where: {
        AND: [
          visibilityWhere(user),
          since ? { createdAt: { gte: since } } : {},
          f.org ? { OR: [{ organisation: f.org }, { customer: { organisation: f.org } }] } : {},
          f.item ? { itemCategory: f.item } : {},
        ],
      },
      select: {
        id: true, state: true, currentStep: true, appliedAt: true, quotedPrice: true, costPrice: true, qualified: true, noBidReason: true, lostReason: true, noBidCategory: true, lossCategory: true,
        createdAt: true, bidNo: true, customerName: true,
        techDecisions: { orderBy: { createdAt: 'desc' }, take: 1, select: { decision: true } },
        stepLogs: { where: { action: 'DONE', step: { in: [2, 10] } }, select: { step: true, at: true, newValue: true } },
        competitors: { where: { competitor: { isOurCompany: true } }, select: { finalPrice: true } },
        supplyOrder: { select: { stage: true, atp: { select: { completedAt: true } }, payments: { select: { receivedOn: true, amount: true } } } },
      },
    });

    const won = rows.filter((t) => t.state === 'WON' || t.state === 'WON_MATCHED').length;
    const lost = rows.filter((t) => t.state === 'LOST' || t.state === 'DISQUALIFIED').length;
    // Bids submitted (applied) vs won, by month (IST months), last 12
    const monthKey = (d: Date) => { const s = new Date(d.getTime() + 330 * 60_000); return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, '0')}`; };
    const months: string[] = [];
    for (let i = 11; i >= 0; i--) months.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15))));
    const byMonth = months.map((m) => ({ month: m, submitted: 0, won: 0 }));
    const idx = new Map(months.map((m, i) => [m, i]));
    for (const t of rows) {
      if (t.appliedAt && t.appliedAt >= yearAgo) { const i = idx.get(monthKey(t.appliedAt)); if (i != null) byMonth[i]!.submitted++; }
      const result = t.stepLogs.find((l) => l.step === 10);
      if ((t.state === 'WON' || t.state === 'WON_MATCHED') && result && result.at >= yearAgo) { const i = idx.get(monthKey(result.at)); if (i != null) byMonth[i]!.won++; }
    }
    // Funnel
    const funnel = [
      { label: 'Uploaded', count: rows.length },
      { label: 'Tech said yes', count: rows.filter((t) => t.currentStep >= 3 || t.techDecisions[0]?.decision === 'YES').length },
      { label: 'Applied on GeM', count: rows.filter((t) => t.appliedAt).length },
      { label: 'Qualified at TEC', count: rows.filter((t) => t.qualified === true).length },
      { label: 'Won', count: won },
    ];
    // Reasons for losing or passing
    const reasons = new Map<string, number>();
    for (const t of rows) {
      const g = reasonGroup({ ...t, techSaidNo: t.techDecisions[0]?.decision === 'NO' });
      if (g) reasons.set(g, (reasons.get(g) ?? 0) + 1);
    }
    const recentReasons = rows
      .filter((t) => t.state === 'NO_BID' || t.state === 'LOST' || t.state === 'DISQUALIFIED' || t.state === 'CANCELLED')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 10)
      .map((t) => ({
        id: t.id, bidNo: t.bidNo, state: t.state,
        reason: t.state === 'NO_BID' ? t.noBidReason : !can(P.finalPrices.view) && /₹/.test(t.lostReason ?? '') ? 'Lost on price' : t.lostReason,
      }));
    // Pipeline value: quoted prices of applied bids still open
    const pipeline = can(P.apply.view)
      ? rows.filter((t) => t.state === 'OPEN' && t.appliedAt && t.quotedPrice).reduce((s, t) => s + Number(t.quotedPrice), 0) : null;
    // Average margin on won bids (our final price against the cost price): cost viewers only
    let avgMarginPct: number | null = null;
    if (can(P.costing.view)) {
      const m = rows.filter((t) => t.state === 'WON' || t.state === 'WON_MATCHED').map((t) => margin(t.competitors[0]?.finalPrice ?? t.quotedPrice, t.costPrice)).filter((x): x is { amount: number; pct: number } => !!x);
      avgMarginPct = m.length ? Math.round((m.reduce((s, x) => s + x.pct, 0) / m.length) * 10) / 10 : null;
    }
    // Days from completion (ATP certificate) to payment
    let avgDaysToPayment: number | null = null;
    let paidTotal: number | null = null;
    if (can(P.payment.view) || can(P.supplyOrders.view)) {
      const d = rows.map((t) => t.supplyOrder).filter((o) => o?.atp?.completedAt && o.stage === 'PAYMENT_RECEIVED' && o.payments.length)
        .map((o) => Math.max(0, Math.round((Math.max(...o!.payments.map((p) => p.receivedOn.getTime())) - o!.atp!.completedAt!.getTime()) / DAY)));
      avgDaysToPayment = d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : null;
      if (can(P.payment.view)) paidTotal = rows.reduce((s, t) => s + (t.supplyOrder?.payments ?? []).reduce((n, p) => n + Number(p.amount), 0), 0);
    }
    // Days Tech took to decide (upload → step 2 done), median
    const reviewDays = rows
      .map((t) => { const l = t.stepLogs.find((x) => x.step === 2); return l ? (l.at.getTime() - t.createdAt.getTime()) / DAY : null; })
      .filter((d): d is number => d != null).sort((a, b) => a - b);
    const medianReviewDays = reviewDays.length ? Math.round(reviewDays[Math.floor(reviewDays.length / 2)]! * 10) / 10 : null;
    return {
      winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
      won, lost, open: rows.filter((t) => t.state === 'OPEN').length, noBid: rows.filter((t) => t.state === 'NO_BID').length,
      byMonth, funnel,
      reasons: [...reasons.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      recentReasons, pipeline, avgMarginPct, avgDaysToPayment, paidTotal,
      submitted: rows.filter((t) => t.appliedAt).length,
      orgs: [...new Set(options.map((o) => o.customer?.organisation ?? o.organisation).filter((x): x is string => !!x))].sort(),
      items: [...new Set(options.map((o) => o.itemCategory).filter((x): x is string => !!x))].sort(),
      medianReviewDays,
    };
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class WorkController {
  constructor(private work: WorkService) {}

  @Get('me/work')
  myWork(@CurrentUser() u: AuthUser) {
    return this.work.myWork(u);
  }

  @Get('calendar')
  calendar(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const f = from ? new Date(from) : new Date(Date.now() - 7 * DAY);
    const t = to ? new Date(to) : new Date(f.getTime() + 42 * DAY);
    if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || t <= f) throw new BadRequestException('Give a valid from and to date');
    return this.work.calendarEvents(u, f, t);
  }

  @Get('documents')
  @RequirePermissions(P.documents.view)
  documents(@CurrentUser() u: AuthUser, @Query('type') type?: string, @Query('stage') stage?: string, @Query('q') q?: string) {
    return this.work.documents(u, { type, stage, q });
  }

  @Get('reports/records')
  reportRecords(@CurrentUser() u: AuthUser) {
    if (!u.permissions.includes(P.reports.view)) throw new ForbiddenException('You do not have permission for this action');
    return this.work.reportRecords(u);
  }

  @Get('reports')
  reports(@CurrentUser() u: AuthUser, @Query('months') months?: string, @Query('org') org?: string, @Query('item') item?: string) {
    if (!u.permissions.includes(P.reports.view)) throw new ForbiddenException('You do not have permission for this action');
    const m = Number(months);
    return this.work.reports(u, { months: Number.isInteger(m) && m > 0 && m <= 120 ? m : undefined, org: org?.slice(0, 200) || undefined, item: item?.slice(0, 200) || undefined });
  }
}

@Module({ controllers: [WorkController], providers: [WorkService] })
export class WorkModule {}
