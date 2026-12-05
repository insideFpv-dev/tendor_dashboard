import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Tender, TenderStatus } from '@prisma/client';
import { AuthUser } from '../auth/guards';
import { PERMISSIONS } from '../auth/permissions';
import { addDays, addMonths } from '../common/dates';
import { ExtractionService } from '../documents/extraction.service';
import { StorageService } from '../documents/documents.module';
import { NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersService } from '../reminders/reminders.module';
import {
  BidPrepDto, CostingDto, OrderDto, QuotationDto, ResultDto,
  TeamDto, TechDecisionDto, UpdateBidFieldsDto,
} from './dto';
import { rankBidders, resultOutcome, STAGE_RULES, TECH_VISIBLE_STATUSES } from './workflow';

@Injectable()
export class TendersService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private extraction: ExtractionService,
    private notifications: NotificationsService,
    private reminders: RemindersService,
  ) {}

  // ───────────────────────── Reading ─────────────────────────

  list(user: AuthUser, status?: TenderStatus) {
    const where: Prisma.TenderWhereInput = status ? { status } : {};
    if (!user.permissions.includes(PERMISSIONS.TENDER_VIEW_ALL)) {
      where.OR = [
        { status: { in: TECH_VISIBLE_STATUSES } },
        { projectManagerId: user.id },
        { teamMembers: { some: { userId: user.id } } },
      ];
    }
    return this.prisma.tender.findMany({
      where,
      orderBy: { bidEndDate: 'asc' },
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true,
        quantity: true, bidEndDate: true, status: true, updatedAt: true,
      },
    });
  }

  /** Counts per status for the dashboard tabs. */
  async counts() {
    const rows = await this.prisma.tender.groupBy({ by: ['status'], _count: true });
    return Object.fromEntries(rows.map((r) => [r.status, r._count]));
  }

  async get(id: string, user: AuthUser) {
    const tender = await this.prisma.tender.findUnique({
      where: { id },
      include: {
        documents: true,
        techDecisions: { orderBy: { createdAt: 'desc' }, include: { decidedBy: { select: { name: true } } } },
        prebidAttendees: { include: { user: { select: { id: true, name: true } } } },
        bomItems: true,
        teamMembers: { include: { user: { select: { id: true, name: true } } } },
        projectManager: { select: { id: true, name: true } },
        bidResults: { orderBy: { rank: 'asc' } },
        order: true,
        activityLogs: { orderBy: { createdAt: 'desc' }, take: 30 },
      },
    });
    if (!tender) throw new NotFoundException();

    // Hide cost and BOM from users without cost.view
    if (!user.permissions.includes(PERMISSIONS.COST_VIEW)) {
      return { ...tender, costPrice: null, bomItems: [] };
    }
    return tender;
  }

  // ──────────────── Stage 1 · Sales: upload + extract ────────────────

  async createFromUpload(user: AuthUser, bidDoc: Express.Multer.File, techSpec: Express.Multer.File) {
    if (!bidDoc || !techSpec) throw new BadRequestException('Both the bid document and tech specification are required');

    const { fields, missing, rawText } = await this.extraction.extract(bidDoc.buffer);
    const [bidKey, specKey] = await Promise.all([
      this.storage.upload(bidDoc, 'bids'),
      this.storage.upload(techSpec, 'tech-specs'),
    ]);

    const tender = await this.prisma.tender.create({
      data: {
        ...fields,
        bidNo: fields.bidNo ?? `DRAFT-${Date.now()}`, // Sales must correct this before sending
        rawExtractedText: rawText,
        createdById: user.id,
        documents: {
          create: [
            { type: 'BID_DOCUMENT', fileName: bidDoc.originalname, fileUrl: bidKey, uploadedById: user.id },
            { type: 'TECH_SPEC', fileName: techSpec.originalname, fileUrl: specKey, uploadedById: user.id },
          ],
        },
      },
    });
    await this.log(tender.id, user.id, 'CREATED', { missing });
    return { tender, missing }; // UI shows the review form with missing fields highlighted
  }

  async updateDraft(id: string, user: AuthUser, dto: UpdateBidFieldsDto) {
    await this.load(id, STAGE_RULES.updateDraft.from);
    const tender = await this.prisma.tender.update({ where: { id }, data: dto });
    await this.log(id, user.id, 'FIELDS_UPDATED', dto);
    return tender;
  }

  async sendToTech(id: string, user: AuthUser) {
    const t = await this.load(id, STAGE_RULES.sendToTech.from);
    if (t.bidNo.startsWith('DRAFT-') || !t.bidEndDate) {
      throw new BadRequestException('Bid No and Bid end date are required before sending to Tech');
    }
    await this.setStatus(t, STAGE_RULES.sendToTech.to, user);

    await this.notifications.notify({
      target: { roles: ['Tech', 'Admin'] }, actorId: user.id, tenderId: id,
      type: 'TECH_REVIEW_REQUIRED',
      message: `New bid ${t.bidNo} (${t.itemCategory ?? ''}, qty ${t.quantity ?? '-'}) needs your review`,
    });
    // Bid end date reminders to the Sales owner
    await this.reminders.schedule({
      tenderId: id, userIds: [t.createdById], date: t.bidEndDate,
      daysBefore: await this.reminders.daysSetting('BID_END_REMINDER_DAYS', '3,1'),
      message: `Bid end date for ${t.bidNo} is approaching`,
    });
  }

  // ──────────────── Stage 2 · Tech: Yes / No / On hold ────────────────

  async techDecision(id: string, user: AuthUser, dto: TechDecisionDto) {
    const t = await this.load(id, STAGE_RULES.techDecision.from);

    let reviewOn: Date | undefined;
    if (dto.decision === 'ON_HOLD') {
      const days = Number(await this.prisma.getSetting('ON_HOLD_DEFAULT_REMINDER_DAYS', '3'));
      reviewOn = dto.reviewOn ? new Date(dto.reviewOn) : addDays(new Date(), days);
    }
    await this.prisma.techDecision.create({
      data: { tenderId: id, decision: dto.decision, reason: dto.reason, reviewOn, decidedById: user.id },
    });
    await this.reminders.cancel(id, 'On-hold review'); // a new decision replaces any earlier hold

    if (dto.decision === 'YES') {
      await this.setStatus(t, 'BID_PREPARATION', user);
      await this.notifications.notify({
        target: { roles: ['Sales', 'Admin'] }, actorId: user.id, tenderId: id,
        type: 'TECH_ACCEPTED', message: `Tech has accepted bid ${t.bidNo}`,
      });
    } else if (dto.decision === 'NO') {
      await this.setStatus(t, 'NOT_BIDDING', user);
      await this.notifications.notify({
        target: { roles: ['Sales', 'Admin'] }, actorId: user.id, tenderId: id, email: true,
        type: 'TECH_REJECTED', message: `Tech rejected bid ${t.bidNo}: ${dto.reason}`,
      });
    } else {
      await this.setStatus(t, 'ON_HOLD', user);
      await this.notifications.notify({
        target: { roles: ['Sales', 'Admin'] }, actorId: user.id, tenderId: id,
        type: 'TECH_ON_HOLD',
        message: `Bid ${t.bidNo} is on hold until ${reviewOn!.toDateString()}: ${dto.reason}`,
      });
      await this.reminders.schedule({
        tenderId: id, userIds: [user.id], date: reviewOn!, daysBefore: [0],
        message: `On-hold review: decide on bid ${t.bidNo}`,
      });
    }
  }

  // ──────────────── Stage 3 · Sales: bid preparation ────────────────

  async bidPrep(id: string, user: AuthUser, dto: BidPrepDto) {
    const t = await this.load(id, STAGE_RULES.bidPrep.from);
    const { attendeeIds = [], ...fields } = dto;

    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: fields }),
      this.prisma.prebidAttendee.deleteMany({ where: { tenderId: id } }),
      this.prisma.prebidAttendee.createMany({ data: attendeeIds.map((userId) => ({ tenderId: id, userId })) }),
    ]);
    await this.setStatus(t, STAGE_RULES.bidPrep.to, user);

    if (!dto.prebidAttending) {
      await this.notifications.notify({
        target: { roles: ['Admin'] }, actorId: user.id, tenderId: id,
        type: 'PREBID_SKIPPED', message: `Bid ${t.bidNo}: not attending pre-bid (${dto.prebidSkipReason})`,
      });
    }
    if (dto.prebidAttending && attendeeIds.length) {
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: attendeeIds }, actorId: user.id, tenderId: id,
        type: 'PREBID_ATTENDEE',
        message: `You are attending the pre-bid for ${t.bidNo} on ${t.prebidDateTime?.toLocaleString('en-IN') ?? 'TBC'} at ${t.prebidVenue ?? 'TBC'}`,
      });
      if (t.prebidDateTime) {
        await this.reminders.schedule({
          tenderId: id, userIds: attendeeIds, date: t.prebidDateTime,
          daysBefore: await this.reminders.daysSetting('PREBID_REMINDER_DAYS', '1'),
          message: `Pre-bid meeting for ${t.bidNo} tomorrow`,
        });
      }
    }
  }

  // ──────────────── Stage 4 · Sales: quotation ────────────────

  async quotation(id: string, user: AuthUser, dto: QuotationDto) {
    const t = await this.load(id, STAGE_RULES.quotation.from);
    const tecDateTime = new Date(dto.tecDateTime);
    await this.prisma.tender.update({ where: { id }, data: { quotedPrice: dto.quotedPrice, tecDateTime } });
    await this.setStatus(t, STAGE_RULES.quotation.to, user);

    await this.notifications.notify({
      target: { roles: ['Tech', 'Admin'] }, actorId: user.id, tenderId: id,
      type: 'COSTING_REQUIRED', message: `Add BOM and cost price for ${t.bidNo}`,
    });
    await this.reminders.schedule({
      tenderId: id, userIds: [t.createdById], date: tecDateTime,
      daysBefore: await this.reminders.daysSetting('TEC_REMINDER_DAYS', '1'),
      message: `TEC for ${t.bidNo} is tomorrow`,
    });
  }

  // ──────────────── Stage 5 · Tech: BOM + cost price ────────────────

  async costing(id: string, user: AuthUser, dto: CostingDto) {
    const t = await this.load(id, STAGE_RULES.costing.from);
    const costPrice = dto.costPrice; // entered by Tech

    await this.prisma.$transaction([
      this.prisma.bomItem.deleteMany({ where: { tenderId: id } }),
      this.prisma.bomItem.createMany({ data: dto.items.map((i) => ({ ...i, tenderId: id })) }),
      this.prisma.tender.update({ where: { id }, data: { costPrice } }),
    ]);
    await this.setStatus(t, STAGE_RULES.costing.to, user);

    const quoted = Number(t.quotedPrice ?? 0);
    const margin = quoted - costPrice;
    const marginPct = quoted ? ((margin / quoted) * 100).toFixed(1) : '-';
    await this.notifications.notify({
      target: { roles: ['Sales', 'Admin'] }, actorId: user.id, tenderId: id,
      type: 'COST_READY',
      message: `Cost price ready for ${t.bidNo}: ₹${costPrice.toLocaleString('en-IN')} (margin ${marginPct}%)`,
    });
  }

  // ──────────────── Stage 6 · Tech: project team ────────────────

  async team(id: string, user: AuthUser, dto: TeamDto) {
    const t = await this.load(id, STAGE_RULES.team.from);
    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: { projectManagerId: dto.projectManagerId } }),
      this.prisma.tenderTeamMember.deleteMany({ where: { tenderId: id } }),
      this.prisma.tenderTeamMember.createMany({ data: dto.memberIds.map((userId) => ({ tenderId: id, userId })) }),
    ]);
    await this.setStatus(t, STAGE_RULES.team.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [dto.projectManagerId, ...dto.memberIds] }, actorId: user.id, tenderId: id,
      type: 'ADDED_TO_TEAM', message: `You were added to the project team for ${t.bidNo}`,
    });
  }

  // ──────────────── Stage 7 · Sales: result ────────────────

  async result(id: string, user: AuthUser, dto: ResultDto) {
    const t = await this.load(id, STAGE_RULES.result.from);
    const ourName = await this.prisma.getSetting('OUR_COMPANY_NAME', 'Inside FPV');

    const bidders = [...dto.bidders];
    if (!bidders.some((b) => b.isOurCompany)) {
      bidders.push({ bidderName: ourName, isOurCompany: true, finalPrice: Number(t.quotedPrice ?? 0) || undefined });
    }
    const ranked = rankBidders(bidders);
    const outcome = resultOutcome(dto.qualified, ranked);

    await this.prisma.$transaction([
      this.prisma.tender.update({
        where: { id },
        data: { qualified: dto.qualified, disqualifyReason: dto.disqualifyReason },
      }),
      this.prisma.bidResult.deleteMany({ where: { tenderId: id } }),
      this.prisma.bidResult.createMany({ data: ranked.map((b) => ({ ...b, tenderId: id })) }),
    ]);
    await this.setStatus(t, outcome, user);

    const label = { WON: 'Won', LOST: 'Lost', DISQUALIFIED: 'Disqualified' }[outcome as 'WON'];
    await this.notifications.notify({
      target: { roles: ['Admin', 'Sales'], userIds: await this.teamIds(id) },
      actorId: user.id, tenderId: id, email: true,
      type: `RESULT_${outcome}`, message: `Bid ${t.bidNo}: ${label}`,
    });
    return { outcome, ranked };
  }

  // ──────────────── Stage 8 · Sales: order ────────────────

  async order(id: string, user: AuthUser, dto: OrderDto, orderDoc?: Express.Multer.File) {
    const t = await this.load(id, STAGE_RULES.order.from);
    if (!orderDoc) throw new BadRequestException('The formal order document is required');

    const orderDate = new Date(dto.orderDate);
    const deliveryDate = addMonths(orderDate, dto.durationMonths);
    const key = await this.storage.upload(orderDoc, 'orders');

    await this.prisma.$transaction([
      this.prisma.order.create({
        data: { tenderId: id, orderNo: dto.orderNo, orderDate, durationMonths: dto.durationMonths, deliveryDate },
      }),
      this.prisma.tenderDocument.create({
        data: { tenderId: id, type: 'ORDER_DOCUMENT', fileName: orderDoc.originalname, fileUrl: key, uploadedById: user.id },
      }),
    ]);
    await this.setStatus(t, STAGE_RULES.order.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: await this.teamIds(id) }, actorId: user.id, tenderId: id, email: true,
      type: 'ORDER_RECEIVED',
      message: `Order received for ${t.bidNo}. Delivery by ${deliveryDate.toDateString()}`,
    });
    if (t.projectManagerId) {
      await this.reminders.schedule({
        tenderId: id, userIds: [t.projectManagerId], date: deliveryDate,
        daysBefore: await this.reminders.daysSetting('DELIVERY_REMINDER_DAYS', '15'),
        message: `Delivery for ${t.bidNo} is due on ${deliveryDate.toDateString()}`,
      });
    }
    return { deliveryDate };
  }

  // ───────────────────────── helpers ─────────────────────────

  private async load(id: string, allowed: readonly TenderStatus[]): Promise<Tender> {
    const t = await this.prisma.tender.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (!allowed.includes(t.status)) {
      throw new ForbiddenException(`This step is not allowed while the tender is ${t.status}`);
    }
    return t;
  }

  private async setStatus(t: Tender, to: TenderStatus, user: AuthUser) {
    await this.prisma.tender.update({ where: { id: t.id }, data: { status: to } });
    await this.log(t.id, user.id, 'STATUS_CHANGED', { from: t.status, to });
  }

  private async teamIds(tenderId: string): Promise<string[]> {
    const t = await this.prisma.tender.findUnique({
      where: { id: tenderId },
      select: { projectManagerId: true, teamMembers: { select: { userId: true } } },
    });
    return [t?.projectManagerId, ...(t?.teamMembers.map((m) => m.userId) ?? [])].filter(Boolean) as string[];
  }

  private log(tenderId: string, userId: string, action: string, details?: unknown) {
    return this.prisma.activityLog.create({
      data: { tenderId, userId, action, details: details as Prisma.InputJsonValue },
    });
  }
}
