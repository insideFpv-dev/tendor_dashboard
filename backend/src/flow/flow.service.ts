import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Tender } from '@prisma/client';
import { AuthUser } from '../auth/guards';
import { P } from '../auth/permissions';
import { addDays } from '../common/dates';
import { specsMissing } from '../documents/spec-parser';
import { fmtIst, fmtIstDate, fmtIstRange, startOfIstDay } from '../common/ist';
import { NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersService } from '../reminders/reminders.module';
import { CalendarSyncService } from '../integrations/integrations.module';
import { nameKey } from '../migration/map-to-14-steps';
import { canSeeTender } from '../tenders/visibility';
import {
  ApplyDto, BidItemsDto, CancelDto, CompetitorsDto, CorrigendumDto, CostDto, FinalDto, ItemPriceDto, MatchingDecisionDto, MatchingOfferDto,
  PrebidDto, QualificationDto, QueryDto, QueryReplyDto, QuoteDraftDto, RaDto, ReasonDto, RepresentationDto, ReviewDto, TecSalesDto, TecTechDto,
} from './flow.dto';
import { Action, blockedReason, FlowFacts, isWon, PAID_STEP, rank, resultOf, STEPS, tecTeamComplete } from './steps';

const FMT = { dateTime: fmtIst, date: fmtIstDate, startOfDay: startOfIstDay };
const clean = (names: string[] = []) => [...new Set(names.map((n) => n.trim()).filter(Boolean))];

type Loaded = Tender & {
  tecAttendees: { userId: string; side: 'TECH' | 'SALES' }[];
  prebidAttendees: { userId: string }[];
  competitors: { competitorId: string; competitor: { isOurCompany: boolean } }[];
  representation: { outcome: string } | null;
  items: { id: string; qty: number }[];
};

/**
 * The 14-step flow, steps 1–10 (rebuild brief, Part B). Every action:
 *   1. loads the tender (404 if the user may not see it)
 *   2. checks the step rules (order and dates) → 409 with the reason
 *   3. saves, records who did it in the step log, and notifies the next people.
 * Steps 11–14 (orders) come in Phase 4.
 */
@Injectable()
export class FlowService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private reminders: RemindersService,
    private calendar: CalendarSyncService,
  ) {}

  // ──────────────── Step 1 · Sales: send the checked bid to Tech ────────────────

  async submit(id: string, user: AuthUser) {
    const t = await this.load(id, user, 'submit');
    if (t.bidNo.startsWith('DRAFT-') || !t.bidEndDate) {
      throw new BadRequestException('Bid No and Bid Submission Deadline are required before sending to Tech');
    }
    // Standard specs from the tech specification (data sheet) are required
    const missingSpecs = specsMissing(t.specs);
    if (missingSpecs.length) throw new BadRequestException(`Enter the standard specs before sending to Tech: ${missingSpecs.join(', ')}`);
    const customerId = await this.linkCustomer(t);
    await this.prisma.tender.update({ where: { id }, data: { currentStep: 2, status: 'PENDING_TECH_REVIEW', customerId } });
    await this.done(id, 1, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], permissions: [P.techReview.edit] }, actorId: user.id, tenderId: id,
      type: 'TECH_REVIEW_REQUIRED',
      message: `New bid ${t.bidNo} (${t.itemCategory ?? ''} × ${t.quantity ?? '-'}) needs Tech review. Closes ${fmtIst(t.bidEndDate)}`,
    });
    await this.reminders.schedule({
      tenderId: id, userIds: [ownerOf(t)], date: t.bidEndDate,
      event: 'BID_CLOSE',
      message: `Bid ${t.bidNo} closes on ${fmtIst(t.bidEndDate)}`,
    });
  }

  // ──────────────── Step 2 · Tech: can we do it? ────────────────

  async review(id: string, user: AuthUser, dto: ReviewDto) {
    const t = await this.load(id, user, 'review');
    let reviewOn: Date | undefined;
    if (dto.decision === 'ON_HOLD') {
      const days = Number(await this.prisma.getSetting('ON_HOLD_DEFAULT_REMINDER_DAYS', '3'));
      reviewOn = dto.reviewOn ? new Date(dto.reviewOn) : addDays(new Date(), days);
      if (reviewOn < startOfIstDay(new Date())) throw new BadRequestException('The review date must be today or later');
    }
    const now = new Date();
    const rows = dto.quick ? [] : dto.requirements;
    await this.prisma.$transaction([
      ...(dto.quick ? [] : [
        this.prisma.specRequirement.deleteMany({ where: { tenderId: id } }),
        this.prisma.specRequirement.createMany({
          data: rows.map((r, i) => ({
            tenderId: id, position: i, text: r.text.trim(), result: r.result, note: r.note?.trim() || null,
            decidedById: user.id, decidedAt: now,
          })),
        }),
      ]),
      this.prisma.techDecision.create({
        data: { tenderId: id, decision: dto.decision, reason: dto.reason, reviewOn, decidedById: user.id },
      }),
      this.prisma.tender.update({
        where: { id },
        data: dto.decision === 'YES'
          ? { currentStep: 3, onHold: false, status: 'COSTING' }
          : dto.decision === 'NO'
            ? { state: 'NO_BID', noBidReason: dto.reason, onHold: false, status: 'NOT_BIDDING' }
            : { onHold: true, status: 'ON_HOLD' },
      }),
    ]);
    await this.reminders.cancel(id, 'On-Hold Review');
    const notMet = rows.filter((r) => r.result !== 'MET').length;

    if (dto.decision === 'YES') {
      await this.done(id, 2, user);
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)], permissions: [P.costing.edit] }, actorId: user.id, tenderId: id,
        type: 'TECH_ACCEPTED',
        message: `Tech said Yes to ${t.bidNo}${notMet ? ` (${notMet} deviation${notMet === 1 ? '' : 's'})` : ''}. Next: cost price.`,
      });
    } else if (dto.decision === 'NO') {
      await this.done(id, 2, user, 'NO_BID');
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id, email: true,
        type: 'TECH_REJECTED', message: `${t.bidNo} closed as no-bid by Tech: ${dto.reason}`,
      });
    } else {
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
        type: 'TECH_ON_HOLD', message: `${t.bidNo} is on hold until ${fmtIstDate(reviewOn)}: ${dto.reason}`,
      });
      await this.reminders.schedule({
        tenderId: id, userIds: [user.id], date: reviewOn!, daysBefore: [0],
        message: `On-hold review: decide on bid ${t.bidNo}`,
      });
    }
  }

  /**
   * Tech changes a Yes before the bid is applied: No closes it as no-bid; On hold takes it back to
   * Feasibility until the review date; Yes again just records it. Every decision stays in the history.
   */
  async reviewEdit(id: string, user: AuthUser, dto: ReviewDto) {
    const t = await this.load(id, user, 'reviewEdit');
    let reviewOn: Date | undefined;
    if (dto.decision === 'ON_HOLD') {
      const days = Number(await this.prisma.getSetting('ON_HOLD_DEFAULT_REMINDER_DAYS', '3'));
      reviewOn = dto.reviewOn ? new Date(dto.reviewOn) : addDays(new Date(), days);
      if (reviewOn < startOfIstDay(new Date())) throw new BadRequestException('The review date must be today or later');
    }
    if (dto.decision !== 'YES' && !(dto.reason?.trim().length)) throw new BadRequestException('Enter the Reason');
    await this.prisma.$transaction([
      this.prisma.techDecision.create({ data: { tenderId: id, decision: dto.decision, reason: dto.reason, reviewOn, decidedById: user.id } }),
      ...(dto.decision === 'NO'
        ? [this.prisma.tender.update({ where: { id }, data: { state: 'NO_BID', noBidReason: dto.reason, onHold: false, status: 'NOT_BIDDING' } })]
        : dto.decision === 'ON_HOLD'
          ? [this.prisma.tender.update({ where: { id }, data: { currentStep: 2, onHold: true, status: 'ON_HOLD' } })]
          : []),
    ]);
    await this.prisma.activityLog.create({
      data: { tenderId: id, userId: user.id, action: 'DECISION_CHANGED', details: { to: dto.decision, reason: dto.reason ?? null } as Prisma.InputJsonValue },
    });
    if (dto.decision === 'NO') await this.done(id, t.currentStep, user, 'NO_BID');
    if (dto.decision === 'ON_HOLD') {
      await this.reminders.schedule({ tenderId: id, userIds: [user.id], date: reviewOn!, daysBefore: [0], message: `On-hold review: decide on bid ${t.bidNo}` });
    }
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id, email: dto.decision === 'NO',
      type: 'TECH_DECISION_CHANGED',
      message: dto.decision === 'NO' ? `Tech changed ${t.bidNo} to No: closed as no-bid. ${dto.reason}`
        : dto.decision === 'ON_HOLD' ? `Tech put ${t.bidNo} back on hold until ${fmtIstDate(reviewOn)}: ${dto.reason}`
          : `Tech confirmed Yes for ${t.bidNo}.`,
    });
  }

  // ──────────────── Step 3 · Tech: cost price (and BOM) ────────────────

  async cost(id: string, user: AuthUser, dto: CostDto) {
    const t = await this.load(id, user, 'cost');
    // With bid items: cost per unit for each one; the total cost price is worked out from them
    const total = this.perItem(t, dto.prices, dto.costPrice, 'cost');
    await this.prisma.$transaction([
      this.prisma.bomItem.deleteMany({ where: { tenderId: id } }),
      this.prisma.bomItem.createMany({ data: (dto.items ?? []).map((i) => ({ ...i, tenderId: id })) }),
      ...(dto.prices ?? []).map((p) => this.prisma.bidItem.update({ where: { id: p.itemId }, data: { costPerUnit: p.perUnit } })),
      this.prisma.tender.update({ where: { id }, data: { costPrice: total, currentStep: 4, status: 'QUOTATION' } }),
    ]);
    await this.done(id, 3, user);
    // No figures to Sales (Part D): only that the step is done
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'COST_READY', message: `Tech has entered the cost price for ${t.bidNo}. Next: apply on GeM.`,
    });
  }

  // ──────────────── Step 4 · Sales: apply on GeM ────────────────

  /** Step 4 draft: keep the quoted price (or per-unit prices) as typed; applying is still a separate step. */
  async quoteDraft(id: string, user: AuthUser, dto: QuoteDraftDto) {
    const t = await this.load(id, user, 'apply');
    const known = new Set(t.items.map((i) => i.id));
    const prices = (dto.prices ?? []).filter((p) => known.has(p.itemId) && p.perUnit > 0);
    const total = prices.length
      ? Math.round(prices.reduce((sum, p) => sum + p.perUnit * (t.items.find((i) => i.id === p.itemId)?.qty ?? 0), 0) * 100) / 100
      : dto.quotedPrice;
    await this.prisma.$transaction([
      ...prices.map((p) => this.prisma.bidItem.update({ where: { id: p.itemId }, data: { quotedPerUnit: p.perUnit } })),
      this.prisma.tender.update({ where: { id }, data: { quotedPrice: total ?? null } }),
    ]);
  }

  async apply(id: string, user: AuthUser, dto: ApplyDto) {
    const t = await this.load(id, user, 'apply');
    const docs = await this.prisma.tenderDocument.count({ where: { tenderId: id, type: 'BID_SUBMISSION' } })
      + await this.prisma.tenderCompanyDocument.count({ where: { tenderId: id } }); // uploaded, or attached from Company documents
    if (!docs) throw new BadRequestException('Attach the application documents first (technical bid, BOQ, certificates…)');
    const total = this.perItem(t, dto.prices, dto.quotedPrice, 'quoted');
    // Pre-bid is required: if it isn't recorded yet, the flow waits for it before the TEC team
    // Attending needs the minutes of the meeting (MOM) too
    const mom = t.prebidAttending === true ? await this.momCount(id) : 0;
    const prebidDone = t.prebidHeld === false || t.prebidAttending === false || (t.prebidAttending === true && mom > 0);
    await this.prisma.$transaction([
      ...(dto.prices ?? []).map((p) => this.prisma.bidItem.update({ where: { id: p.itemId }, data: { quotedPerUnit: p.perUnit } })),
      this.prisma.tender.update({ where: { id }, data: { quotedPrice: total, appliedAt: new Date(), currentStep: prebidDone ? 6 : 5, status: 'TEAM_ASSIGNMENT' } }),
    ]);
    await this.done(id, 4, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], permissions: [P.tecTech.edit] }, actorId: user.id, tenderId: id,
      type: 'APPLIED', message: `${t.bidNo} has been applied on GeM. Next: ${prebidDone ? 'the TEC team' : 'record the pre-bid'}.`,
    });
  }

  // ──────────────── Step 5 · Sales: pre-bid (required; any time before the bid closes, and after Apply the flow waits for it) ────────────────

  async prebid(id: string, user: AuthUser, dto: PrebidDto) {
    const t = await this.load(id, user, 'prebid');
    const attending = dto.kind === 'attending';
    const ids = attending ? dto.attendeeIds ?? [] : [];
    const others = attending ? clean(dto.otherAttendees) : [];
    if (attending && ids.length + others.length === 0) throw new BadRequestException('Choose Who Will Attend the Pre-Bid');
    const when = dto.prebidDateTime ? new Date(dto.prebidDateTime) : null;
    if (attending && (!when || !dto.prebidVenue?.trim())) throw new BadRequestException('Enter the pre-bid date, time and place');

    await this.prisma.$transaction([
      this.prisma.tender.update({
        where: { id },
        data: {
          prebidHeld: dto.kind !== 'no_prebid',
          prebidAttending: dto.kind === 'no_prebid' ? null : attending,
          prebidSkipReason: dto.kind === 'not_attending' ? dto.reason : null,
          prebidOtherAttendees: others,
          ...(attending && dto.minutes !== undefined ? { prebidMinutes: dto.minutes.trim() || null } : {}),
          ...(when ? { prebidDateTime: when, prebidVenue: dto.prebidVenue } : {}),
        },
      }),
      this.prisma.prebidAttendee.deleteMany({ where: { tenderId: id } }),
      this.prisma.prebidAttendee.createMany({ data: ids.map((userId) => ({ tenderId: id, userId })) }),
      this.prisma.calendarEvent.deleteMany({ where: { tenderId: id, kind: 'PREBID' } }),
      ...(when ? [this.prisma.calendarEvent.create({ data: { tenderId: id, kind: 'PREBID', start: when, location: dto.prebidVenue } })] : []),
    ]);
    // Attending: the step finishes once the minutes of the meeting (MOM) are in (typed or a file)
    const mom = await this.momCount(id);
    if (!attending || mom > 0) {
      await this.done(id, 5, user, dto.kind.toUpperCase());
      if (t.currentStep === 5) await this.prisma.tender.update({ where: { id }, data: { currentStep: 6, status: 'TEAM_ASSIGNMENT' } });
    }
    if (attending && ids.length) {
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: ids }, actorId: user.id, tenderId: id, type: 'PREBID_ATTENDEE',
        message: `You are attending the pre-bid for ${t.bidNo} on ${fmtIst(when)} at ${dto.prebidVenue}`,
      });
      await this.reminders.schedule({
        tenderId: id, userIds: ids, date: when!, event: 'PREBID',
        message: `Pre-bid meeting for ${t.bidNo} at ${dto.prebidVenue}`,
      });
    }
  }

  /** Minutes of the pre-bid meeting: typed text and/or attached files. */
  private async momCount(id: string): Promise<number> {
    const [files, t] = await Promise.all([
      this.prisma.tenderDocument.count({ where: { tenderId: id, type: 'PREBID_MOM' } }),
      this.prisma.tender.findUnique({ where: { id }, select: { prebidMinutes: true } }),
    ]);
    return files + (t?.prebidMinutes?.trim() ? 1 : 0);
  }

  /** The MOM typed in after the meeting (attending only). Finishes step 5 when the flow waits on it. */
  async prebidMinutes(id: string, user: AuthUser, minutes: string) {
    const t = await this.prisma.tender.findUnique({ where: { id }, select: { state: true, prebidAttending: true, currentStep: true } });
    if (!t) throw new NotFoundException();
    if (t.state !== 'OPEN' && t.state !== 'WON' && t.state !== 'WON_MATCHED') throw new BadRequestException('This tender is closed.');
    if (t.prebidAttending !== true) throw new BadRequestException('Record that we are attending the pre-bid first.');
    await this.prisma.tender.update({ where: { id }, data: { prebidMinutes: minutes.trim() || null } });
    if (minutes.trim()) await this.prebidMomAdded(id, user);
  }

  /** The pre-bid minutes were attached: finish step 5 if we attended and the flow waits on it. */
  async prebidMomAdded(id: string, user: AuthUser) {
    const t = await this.prisma.tender.findUnique({ where: { id }, select: { currentStep: true, state: true, prebidAttending: true } });
    if (!t || t.prebidAttending !== true) return;
    const already = await this.prisma.tenderStepLog.count({ where: { tenderId: id, step: 5, action: 'DONE' } });
    if (!already) await this.done(id, 5, user, 'ATTENDING');
    if (t.state === 'OPEN' && t.currentStep === 5) await this.prisma.tender.update({ where: { id }, data: { currentStep: 6, status: 'TEAM_ASSIGNMENT' } });
  }

  // ──────────────── Step 6 · TEC team: Sales half and Tech half ────────────────

  async tecSales(id: string, user: AuthUser, dto: TecSalesDto) {
    const t = await this.load(id, user, 'tecSales');
    // Dates only (IST midnight): first and last day of the TEC
    const tecDateTime = startOfIstDay(new Date(dto.tecDateTime));
    const tecDateTo = startOfIstDay(new Date(dto.tecDateTo ?? dto.tecDateTime));
    if (tecDateTime < startOfIstDay(new Date())) throw new BadRequestException('The TEC Can’t Start Before Today');
    if (tecDateTo < tecDateTime) throw new BadRequestException('The TEC end date can’t be before its start date');
    const others = clean(dto.otherSalesAttendees);
    if (dto.salesAttendeeIds.length + others.length === 0) throw new BadRequestException('Choose who from Sales goes to the TEC');
    await this.prisma.$transaction([
      this.prisma.tender.update({
        where: { id }, data: { tecDateTime, tecDateTo, tecVenue: dto.tecVenue, projectManagerId: dto.projectManagerId, tecOtherSales: others },
      }),
      this.prisma.tecAttendee.deleteMany({ where: { tenderId: id, side: 'SALES' } }),
      this.prisma.tecAttendee.createMany({
        data: dto.salesAttendeeIds.map((userId) => ({ tenderId: id, userId, side: 'SALES' as const })), skipDuplicates: true,
      }),
    ]);
    await this.syncTecEvent(id, tecDateTime, dto.tecVenue, tecDateTo);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [dto.projectManagerId, ...dto.salesAttendeeIds], permissions: [P.tecTech.edit] },
      actorId: user.id, tenderId: id, type: 'TEC_SET',
      message: `TEC for ${t.bidNo}: ${fmtIstRange(tecDateTime, tecDateTo)} at ${dto.tecVenue}.`,
    });
    await this.remindTec(t, tecDateTime, dto.tecVenue, dto.salesAttendeeIds);
    await this.completeTecTeamIfReady(id, user);
  }

  async tecTech(id: string, user: AuthUser, dto: TecTechDto) {
    const t = await this.load(id, user, 'tecTech');
    const others = clean(dto.otherTechAttendees);
    if (dto.techAttendeeIds.length + others.length === 0) throw new BadRequestException('Choose who from Tech goes to the TEC');
    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: { tecOtherTech: others } }),
      this.prisma.tecAttendee.deleteMany({ where: { tenderId: id, side: 'TECH' } }),
      this.prisma.tecAttendee.createMany({
        data: dto.techAttendeeIds.map((userId) => ({ tenderId: id, userId, side: 'TECH' as const })), skipDuplicates: true,
      }),
    ]);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...dto.techAttendeeIds] }, actorId: user.id, tenderId: id,
      type: 'TEC_TECH_ATTENDEES',
      message: `Tech TEC attendees for ${t.bidNo}${t.tecDateTime ? ` (${fmtIstRange(t.tecDateTime, t.tecDateTo)} at ${t.tecVenue})` : ''} updated.`,
    });
    if (t.tecDateTime) await this.remindTec(t, t.tecDateTime, t.tecVenue ?? '', dto.techAttendeeIds);
    await this.calendar.syncTender(id); // adds the new attendees to the invite
    await this.completeTecTeamIfReady(id, user);
  }

  // ──────────────── Step 7 · Sales: competitors taking part ────────────────

  async competitors(id: string, user: AuthUser, dto: CompetitorsDto) {
    const t = await this.load(id, user, 'competitors');
    const us = await this.ourRow();
    const ids = new Set<string>();
    for (const c of dto.competitors) {
      if (c.competitorId) {
        if (!(await this.prisma.competitor.findUnique({ where: { id: c.competitorId } }))) throw new BadRequestException('Unknown Competitor');
        ids.add(c.competitorId);
        continue;
      }
      const key = nameKey(c.name!);
      const existing = await this.prisma.competitor.findFirst({ where: { OR: [{ nameKey: key }, { aliases: { has: c.name!.trim() } }] } });
      if (existing) { ids.add(existing.id); continue; }
      if (!user.permissions.includes(P.competitors.edit)) {
        throw new ForbiddenException(`"${c.name}" isn't in the Competitors list. Ask someone with Competitors Edit to add it.`);
      }
      const created = await this.prisma.competitor.create({ data: { name: c.name!.trim(), nameKey: key } });
      ids.add(created.id);
    }
    ids.delete(us.id);
    if (!ids.size) throw new BadRequestException('Enter at least one competitor taking part');

    // Keep existing rows (and anything already recorded on them); add new; remove the ones taken off
    await this.prisma.$transaction([
      this.prisma.tenderCompetitor.deleteMany({ where: { tenderId: id, competitorId: { notIn: [...ids, us.id] } } }),
      ...[...ids, us.id].map((competitorId) => this.prisma.tenderCompetitor.upsert({
        where: { tenderId_competitorId: { tenderId: id, competitorId } },
        update: {},
        create: { tenderId: id, competitorId, attendedTec: true },
      })),
      ...(t.currentStep === 7 ? [this.prisma.tender.update({ where: { id }, data: { currentStep: 8, status: 'TEC_OUTCOME' } })] : []),
    ]);
    if (t.currentStep === 7) await this.done(id, 7, user);
  }

  // ──────────────── Step 8 · Sales: who qualified (on or after the TEC day) ────────────────

  async qualification(id: string, user: AuthUser, dto: QualificationDto) {
    const t = await this.load(id, user, 'qualification');
    const us = await this.ourRow();
    const rows = await this.prisma.tenderCompetitor.findMany({ where: { tenderId: id } });
    const given = new Map(dto.bidders.map((b) => [b.competitorId, b.qualified]));
    const missing = rows.filter((r) => r.competitorId !== us.id && !given.has(r.competitorId));
    if (missing.length) throw new BadRequestException('Mark every competitor as qualified or not');
    const pending = !dto.weQualified && !!dto.representationDeadline;
    // Step 8 already done and the result is being corrected (allowed until the reverse auction is saved)
    const correcting = t.currentStep === 9;

    await this.prisma.$transaction([
      ...rows.map((r) => this.prisma.tenderCompetitor.update({
        where: { id: r.id }, data: { qualified: r.competitorId === us.id ? dto.weQualified : given.get(r.competitorId)! },
      })),
      this.prisma.tender.update({
        where: { id },
        data: dto.weQualified
          ? { qualified: true, disqualifyReason: null, currentStep: 9, status: 'RESULT_AWAITED' }
          : pending
            // A representation can still be filed: the bid stays open until its outcome
            ? { qualified: false, disqualifyReason: dto.disqualifyReason }
            : {
                qualified: false, disqualifyReason: dto.disqualifyReason, state: 'DISQUALIFIED', status: 'DISQUALIFIED',
                lossCategory: 'DISQUALIFIED', lostReason: `Disqualified at TEC: ${dto.disqualifyReason}`,
              },
      }),
      this.prisma.representation.deleteMany({ where: { tenderId: id } }),
      ...(dto.weQualified ? [] : [this.prisma.representation.create({
        data: {
          tenderId: id, disqualifiedOn: new Date(), reason: dto.disqualifyReason!, deadline: pending ? new Date(dto.representationDeadline!) : null,
          outcome: pending ? 'PENDING' : 'NOT_FILED', decidedAt: pending ? null : new Date(),
        },
      })]),
    ]);
    if (correcting) {
      await this.log(id, user, 'TEC_RESULT_UPDATED', { weQualified: dto.weQualified, ...(dto.weQualified ? {} : { reason: dto.disqualifyReason }) });
      if (dto.weQualified) return; // still qualified: nothing new to tell anyone
    } else if (!pending) await this.done(id, 8, user, dto.weQualified ? 'QUALIFIED' : 'DISQUALIFIED');
    if (pending) {
      const deadline = new Date(dto.representationDeadline!);
      await this.reminders.schedule({ tenderId: id, userIds: [ownerOf(t)], date: deadline, event: 'REPRESENTATION', message: `File the representation for ${t.bidNo} by ${fmtIst(deadline)}` });
    }
    const team = await this.teamIds(id);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...team] }, actorId: user.id, tenderId: id, email: !dto.weQualified,
      type: dto.weQualified ? 'TEC_QUALIFIED' : 'RESULT_DISQUALIFIED',
      message: dto.weQualified
        ? `${t.bidNo}: we qualified at the TEC. Next: final bidding.`
        : pending
          ? `${t.bidNo}: disqualified at the TEC (${dto.disqualifyReason}). File the representation by ${fmtIst(new Date(dto.representationDeadline!))}.`
          : `${t.bidNo}: disqualified at the TEC (${dto.disqualifyReason}). Closed.`,
    });
  }

  // ──────────────── Steps 9–10 · Sales: final prices → result (automatic) ────────────────

  async final(id: string, user: AuthUser, dto: FinalDto) {
    const t = await this.load(id, user, 'final');
    const us = await this.ourRow();
    const rows = await this.prisma.tenderCompetitor.findMany({ where: { tenderId: id }, include: { competitor: true } });
    const price = new Map(dto.bidders.map((b) => [b.competitorId, b.finalPrice ?? null]));
    if (price.get(us.id) == null) throw new BadRequestException('Enter Our Own Final Price');
    const ranked = rank(rows.map((r) => ({ id: r.id, isUs: r.competitorId === us.id, name: r.competitor.name, finalPrice: price.get(r.competitorId) ?? null })));
    const result = resultOf(ranked);
    const l1 = ranked.find((r) => r.rank === 1 && !r.isUs);

    await this.prisma.$transaction([
      ...ranked.map((r) => this.prisma.tenderCompetitor.update({ where: { id: r.id }, data: { finalPrice: r.finalPrice, rank: r.rank } })),
      this.prisma.tender.update({
        where: { id },
        data: result === 'WON'
          ? { state: 'WON', currentStep: 11, status: 'WON' }
          : { state: 'LOST', currentStep: 10, status: 'LOST', lossCategory: 'PRICE', lostReason: l1 ? `L1 was ${l1.name} at ₹${l1.finalPrice!.toLocaleString('en-IN')}` : 'Another Bidder Was L1' },
      }),
    ]);
    await this.done(id, 9, user);
    await this.done(id, 10, user, result); // automatic, recorded at the same moment
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] }, actorId: user.id, tenderId: id, email: true,
      type: `RESULT_${result}`,
      message: result === 'WON' ? `${t.bidNo}: Won (insideFPV is L1). Next: the supply order.` : `${t.bidNo}: Lost. If the buyer offers a matching quantity (MSE / Make in India), record it on the bid.`,
    });
    return { result, ranked: ranked.map(({ name, rank: r, finalPrice, isUs }) => ({ name, rank: r, finalPrice, isUs })) };
  }

  // ──────────────── Step 1 · bid items (one row per item: item, unit, qty) ────────────────

  /** Sales sets the items while checking the bid (step 1); Admin can correct them until cost price is entered. */
  async items(id: string, user: AuthUser, dto: BidItemsDto) {
    const t = await this.prisma.tender.findUnique({ where: { id }, include: { items: true } });
    if (!t) throw new NotFoundException();
    const admin = user.role === 'Admin';
    if (!(t.state === 'OPEN' && (t.currentStep === 1 || (admin && t.currentStep <= 3)))) {
      throw new ConflictException('Items can be changed while the bid is being checked. Admin can correct them until the cost price is entered.');
    }
    const keep = new Set(dto.items.map((i) => i.id).filter(Boolean));
    const total = dto.items.reduce((n, i) => n + i.qty, 0);
    await this.prisma.$transaction([
      this.prisma.bidItem.deleteMany({ where: { tenderId: id, id: { notIn: [...keep] as string[] } } }),
      ...dto.items.map((i, position) => (i.id && t.items.some((x) => x.id === i.id)
        ? this.prisma.bidItem.update({ where: { id: i.id }, data: { position, item: i.item.trim(), unit: i.unit?.trim() || 'Nos', qty: i.qty } })
        : this.prisma.bidItem.create({ data: { tenderId: id, position, item: i.item.trim(), unit: i.unit?.trim() || 'Nos', qty: i.qty } }))),
      // The bid's item and quantity follow the items (first item's name, total quantity)
      this.prisma.tender.update({ where: { id }, data: { itemCategory: dto.items[0]!.item.trim(), quantity: total } }),
    ]);
    await this.log(id, user, 'ITEMS_UPDATED', { items: dto.items.map((i) => `${i.item} × ${i.qty}`) });
  }

  /** Total of per-unit prices × quantities; every item must have a price. Without items, the total as given. */
  private perItem(t: Loaded, prices: ItemPriceDto[] | undefined, total: number | undefined, what: 'cost' | 'quoted'): number {
    if (!t.items.length) {
      if (!total) throw new BadRequestException(`Enter the ${what === 'cost' ? 'cost' : 'quoted'} price`);
      return total;
    }
    const byId = new Map((prices ?? []).map((p) => [p.itemId, p.perUnit]));
    const missing = t.items.filter((i) => !(byId.get(i.id)! > 0));
    if (missing.length) throw new BadRequestException(`Enter the ${what} per unit for every item`);
    if ((prices ?? []).some((p) => !t.items.some((i) => i.id === p.itemId))) throw new BadRequestException('Unknown Item');
    return Math.round(t.items.reduce((sum, i) => sum + byId.get(i.id)! * i.qty, 0) * 100) / 100;
  }

  // ──────────────── Corrigenda: a change to the bid on GeM ────────────────

  async corrigendum(id: string, user: AuthUser, dto: CorrigendumDto) {
    const t = await this.load(id, user, 'corrigendum');
    const newEnd = dto.newBidEnd ? new Date(dto.newBidEnd) : null;
    const backToTech = !!dto.specChanged && t.currentStep > 2 && t.currentStep <= 4;
    await this.prisma.$transaction([
      this.prisma.corrigendum.create({
        data: {
          tenderId: id, issuedOn: new Date(dto.issuedOn), summary: dto.summary.trim(), newBidEnd: newEnd,
          newBidOpening: dto.newBidOpening ? new Date(dto.newBidOpening) : null, specChanged: !!dto.specChanged, createdById: user.id,
        },
      }),
      this.prisma.tender.update({
        where: { id },
        data: {
          ...(newEnd ? { bidEndDate: newEnd } : {}),
          ...(dto.newBidOpening ? { bidOpeningAt: new Date(dto.newBidOpening) } : {}),
          // The spec changed before we applied: Tech checks it again
          ...(backToTech ? { currentStep: 2, status: 'PENDING_TECH_REVIEW', onHold: false } : {}),
        },
      }),
    ]);
    // Every deadline follows the new bid end: old bid-close reminders go, new ones are set
    if (newEnd) {
      await this.reminders.cancel(id, `Bid ${t.bidNo} closes`);
      await this.reminders.schedule({
        tenderId: id, userIds: [ownerOf(t)], date: newEnd,
        event: 'BID_CLOSE',
        message: `Bid ${t.bidNo} closes on ${fmtIst(newEnd)}`,
      });
    }
    await this.calendar.syncTender(id); // invites carry the bid details
    await this.log(id, user, 'CORRIGENDUM', { summary: dto.summary, newBidEnd: dto.newBidEnd, specChanged: dto.specChanged });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)], permissions: dto.specChanged ? [P.techReview.edit] : [] }, actorId: user.id, tenderId: id,
      type: 'CORRIGENDUM',
      message: `Corrigendum on ${t.bidNo}: ${dto.summary}${newEnd ? `. Bid now closes ${fmtIst(newEnd)}` : ''}${backToTech ? '. The spec changed: back to Tech for feasibility.' : ''}`,
    });
  }

  // ──────────────── Step 8 · buyer queries (Tech answers technical points) ────────────────

  async addQuery(id: string, user: AuthUser, dto: QueryDto) {
    const t = await this.load(id, user, 'query');
    const receivedAt = new Date(dto.receivedAt);
    const replyDue = dto.replyDue ? new Date(dto.replyDue) : addDays(receivedAt, 2);
    const q = await this.prisma.clarificationQuery.create({
      data: { tenderId: id, receivedAt, question: dto.question.trim(), replyDue, ownerId: dto.ownerId ?? ownerOf(t) },
    });
    await this.reminders.schedule({ tenderId: id, userIds: [q.ownerId!], date: replyDue, event: 'CLARIFICATION_DUE', message: `Reply to the buyer's query on ${t.bidNo} by ${fmtIst(replyDue)}` });
    await this.log(id, user, 'QUERY_RECEIVED', { question: dto.question });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [q.ownerId!] }, actorId: user.id, tenderId: id,
      type: 'QUERY', message: `Buyer query on ${t.bidNo}, reply by ${fmtIst(replyDue)}: ${dto.question.slice(0, 120)}`,
    });
    return { id: q.id };
  }

  async replyQuery(id: string, queryId: string, user: AuthUser, dto: QueryReplyDto) {
    await this.load(id, user, 'query');
    const q = await this.prisma.clarificationQuery.findFirst({ where: { id: queryId, tenderId: id } });
    if (!q) throw new NotFoundException();
    await this.prisma.clarificationQuery.update({ where: { id: queryId }, data: { reply: dto.reply.trim(), repliedAt: dto.repliedAt ? new Date(dto.repliedAt) : new Date() } });
    await this.log(id, user, 'QUERY_REPLIED', { question: q.question });
  }

  /** Disqualified with a representation: record it being filed, and its outcome. */
  async representation(id: string, user: AuthUser, dto: RepresentationDto) {
    const t = await this.load(id, user, 'representation');
    const rep = await this.prisma.representation.findUniqueOrThrow({ where: { tenderId: id } });
    const letter = await this.prisma.tenderDocument.findFirst({ where: { tenderId: id, type: 'REPRESENTATION_LETTER' }, orderBy: { uploadedAt: 'desc' } });
    const filed = dto.filedOn ? { filedOn: new Date(dto.filedOn), filedById: user.id, letterDocId: letter?.id ?? rep.letterDocId } : {};
    if (dto.outcome === 'PENDING') {
      await this.prisma.representation.update({ where: { tenderId: id }, data: filed });
      await this.log(id, user, 'REPRESENTATION_FILED', { filedOn: dto.filedOn });
      return;
    }
    const accepted = dto.outcome === 'ACCEPTED';
    await this.prisma.$transaction([
      this.prisma.representation.update({ where: { tenderId: id }, data: { ...filed, outcome: dto.outcome, decidedAt: new Date() } }),
      this.prisma.tender.update({
        where: { id },
        data: accepted
          ? { qualified: true, disqualifyReason: null, currentStep: 9, status: 'RESULT_AWAITED' }
          : { state: 'DISQUALIFIED', status: 'DISQUALIFIED', lossCategory: 'DISQUALIFIED', lostReason: `Disqualified at TEC: ${t.disqualifyReason ?? rep.reason}` },
      }),
      ...(accepted ? [this.prisma.tenderCompetitor.updateMany({ where: { tenderId: id, competitor: { isOurCompany: true } }, data: { qualified: true } })] : []),
    ]);
    await this.done(id, 8, user, accepted ? 'QUALIFIED_ON_REPRESENTATION' : 'DISQUALIFIED');
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] }, actorId: user.id, tenderId: id, email: true,
      type: accepted ? 'REPRESENTATION_ACCEPTED' : 'RESULT_DISQUALIFIED',
      message: accepted ? `${t.bidNo}: representation accepted, we are qualified. Next: final bidding.` : `${t.bidNo}: representation ${dto.outcome === 'NOT_FILED' ? 'not filed' : 'rejected'}. Disqualified.`,
    });
  }

  // ──────────────── Step 9 · reverse auction ────────────────

  async ra(id: string, user: AuthUser, dto: RaDto) {
    const t = await this.load(id, user, 'ra');
    const before = await this.prisma.reverseAuction.findUnique({ where: { tenderId: id } });
    const data = { at: dto.at ? new Date(dto.at) : null, madeRa: dto.madeRa ?? null, startPrice: dto.startPrice ?? null, finalPrice: dto.finalPrice ?? null, closingRank: dto.closingRank ?? null };
    await this.prisma.reverseAuction.upsert({ where: { tenderId: id }, update: data, create: { tenderId: id, ...data } });
    if (data.at && data.at.getTime() !== before?.at?.getTime()) {
      await this.reminders.cancel(id, `Reverse auction for ${t.bidNo}`);
      await this.reminders.schedule({ tenderId: id, userIds: [ownerOf(t), ...(await this.teamIds(id))], date: data.at, event: 'RA', message: `Reverse auction for ${t.bidNo} at ${fmtIst(data.at)}` });
    }
    await this.log(id, user, 'RA_SAVED', { madeRa: dto.madeRa, closingRank: dto.closingRank });
  }

  // ──────────────── Step 10 · matching offer (L2/L3 with purchase preference) ────────────────

  /** The buyer offers part of the quantity if we match L1: the bid reopens at step 10 until we answer. */
  async matchingOffer(id: string, user: AuthUser, dto: MatchingOfferDto) {
    const t = await this.loadPlain(id, user);
    const us = await this.prisma.tenderCompetitor.findFirst({ where: { tenderId: id, competitor: { isOurCompany: true } } });
    if (t.state !== 'LOST' || t.lossCategory !== 'PRICE' || !us?.rank || us.rank < 2 || us.rank > 3) {
      throw new ConflictException('A matching offer applies when insideFPV was L2 or L3 on price.');
    }
    if (await this.prisma.matchingOffer.findUnique({ where: { tenderId: id } })) throw new ConflictException('A matching offer is already recorded for this bid');
    const respondBy = new Date(dto.respondBy);
    await this.prisma.$transaction([
      this.prisma.matchingOffer.create({
        data: { tenderId: id, receivedOn: new Date(dto.receivedOn), preference: dto.preference, priceToMatch: dto.priceToMatch, respondBy },
      }),
      this.prisma.tender.update({ where: { id }, data: { state: 'OPEN', currentStep: 10, status: 'RESULT_AWAITED', lossCategory: null } }),
    ]);
    await this.reminders.schedule({ tenderId: id, userIds: [ownerOf(t)], date: respondBy, event: 'MATCHING_OFFER', message: `Respond to the matching offer on ${t.bidNo} by ${fmtIst(respondBy)}` });
    await this.log(id, user, 'MATCHING_OFFER', { preference: dto.preference, priceToMatch: dto.priceToMatch });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id, email: true,
      type: 'MATCHING_OFFER', message: `${t.bidNo}: matching offer received (${dto.preference === 'MSE' ? 'MSE' : 'Make in India Class-1'}). Respond by ${fmtIst(respondBy)}.`,
    });
  }

  async matchingDecision(id: string, user: AuthUser, dto: MatchingDecisionDto) {
    const t = await this.loadPlain(id, user);
    const offer = await this.prisma.matchingOffer.findUnique({ where: { tenderId: id } });
    if (!offer || offer.decision || t.state !== 'OPEN' || t.currentStep !== 10) throw new ConflictException('There is no matching offer waiting for an answer');
    const accept = dto.decision === 'ACCEPT';
    if (accept && t.quantity && dto.quantityAwarded! > t.quantity) throw new BadRequestException(`The awarded quantity can't be more than the bid quantity (${t.quantity})`);
    await this.prisma.$transaction([
      this.prisma.matchingOffer.update({ where: { tenderId: id }, data: { decision: dto.decision, quantityAwarded: accept ? dto.quantityAwarded : null, decidedAt: new Date(), decidedById: user.id } }),
      this.prisma.tender.update({
        where: { id },
        data: accept
          ? { state: 'WON_MATCHED', currentStep: 11, status: 'WON', lostReason: null }
          : { state: 'LOST', status: 'LOST', lossCategory: 'DECLINED_MATCHING', lostReason: 'Declined Matching Offer' },
      }),
    ]);
    await this.done(id, 10, user, accept ? 'WON_MATCHED' : 'DECLINED_MATCHING');
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] }, actorId: user.id, tenderId: id, email: true,
      type: accept ? 'RESULT_WON_MATCHED' : 'RESULT_LOST',
      message: accept ? `${t.bidNo}: Won (matched L1) for ${dto.quantityAwarded}. Next: the supply order.` : `${t.bidNo}: matching offer declined. Lost.`,
    });
  }

  // ──────────────── Close early ────────────────

  /** Sales/Admin: not bidding (before applying on GeM), with a reason. */
  async noBid(id: string, user: AuthUser, dto: ReasonDto) {
    const t = await this.load(id, user, 'noBid');
    await this.prisma.tender.update({ where: { id }, data: { state: 'NO_BID', noBidReason: dto.reason, noBidCategory: dto.category ?? 'OTHER', onHold: false, status: 'NOT_BIDDING' } });
    await this.done(id, t.currentStep, user, 'NO_BID');
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'NO_BID', message: `${t.bidNo} marked as no-bid: ${dto.reason}`,
    });
  }

  /** Cancelled by buyer: a final status (not a loss), at any step. Closes open tasks, reminders and future events. */
  async cancel(id: string, user: AuthUser, dto: CancelDto) {
    const t = await this.load(id, user, 'cancel');
    await this.prisma.tender.update({
      where: { id }, data: { state: 'CANCELLED', cancelledOn: dto.cancelledOn ? new Date(dto.cancelledOn) : new Date(), cancelReason: dto.reason, lostReason: `Cancelled: ${dto.reason}` },
    });
    await this.prisma.reminder.updateMany({ where: { tenderId: id, isDone: false }, data: { isDone: true } });
    await this.prisma.calendarEvent.updateMany({ where: { OR: [{ tenderId: id }, { supplyOrder: { tenderId: id } }] }, data: { status: 'CANCELLED' } });
    await this.calendar.syncTender(id); // removes the Google events
    await this.done(id, t.currentStep, user, 'CANCELLED');
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] }, actorId: user.id, tenderId: id,
      type: 'CANCELLED', message: `${t.bidNo} was cancelled by the buyer: ${dto.reason}`,
    });
  }

  /**
   * Reopen a no-bid or cancelled tender: back to the step it was closed at (a won order that was
   * cancelled goes back to Won). Reasons are cleared; the close and the reopen stay in the log.
   */
  async reopen(id: string, user: AuthUser, dto: { reason?: string }) {
    const t = await this.load(id, user, 'reopen');
    const won = t.currentStep >= 11;
    const byStep: Record<number, 'DRAFT' | 'PENDING_TECH_REVIEW' | 'COSTING' | 'QUOTATION' | 'TEAM_ASSIGNMENT' | 'TEC' | 'TEC_OUTCOME'> = {
      1: 'DRAFT', 2: 'PENDING_TECH_REVIEW', 3: 'COSTING', 4: 'QUOTATION', 5: 'TEAM_ASSIGNMENT', 6: 'TEAM_ASSIGNMENT', 7: 'TEC', 8: 'TEC_OUTCOME',
    };
    const status = won ? 'ORDER_RECEIVED' : byStep[Number(t.currentStep)] ?? 'RESULT_AWAITED';
    const matched = won ? await this.prisma.matchingOffer.count({ where: { tenderId: id, decision: 'ACCEPT' } }).catch(() => 0) : 0;
    await this.prisma.tender.update({
      where: { id },
      data: {
        state: won ? (matched ? 'WON_MATCHED' : 'WON') : 'OPEN', status,
        noBidReason: null, noBidCategory: null, cancelledOn: null, cancelReason: null,
        ...(t.lostReason?.startsWith('Cancelled: ') ? { lostReason: null } : {}),
      },
    });
    await this.prisma.activityLog.create({
      data: { tenderId: id, userId: user.id, action: 'REOPENED', details: { from: t.state, step: t.currentStep, reason: dto.reason ?? null } as Prisma.InputJsonValue },
    });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] }, actorId: user.id, tenderId: id,
      type: 'REOPENED', message: `${t.bidNo} was reopened${dto.reason ? `: ${dto.reason}` : ''}`,
    });
  }

  // ───────────────────────── helpers ─────────────────────────

  /** Loads a tender for an action: visible to the user, and the step rules allow it now. */
  private async load(id: string, user: AuthUser, action: Action): Promise<Loaded> {
    const t = await this.prisma.tender.findUnique({
      where: { id },
      include: {
        tecAttendees: { select: { userId: true, side: true } },
        prebidAttendees: { select: { userId: true } },
        coWorkers: { select: { userId: true } },
        competitors: { select: { competitorId: true, competitor: { select: { isOurCompany: true } } } },
        representation: { select: { outcome: true } },
        items: { select: { id: true, qty: true } },
        documents: { where: { type: { in: ['TEC_DOCUMENT', 'PREBID_MOM'] } }, select: { type: true } },
      },
    });
    if (!t) throw new NotFoundException();
    const actors = await this.prisma.activityLog.findMany({ where: { tenderId: id }, select: { userId: true }, distinct: ['userId'] });
    const visible = canSeeTender({
      currentStep: t.currentStep, state: t.state, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
      tecAttendeeIds: t.tecAttendees.map((a) => a.userId), prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId),
      actorIds: actors.map((a) => a.userId), coWorkerIds: t.coWorkers.map((c) => c.userId), techAssigneeId: t.techAssigneeId,
    }, user);
    if (!visible) throw new NotFoundException();
    const blocked = blockedReason(action, factsOf(t), new Date(), FMT);
    if (blocked) throw new ConflictException(blocked);
    return t;
  }

  /** Visible to the user (no step check): for actions that work on closed bids, like a matching offer. */
  private async loadPlain(id: string, user: AuthUser) {
    const t = await this.prisma.tender.findUnique({
      where: { id }, include: { tecAttendees: { select: { userId: true } }, prebidAttendees: { select: { userId: true } }, coWorkers: { select: { userId: true } } },
    });
    if (!t) throw new NotFoundException();
    const actors = await this.prisma.activityLog.findMany({ where: { tenderId: id }, select: { userId: true }, distinct: ['userId'] });
    const visible = canSeeTender({
      currentStep: t.currentStep, state: t.state, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
      tecAttendeeIds: t.tecAttendees.map((a) => a.userId), prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId), actorIds: actors.map((a) => a.userId),
      coWorkerIds: t.coWorkers.map((c) => c.userId), techAssigneeId: t.techAssigneeId,
    }, user);
    if (!visible) throw new NotFoundException();
    return t;
  }

  private log(tenderId: string, user: AuthUser, action: string, details: Record<string, unknown>) {
    return this.prisma.activityLog.create({ data: { tenderId, userId: user.id, action, details: details as Prisma.InputJsonValue } });
  }

  /** Step 6 is done once both halves and the date and place are in: move on to step 7. */
  private async completeTecTeamIfReady(id: string, user: AuthUser) {
    const t = await this.prisma.tender.findUniqueOrThrow({
      where: { id },
      include: {
        tecAttendees: { select: { userId: true, side: true } }, prebidAttendees: { select: { userId: true } },
        competitors: { select: { competitorId: true, competitor: { select: { isOurCompany: true } } } },
      },
    });
    if (t.currentStep !== 6 || !tecTeamComplete(factsOf(t))) return;
    // Competitors already entered earlier: step 7 is done too, go straight to who qualified
    const early = factsOf(t).competitors > 0;
    await this.prisma.tender.update({ where: { id }, data: early ? { currentStep: 8, status: 'TEC_OUTCOME' } : { currentStep: 7, status: 'TEC' } });
    await this.done(id, 6, user);
    if (early) {
      await this.done(id, 7, user);
      return;
    }
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'TEC_TEAM_READY', message: `TEC team for ${t.bidNo} is complete. Next: enter the competitors taking part.`,
    });
  }

  /** The TEC on the calendar (Google Calendar sync comes in Phase 5). */
  private async syncTecEvent(id: string, start: Date, location: string, lastDay?: Date) {
    // Ends at the end of the TEC's last day (IST)
    const end = lastDay ? new Date(lastDay.getTime() + 24 * 3600 * 1000) : null;
    const existing = await this.prisma.calendarEvent.findFirst({ where: { tenderId: id, kind: 'TEC', status: 'SCHEDULED' } });
    const ev = existing
      ? await this.prisma.calendarEvent.update({ where: { id: existing.id }, data: { start, end, location } })
      : await this.prisma.calendarEvent.create({ data: { tenderId: id, kind: 'TEC', start, end, location } });
    await this.calendar.sync(ev.id); // Google Calendar invite to the group and attendees, when switched on
  }

  private async remindTec(t: Tender, when: Date, venue: string, userIds: string[]) {
    if (!userIds.length) return;
    await this.reminders.schedule({
      tenderId: t.id, userIds, date: when, event: 'TEC',
      message: `TEC for ${t.bidNo} at ${venue}, ${fmtIstDate(when)}`,
    });
  }

  /** Links the tender to a customer record by the beneficiary name (creates it the first time). */
  private async linkCustomer(t: Tender): Promise<string | null> {
    if (t.customerId) return t.customerId;
    if (!t.customerName?.trim()) return null;
    const key = nameKey(t.customerName);
    const c = await this.prisma.customer.upsert({
      where: { nameKey: key },
      update: {},
      create: { unitName: t.customerName.trim(), nameKey: key, address: t.customerAddress, organisation: t.organisation },
    });
    return c.id;
  }

  /** The InsideFPV row in the competitor list. */
  private async ourRow() {
    const found = await this.prisma.competitor.findFirst({ where: { isOurCompany: true } });
    if (found) return found;
    const name = await this.prisma.getSetting('OUR_COMPANY_NAME', 'Inside FPV');
    return this.prisma.competitor.create({ data: { name, nameKey: nameKey(name), isOurCompany: true, type: 'OEM', class1: true } });
  }

  private async teamIds(tenderId: string): Promise<string[]> {
    const t = await this.prisma.tender.findUnique({
      where: { id: tenderId }, select: { projectManagerId: true, tecAttendees: { select: { userId: true } } },
    });
    return [t?.projectManagerId, ...(t?.tecAttendees.map((a) => a.userId) ?? [])].filter(Boolean) as string[];
  }

  /** "Who did each step and when" (shown on the tender page), plus the activity log. */
  private async done(tenderId: string, step: number, user: AuthUser, outcome?: string) {
    await this.prisma.tenderStepLog.create({
      data: { tenderId, step, action: 'DONE', byUserId: user.id, newValue: outcome ?? Prisma.JsonNull },
    });
    await this.prisma.activityLog.create({
      data: { tenderId, userId: user.id, action: 'STEP_DONE', details: { step, title: STEPS[step - 1]?.title, outcome } as Prisma.InputJsonValue },
    });
  }
}

/** The facts the step rules need, from a loaded tender. */
export function factsOf(t: Tender & {
  tecAttendees: { side: string }[];
  competitors: { competitor: { isOurCompany: boolean } }[];
  representation?: { outcome: string } | null;
  supplyOrder?: { epbg?: { id: string } | null } | null;
  documents?: { type: string }[];
}): FlowFacts {
  return {
    state: t.state, currentStep: t.currentStep, onHold: t.onHold, bidEndDate: t.bidEndDate,
    tecDateTime: t.tecDateTime, tecVenue: t.tecVenue,
    prebid: t.prebidHeld === false ? 'no_prebid' : t.prebidAttending === true ? 'attending' : t.prebidAttending === false ? 'not_attending' : 'none',
    projectManagerId: t.projectManagerId,
    salesAttendees: t.tecAttendees.filter((a) => a.side === 'SALES').length + t.tecOtherSales.length,
    techAttendees: t.tecAttendees.filter((a) => a.side === 'TECH').length + t.tecOtherTech.length,
    competitors: t.competitors.filter((c) => !c.competitor.isOurCompany).length,
    qualified: t.qualified,
    representationPending: t.representation?.outcome === 'PENDING',
    epbgDone: !!t.supplyOrder?.epbg,
    tecDocs: t.documents ? t.documents.filter((d) => d.type === 'TEC_DOCUMENT').length : undefined,
    prebidMom: t.documents ? t.documents.filter((d) => d.type === 'PREBID_MOM').length + (t.prebidMinutes?.trim() ? 1 : 0) : undefined,
  };
}

/** The tender's owner (older tenders without one fall back to whoever uploaded them). */
export function ownerOf(t: { ownerId: string | null; createdById: string }): string {
  return t.ownerId ?? t.createdById;
}
