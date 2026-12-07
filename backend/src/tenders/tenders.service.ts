import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentType, Prisma, Tender, TenderStatus } from '@prisma/client';
import { AuthUser } from '../auth/guards';
import { P } from '../auth/permissions';
import { addDays, addMonths } from '../common/dates';
import { fmtIst, fmtIstDate, startOfIstDay } from '../common/ist';
import { ALLOWED_MIME, MAX_FILE_BYTES, UPLOAD_RULES, canViewDocument, stageOf } from '../documents/document-rules';
import { contentMatches, isPdf, markDuplicates, sha256 } from '../documents/file-checks';
import { ExtractionService } from '../documents/extraction.service';
import { StorageService } from '../documents/documents.module';
import { NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersService } from '../reminders/reminders.module';
import {
  BidPrepDto, CorrectDto, CostingDto, OrderDto, QuotationDto, ResultDto,
  TeamDto, TecAttendeesDto, TecResultDto, TechDecisionDto, UpdateBidFieldsDto,
} from './dto';
import { canSeeTender, visibilityWhere } from './visibility';
import { dateGate, rankBidders, resultOutcome, STAGE_RULES } from './workflow';
import { DATE_FIELDS, ORDER_FIELDS, planCorrection } from './corrections';
import { mapTender } from '../migration/map-to-14-steps';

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

  async list(user: AuthUser, status?: TenderStatus) {
    // "All tenders", "Their own + any at their stages" or "Only their own", set per role on the Roles page
    const where: Prisma.TenderWhereInput = { AND: [status ? { status } : {}, visibilityWhere(user)] };
    const rows = await this.prisma.tender.findMany({
      where,
      orderBy: { bidEndDate: 'asc' },
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true,
        quantity: true, bidEndDate: true, status: true, updatedAt: true,
        owner: { select: { id: true, name: true } },
      },
    });
    // Without Bid upload View only bid no, item category and quantity are shown
    if (user.permissions.includes(P.bidUpload.view)) return rows;
    return rows.map((r) => ({ ...r, customerName: null, bidEndDate: null }));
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
        documents: { orderBy: { uploadedAt: 'desc' }, include: { uploadedBy: { select: { name: true } } } },
        techDecisions: { orderBy: { createdAt: 'desc' }, include: { decidedBy: { select: { name: true } } } },
        prebidAttendees: { include: { user: { select: { id: true, name: true } } } },
        bomItems: true,
        teamMembers: { include: { user: { select: { id: true, name: true } } } },
        tecAttendees: { include: { user: { select: { id: true, name: true } } } },
        projectManager: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
        bidResults: { orderBy: { rank: 'asc' } },
        order: true,
        activityLogs: { orderBy: { createdAt: 'desc' }, take: 30 },
        stepLogs: { orderBy: { at: 'desc' }, include: { byUser: { select: { name: true } } } },
      },
    });
    if (!tender) throw new NotFoundException();
    const visible = canSeeTender({
      status: tender.status, ownerId: tender.ownerId, createdById: tender.createdById,
      projectManagerId: tender.projectManagerId,
      teamUserIds: tender.teamMembers.map((m) => m.userId),
      tecAttendeeIds: tender.tecAttendees.map((a) => a.userId),
      prebidAttendeeIds: tender.prebidAttendees.map((a) => a.userId),
      actorIds: await this.actorIds(id),
    }, user);
    if (!visible) throw new NotFoundException(); // same answer as "doesn't exist", so nothing leaks

    // Hide each module's data from users without that module's View permission
    const can = (perm: string) => user.permissions.includes(perm);
    return {
      ...tender,
      rawExtractedText: undefined, // never needed in the browser
      stepLogs: user.role === 'Admin' ? tender.stepLogs : [], // corrections (old and new values): Admin only
      // Without Bid upload View: only bid no, item category, quantity (and the tech spec below)
      ...(can(P.bidUpload.view) ? {} : {
        bidReleaseDate: null, bidEndDate: null, emdAmount: null, epbgPercent: null, epbgDuration: null,
        customerName: null, customerAddress: null, prebidDateTime: null, prebidVenue: null,
      }),
      ...(can(P.techReview.view) ? {} : { techDecisions: [] }),
      ...(can(P.bidPrep.view) ? {} : {
        secondInChargeName: null, secondInChargePhone: null, coName: null, coPhone: null,
        prebidAttending: null, prebidSkipReason: null, prebidAttendees: [], prebidOtherAttendees: [],
      }),
      ...(can(P.quotation.view) ? {} : { quotedPrice: null }),
      ...(can(P.costing.view) ? {} : { costPrice: null, bomItems: [] }),
      ...(can(P.team.view) ? {} : { projectManager: null, teamMembers: [], tecOtherTech: [] }),
      ...(can(P.tecOutcome.view) || can(P.finalPrices.view) ? {} : { qualified: null, disqualifyReason: null }),
      ...(can(P.tec.view) ? {} : { tecAttendees: tender.tecAttendees.filter((a) => a.userId === user.id), tecOtherSales: [] }),
      // competitors: TEC view shows who qualified, Final prices view adds prices and ranks
      bidResults: !can(P.tecOutcome.view) && !can(P.finalPrices.view)
        ? []
        : can(P.finalPrices.view)
          ? tender.bidResults
          : tender.bidResults.map((b) => ({ ...b, finalPrice: null, rank: null })),
      ...(can(P.orders.view) ? {} : { order: null }),
      documents: markDuplicates(tender.documents)
        .filter((d) => canViewDocument(d.type, user.permissions))
        .map(({ fileUrl: _key, sha256: _hash, ...d }) => d),
      ...(can(P.users.view) || can(P.tenders.view) ? {} : { activityLogs: [] }),
    };
  }

  // ──────────────── Owner (Admin) ────────────────

  /** Hands the tender to another person, e.g. when someone leaves. Needs Users & roles Edit. */
  async setOwner(id: string, user: AuthUser, ownerId: string) {
    const t = await this.prisma.tender.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    const owner = await this.prisma.user.findUnique({ where: { id: ownerId } });
    if (!owner || !owner.isActive) throw new BadRequestException('Choose an active user as the owner');
    await this.prisma.tender.update({ where: { id }, data: { ownerId } });
    await this.log(id, user.id, 'OWNER_CHANGED', { from: t.ownerId ?? t.createdById, to: ownerId });
    await this.notifications.notify({
      target: { userIds: [ownerId] }, actorId: user.id, tenderId: id,
      type: 'OWNER_ASSIGNED', message: `You are now the owner of bid ${t.bidNo}`,
    });
    return { ownerId };
  }

  // ──────────────── Documents: bid submission (after Tech Yes) and TEC ────────────────

  /** Upload several documents at once, each with a title (e.g. "Technical bid"). */
  async uploadDocuments(id: string, user: AuthUser, type: DocumentType, files: Express.Multer.File[], titles: string[]) {
    const rule = UPLOAD_RULES[type];
    if (!rule) throw new BadRequestException('These documents can’t be uploaded here');
    if (!user.permissions.includes(rule.edit)) throw new ForbiddenException('You do not have permission for this action');
    const t = await this.load(id, user, rule.statuses);
    if (!files?.length) throw new BadRequestException('Choose at least one file');
    for (const f of files) {
      if (!ALLOWED_MIME.includes(f.mimetype)) throw new BadRequestException(`${f.originalname}: use PDF, Word, Excel, JPG, PNG or ZIP`);
      if (f.size > MAX_FILE_BYTES) throw new BadRequestException(`${f.originalname} is larger than 25 MB`);
      if (!contentMatches(f.mimetype, f.buffer)) {
        throw new BadRequestException(`${f.originalname} doesn't match its file type. Save it again as a real PDF, Word, Excel, JPG, PNG or ZIP file.`);
      }
    }

    const saved: { id: string; title: string | null; fileName: string }[] = [];
    for (const [i, f] of files.entries()) {
      const key = await this.storage.upload(f, `${rule.folder}/${id}`);
      saved.push(await this.prisma.tenderDocument.create({
        data: {
          tenderId: id, type, stage: stageOf(type), fileName: f.originalname, fileUrl: key, mimeType: f.mimetype, size: f.size, sha256: sha256(f.buffer),
          title: titles[i]?.trim() || null, uploadedById: user.id,
        },
        select: { id: true, title: true, fileName: true },
      }));
    }
    await this.log(id, user.id, 'DOCUMENTS_UPLOADED', { type, files: saved.map((d) => d.fileName) });
    const what = type === 'TEC_DOCUMENT' ? 'TEC document' : 'bid document';
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'DOCUMENTS_UPLOADED',
      message: `${saved.length} ${what}${saved.length === 1 ? '' : 's'} uploaded for ${t.bidNo}: ${saved.map((d) => d.title ?? d.fileName).join(', ')}`,
    });
    return saved;
  }

  /** A 5-minute link to open a document, for anyone who can see the tender and that document's module. */
  async documentLink(id: string, docId: string, user: AuthUser, download = false) {
    await this.loadVisible(id, user);
    const doc = await this.prisma.tenderDocument.findFirst({ where: { id: docId, tenderId: id } });
    if (!doc || !canViewDocument(doc.type, user.permissions)) throw new NotFoundException();
    return { url: await this.storage.signedUrl(doc.fileUrl, doc.fileName, download) };
  }

  /** Remove a wrongly uploaded bid or TEC document while that stage is still open. */
  async deleteDocument(id: string, docId: string, user: AuthUser) {
    const doc = await this.prisma.tenderDocument.findFirst({ where: { id: docId, tenderId: id } });
    const rule = doc ? UPLOAD_RULES[doc.type] : undefined;
    if (!doc || !rule) throw new NotFoundException();
    if (!user.permissions.includes(rule.edit)) throw new ForbiddenException('You do not have permission for this action');
    await this.load(id, user, rule.statuses);
    await this.prisma.tenderDocument.delete({ where: { id: docId } });
    await this.storage.remove(doc.fileUrl).catch(() => {}); // the record is gone either way
    await this.log(id, user.id, 'DOCUMENT_REMOVED', { fileName: doc.fileName, title: doc.title });
    return { id: docId };
  }

  // ──────────────── Stage 1 · Sales: upload + extract ────────────────

  async createFromUpload(user: AuthUser, bidDoc: Express.Multer.File, techSpec: Express.Multer.File) {
    if (!bidDoc || !techSpec) throw new BadRequestException('Both the bid document and tech specification are required');

    // Checked by content, not just the name: a renamed Word file or picture is refused
    if (!isPdf(bidDoc.buffer)) throw new BadRequestException(`${bidDoc.originalname} is not a PDF. The bid document must be the PDF from GeM.`);
    if (!isPdf(techSpec.buffer)) throw new BadRequestException(`${techSpec.originalname} is not a PDF. The tech specification must be a PDF.`);
    const [bidHash, specHash] = [sha256(bidDoc.buffer), sha256(techSpec.buffer)];
    if (bidHash === specHash) throw new BadRequestException('The same file was chosen for the bid document and the tech specification.');
    const { fields, missing, rawText } = await this.extraction.extract(bidDoc.buffer);
    if (fields.bidNo && (await this.prisma.tender.findUnique({ where: { bidNo: fields.bidNo } }))) {
      throw new ConflictException(`A tender with Bid No ${fields.bidNo} already exists`);
    }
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
        ownerId: user.id,
        documents: {
          create: [
            { type: 'BID_DOCUMENT', fileName: bidDoc.originalname, fileUrl: bidKey, uploadedById: user.id,
              mimeType: 'application/pdf', size: bidDoc.size, sha256: bidHash },
            { type: 'TECH_SPEC', fileName: techSpec.originalname, fileUrl: specKey, uploadedById: user.id,
              mimeType: 'application/pdf', size: techSpec.size, sha256: specHash },
          ],
        },
      },
    });
    await this.log(tender.id, user.id, 'CREATED', { missing });
    return { tender, missing }; // UI shows the review form with missing fields highlighted
  }

  async updateDraft(id: string, user: AuthUser, dto: UpdateBidFieldsDto) {
    await this.load(id, user, STAGE_RULES.updateDraft.from);
    if (dto.bidNo) {
      const other = await this.prisma.tender.findUnique({ where: { bidNo: dto.bidNo } });
      if (other && other.id !== id) throw new ConflictException(`A tender with Bid No ${dto.bidNo} already exists`);
    }
    const tender = await this.prisma.tender.update({ where: { id }, data: dto });
    await this.log(id, user.id, 'FIELDS_UPDATED', dto);
    return tender;
  }

  async sendToTech(id: string, user: AuthUser) {
    const t = await this.load(id, user, STAGE_RULES.sendToTech.from);
    if (t.bidNo.startsWith('DRAFT-') || !t.bidEndDate) {
      throw new BadRequestException('Bid No and Bid end date are required before sending to Tech');
    }
    await this.setStatus(t, STAGE_RULES.sendToTech.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], permissions: [P.techReview.edit] }, actorId: user.id, tenderId: id,
      type: 'TECH_REVIEW_REQUIRED',
      message: `New bid ${t.bidNo} (${t.itemCategory ?? ''}, qty ${t.quantity ?? '-'}) needs your review`,
    });
    // Bid end date reminders to the Sales owner
    await this.reminders.schedule({
      tenderId: id, userIds: [ownerOf(t)], date: t.bidEndDate,
      daysBefore: await this.reminders.daysSetting('BID_END_REMINDER_DAYS', '3,1'),
      message: `Bid ${t.bidNo} closes on ${fmtIst(t.bidEndDate)}`,
    });
  }

  // ──────────────── Stage 2 · Tech: Yes / No / On hold ────────────────

  async techDecision(id: string, user: AuthUser, dto: TechDecisionDto) {
    const t = await this.load(id, user, STAGE_RULES.techDecision.from);

    let reviewOn: Date | undefined;
    if (dto.decision === 'ON_HOLD') {
      const days = Number(await this.prisma.getSetting('ON_HOLD_DEFAULT_REMINDER_DAYS', '3'));
      reviewOn = dto.reviewOn ? new Date(dto.reviewOn) : addDays(new Date(), days);
      if (reviewOn < startOfIstDay(new Date())) throw new BadRequestException('The review date must be today or later');
    }
    await this.prisma.techDecision.create({
      data: { tenderId: id, decision: dto.decision, reason: dto.reason, reviewOn, decidedById: user.id },
    });
    await this.reminders.cancel(id, 'On-hold review'); // a new decision replaces any earlier hold

    if (dto.decision === 'YES') {
      await this.setStatus(t, 'BID_PREPARATION', user);
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
        type: 'TECH_ACCEPTED', message: `Tech has accepted bid ${t.bidNo}`,
      });
    } else if (dto.decision === 'NO') {
      await this.setStatus(t, 'NOT_BIDDING', user);
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id, email: true,
        type: 'TECH_REJECTED', message: `Tech rejected bid ${t.bidNo}: ${dto.reason}`,
      });
    } else {
      await this.setStatus(t, 'ON_HOLD', user);
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
        type: 'TECH_ON_HOLD',
        message: `Bid ${t.bidNo} is on hold until ${fmtIstDate(reviewOn)}: ${dto.reason}`,
      });
      await this.reminders.schedule({
        tenderId: id, userIds: [user.id], date: reviewOn!, daysBefore: [0],
        message: `On-hold review: decide on bid ${t.bidNo}`,
      });
    }
  }

  // ──────────────── Stage 3 · Sales: bid participation ────────────────

  async bidPrep(id: string, user: AuthUser, dto: BidPrepDto) {
    const t = await this.load(id, user, STAGE_RULES.bidPrep.from);
    const { attendeeIds = [], otherAttendees = [], ...fields } = dto;
    const others = [...new Set(otherAttendees.map((n) => n.trim()).filter(Boolean))];
    if (dto.prebidAttending && attendeeIds.length + others.length === 0) {
      throw new BadRequestException('Choose who will attend the pre-bid');
    }

    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: { ...fields, prebidOtherAttendees: dto.prebidAttending ? others : [] } }),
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
        message: `You are attending the pre-bid for ${t.bidNo} on ${t.prebidDateTime ? fmtIst(t.prebidDateTime) : 'TBC'} at ${t.prebidVenue ?? 'TBC'}`,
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

  // ──────────────── Stage 4 · Sales: quotation + TEC date/venue ────────────────

  async quotation(id: string, user: AuthUser, dto: QuotationDto) {
    const t = await this.load(id, user, STAGE_RULES.quotation.from);
    const tecDateTime = new Date(dto.tecDateTime);
    if (tecDateTime <= new Date()) throw new BadRequestException('The TEC date and time must be in the future');
    await this.prisma.tender.update({ where: { id }, data: { quotedPrice: dto.quotedPrice, tecDateTime, tecVenue: dto.tecVenue } });
    await this.setStatus(t, STAGE_RULES.quotation.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], permissions: [P.costing.edit] }, actorId: user.id, tenderId: id,
      type: 'COSTING_REQUIRED', message: `Enter the cost price and BOM for ${t.bidNo}`,
    });
    await this.reminders.schedule({
      tenderId: id, userIds: [ownerOf(t)], date: tecDateTime,
      daysBefore: await this.reminders.daysSetting('TEC_REMINDER_DAYS', '1'),
      message: `TEC for ${t.bidNo} is tomorrow at ${dto.tecVenue}`,
    });
  }

  // ──────────────── Stage 5 · Tech: cost price + BOM ────────────────

  async costing(id: string, user: AuthUser, dto: CostingDto) {
    const t = await this.load(id, user, STAGE_RULES.costing.from);
    const costPrice = dto.costPrice; // entered by Tech

    await this.prisma.$transaction([
      this.prisma.bomItem.deleteMany({ where: { tenderId: id } }),
      this.prisma.bomItem.createMany({ data: dto.items.map((i) => ({ ...i, tenderId: id })) }),
      this.prisma.tender.update({ where: { id }, data: { costPrice } }),
    ]);
    await this.setStatus(t, STAGE_RULES.costing.to, user);

    // Cost figures only to people who may see cost (Admin); Sales only hears that it's done
    const quoted = Number(t.quotedPrice ?? 0);
    const margin = quoted - costPrice;
    const marginPct = quoted ? ((margin / quoted) * 100).toFixed(1) : '-';
    await this.notifications.notify({
      target: { permissions: [P.costing.view] }, actorId: user.id, tenderId: id,
      type: 'COST_READY',
      message: `Cost price for ${t.bidNo}: ₹${costPrice.toLocaleString('en-IN')}, margin ₹${margin.toLocaleString('en-IN')} (${marginPct}%)`,
    });
    const owner = await this.prisma.user.findUnique({ where: { id: ownerOf(t) }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
    const ownerSeesCost = owner?.role.permissions.some((rp) => rp.permission.key === P.costing.view);
    if (owner && !ownerSeesCost) {
      await this.notifications.notify({
        target: { userIds: [owner.id] }, actorId: user.id, tenderId: id,
        type: 'COST_READY', message: `Tech has entered the cost price for ${t.bidNo}. Next: Tech picks the TEC team.`,
      });
    }
  }

  // ──────────────── Stage 6 · Tech: project team + Tech TEC attendees ────────────────

  async team(id: string, user: AuthUser, dto: TeamDto) {
    const t = await this.load(id, user, STAGE_RULES.team.from);
    const clean = (names: string[] = []) => [...new Set(names.map((n) => n.trim()).filter(Boolean))];
    const otherTec = clean(dto.otherTecAttendees);
    if (dto.tecAttendeeIds.length + otherTec.length === 0) {
      throw new BadRequestException('Choose who from Tech goes to the TEC');
    }
    await this.prisma.$transaction([
      this.prisma.tender.update({
        where: { id },
        data: { projectManagerId: dto.projectManagerId, tecOtherTech: otherTec },
      }),
      this.prisma.tecAttendee.deleteMany({ where: { tenderId: id, side: 'TECH' } }),
      this.prisma.tecAttendee.createMany({
        data: dto.tecAttendeeIds.map((userId) => ({ tenderId: id, userId, side: 'TECH' as const })),
        skipDuplicates: true,
      }),
    ]);
    await this.setStatus(t, STAGE_RULES.team.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [dto.projectManagerId] }, actorId: user.id, tenderId: id,
      type: 'ADDED_TO_TEAM', message: `You are the project manager for ${t.bidNo}`,
    });
    await this.notifyTecAttendees(t, user, dto.tecAttendeeIds);
    // Sales now picks its TEC attendees and later records the TEC result
    await this.notifications.notify({
      target: { userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'TEC_SALES_ATTENDEES', message: `Tech has picked its TEC attendees for ${t.bidNo}. Choose who from Sales goes.`,
    });
  }

  // ──────────────── Stage 7a · Sales: Sales TEC attendees ────────────────

  async tecAttendees(id: string, user: AuthUser, dto: TecAttendeesDto) {
    const t = await this.load(id, user, STAGE_RULES.tecAttendees.from);
    const others = [...new Set((dto.otherSalesAttendees ?? []).map((n) => n.trim()).filter(Boolean))];
    if (dto.salesAttendeeIds.length + others.length === 0) throw new BadRequestException('Choose who from Sales goes to the TEC');
    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: { tecOtherSales: others } }),
      this.prisma.tecAttendee.deleteMany({ where: { tenderId: id, side: 'SALES' } }),
      this.prisma.tecAttendee.createMany({
        data: dto.salesAttendeeIds.map((userId) => ({ tenderId: id, userId, side: 'SALES' as const })),
        skipDuplicates: true,
      }),
    ]);
    await this.log(id, user.id, 'TEC_ATTENDEES', { sales: dto.salesAttendeeIds, others });
    await this.setStatus(t, STAGE_RULES.tecAttendees.to, user); // step 8: record the outcome after the TEC
    await this.notifyTecAttendees(t, user, dto.salesAttendeeIds);
  }

  // ──────────────── Stage 8 · Sales: TEC outcome ────────────────

  async tecResult(id: string, user: AuthUser, dto: TecResultDto) {
    const t = await this.load(id, user, STAGE_RULES.tecResult.from);
    this.checkDate('tecResult', t);
    const ourName = await this.prisma.getSetting('OUR_COMPANY_NAME', 'Inside FPV');
    const rows = [
      { tenderId: id, bidderName: ourName, isOurCompany: true, attendedTec: true, qualified: dto.weQualified },
      ...dto.competitors
        .filter((c) => c.bidderName.trim())
        .map((c) => ({ tenderId: id, bidderName: c.bidderName.trim(), isOurCompany: false, attendedTec: true, qualified: c.qualified })),
    ];

    await this.prisma.$transaction([
      this.prisma.tender.update({
        where: { id },
        data: { qualified: dto.weQualified, disqualifyReason: dto.weQualified ? null : dto.disqualifyReason },
      }),
      this.prisma.bidResult.deleteMany({ where: { tenderId: id } }),
      this.prisma.bidResult.createMany({ data: rows }),
    ]);
    const next = dto.weQualified ? 'RESULT_AWAITED' : 'DISQUALIFIED';
    await this.setStatus(t, next, user);

    const qualifiedCompetitors = dto.competitors.filter((c) => c.qualified).map((c) => c.bidderName);
    const message = dto.weQualified
      ? `TEC result for ${t.bidNo}: we qualified. Competitors qualified: ${qualifiedCompetitors.join(', ') || 'none'}`
      : `TEC result for ${t.bidNo}: we did not qualify (${dto.disqualifyReason}). Tender is Disqualified.`;
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id)), ...(await this.tecAttendeeIds(id))] },
      actorId: user.id, tenderId: id, email: !dto.weQualified,
      type: dto.weQualified ? 'TEC_QUALIFIED' : 'RESULT_DISQUALIFIED', message,
    });
  }

  // ──────────────── Stage 9 · Sales: final prices ────────────────

  async result(id: string, user: AuthUser, dto: ResultDto) {
    const t = await this.load(id, user, STAGE_RULES.result.from);
    this.checkDate('result', t);
    const ourName = await this.prisma.getSetting('OUR_COMPANY_NAME', 'Inside FPV');

    // keep what the TEC recorded (qualified, attended) for bidders that were already listed
    const tecRows = await this.prisma.bidResult.findMany({ where: { tenderId: id } });
    const fromTec = new Map(tecRows.map((r) => [r.bidderName.toLowerCase(), r]));
    const bidders = dto.bidders.map((b) => {
      const prev = fromTec.get(b.bidderName.toLowerCase());
      return {
        bidderName: b.bidderName,
        isOurCompany: b.isOurCompany ?? prev?.isOurCompany ?? false,
        qualified: b.qualified ?? prev?.qualified ?? true,
        attendedTec: prev?.attendedTec ?? false,
        finalPrice: b.finalPrice,
      };
    });
    if (!bidders.some((b) => b.isOurCompany)) {
      bidders.push({ bidderName: ourName, isOurCompany: true, qualified: true, attendedTec: true, finalPrice: Number(t.quotedPrice ?? 0) || undefined });
    }
    const ranked = rankBidders(bidders);
    const outcome = resultOutcome(true, ranked); // we qualified at TEC to reach this stage

    await this.prisma.$transaction([
      this.prisma.bidResult.deleteMany({ where: { tenderId: id } }),
      this.prisma.bidResult.createMany({ data: ranked.map((b) => ({ ...b, tenderId: id })) }),
    ]);
    await this.setStatus(t, outcome, user);

    const label = outcome === 'WON' ? 'Won' : 'Lost';
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t), ...(await this.teamIds(id))] },
      actorId: user.id, tenderId: id, email: true,
      type: `RESULT_${outcome}`, message: `Bid ${t.bidNo}: ${label}`,
    });
    return { outcome, ranked };
  }

  // ──────────────── Stage 9 · Sales: order ────────────────

  async order(id: string, user: AuthUser, dto: OrderDto, orderDoc?: Express.Multer.File) {
    const t = await this.load(id, user, STAGE_RULES.order.from);
    if (!orderDoc) throw new BadRequestException('The formal order document is required');
    if (!isPdf(orderDoc.buffer)) throw new BadRequestException(`${orderDoc.originalname} is not a PDF. Attach the order as a PDF.`);

    const orderDate = new Date(dto.orderDate);
    const deliveryDate = addMonths(orderDate, dto.durationMonths);
    const key = await this.storage.upload(orderDoc, 'orders');

    await this.prisma.$transaction([
      this.prisma.order.create({
        data: { tenderId: id, orderNo: dto.orderNo, orderDate, durationMonths: dto.durationMonths, deliveryDate },
      }),
      this.prisma.tenderDocument.create({
        data: {
          tenderId: id, type: 'ORDER_DOCUMENT', stage: 'ORDER', fileName: orderDoc.originalname, fileUrl: key, uploadedById: user.id,
          mimeType: 'application/pdf', size: orderDoc.size, sha256: sha256(orderDoc.buffer),
        },
      }),
    ]);
    await this.setStatus(t, STAGE_RULES.order.to, user);

    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: await this.teamIds(id) }, actorId: user.id, tenderId: id, email: true,
      type: 'ORDER_RECEIVED',
      message: `Order received for ${t.bidNo}. Delivery by ${fmtIstDate(deliveryDate)}`,
    });
    if (t.projectManagerId) {
      await this.reminders.schedule({
        tenderId: id, userIds: [t.projectManagerId], date: deliveryDate,
        daysBefore: await this.reminders.daysSetting('DELIVERY_REMINDER_DAYS', '15'),
        message: `Delivery for ${t.bidNo} is due on ${fmtIstDate(deliveryDate)}`,
      });
    }
    return { deliveryDate };
  }

  // ───────────────────────── helpers ─────────────────────────

  /** Loads a tender for a stage action: it must exist, be visible to the user and be at the right stage. */
  private async load(id: string, user: AuthUser, allowed: readonly TenderStatus[]): Promise<Tender> {
    const t = await this.loadVisible(id, user);
    if (!allowed.includes(t.status)) {
      // Usually a second click or an old page: the step is already done
      const now = t.status.toLowerCase().replace(/_/g, ' ');
      throw new ConflictException(`This step is already done: the tender is now at "${now}". The page has been refreshed.`);
    }
    return t;
  }

  /** The tender if it exists and this user may see it; otherwise "not found". */
  private async loadVisible(id: string, user: AuthUser): Promise<Tender> {
    const t = await this.prisma.tender.findUnique({
      where: { id },
      include: {
        teamMembers: { select: { userId: true } },
        tecAttendees: { select: { userId: true } },
        prebidAttendees: { select: { userId: true } },
      },
    });
    if (!t) throw new NotFoundException();
    const visible = canSeeTender({
      status: t.status, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
      teamUserIds: t.teamMembers.map((m) => m.userId),
      tecAttendeeIds: t.tecAttendees.map((a) => a.userId),
      prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId),
      actorIds: await this.actorIds(id),
    }, user);
    if (!visible) throw new NotFoundException();
    return t;
  }

  // ──────────────── Admin: correct a finished step (audit A16) ────────────────

  /** Changes values on a finished step, with a reason; every change is kept in TenderStepLog. */
  async correct(id: string, user: AuthUser, dto: CorrectDto) {
    if (user.role !== 'Admin') throw new ForbiddenException('Only Admin can correct a finished step');
    const t = await this.prisma.tender.findUnique({ where: { id }, include: { order: true } });
    if (!t) throw new NotFoundException();
    const changes = Object.fromEntries(Object.entries(dto.changes ?? {}).filter(([, v]) => v !== undefined));
    const current: Record<string, unknown> = { ...t, ...(t.order ? { orderNo: t.order.orderNo, orderDate: t.order.orderDate, durationMonths: t.order.durationMonths } : {}) };
    let plan: ReturnType<typeof planCorrection>;
    try {
      plan = planCorrection(dto.step, t.status, changes, current);
    } catch (msg) {
      throw new BadRequestException(String(msg));
    }
    if (!plan.length) throw new BadRequestException('Nothing changed');
    if (changes.bidNo && changes.bidNo !== t.bidNo && (await this.prisma.tender.findUnique({ where: { bidNo: changes.bidNo as string } }))) {
      throw new ConflictException(`A tender with Bid No ${changes.bidNo} already exists`);
    }

    const asValue = (k: string, v: unknown) => (DATE_FIELDS.includes(k) && v ? new Date(v as string) : v);
    const tenderData: Record<string, unknown> = {};
    const orderData: Record<string, unknown> = {};
    for (const { field, newValue } of plan) (ORDER_FIELDS.includes(field) ? orderData : tenderData)[field] = asValue(field, newValue);
    if (Object.keys(orderData).length) {
      if (!t.order) throw new BadRequestException('This tender has no order to correct');
      const orderDate = (orderData.orderDate as Date | undefined) ?? t.order.orderDate;
      const months = (orderData.durationMonths as number | undefined) ?? t.order.durationMonths;
      orderData.deliveryDate = addMonths(orderDate, months); // keep the delivery date in step
    }

    await this.prisma.$transaction([
      ...(Object.keys(tenderData).length ? [this.prisma.tender.update({ where: { id }, data: tenderData as Prisma.TenderUpdateInput })] : []),
      ...(Object.keys(orderData).length ? [this.prisma.order.update({ where: { tenderId: id }, data: orderData as Prisma.OrderUpdateInput })] : []),
      this.prisma.tenderStepLog.createMany({
        data: plan.map((c) => ({
          tenderId: id, step: dto.step, action: 'CORRECTED', field: c.field, reason: dto.reason.trim(), byUserId: user.id,
          oldValue: jsonValue(c.oldValue instanceof Date ? c.oldValue.toISOString() : c.oldValue),
          newValue: jsonValue(c.newValue),
        })),
      }),
    ]);
    await this.log(id, user.id, 'STEP_CORRECTED', { step: dto.step, fields: plan.map((c) => c.field), reason: dto.reason });
  }

  /** Refuses a step whose date hasn't come yet (see dateGate). */
  private checkDate(step: 'tecResult' | 'result', t: { tecDateTime: Date | null; bidEndDate: Date | null }) {
    const blocked = dateGate(step, t, new Date(), { dateTime: fmtIst, date: fmtIstDate, startOfDay: startOfIstDay });
    if (blocked) throw new ConflictException(blocked);
  }

  /** Everyone who has done a step on the tender, so it stays visible to them afterwards. */
  private async actorIds(tenderId: string): Promise<string[]> {
    const rows = await this.prisma.activityLog.findMany({
      where: { tenderId }, select: { userId: true }, distinct: ['userId'],
    });
    return rows.map((r) => r.userId);
  }

  private async setStatus(t: Tender, to: TenderStatus, user: AuthUser) {
    await this.prisma.tender.update({ where: { id: t.id }, data: { status: to } });
    await this.syncStep(t.id);
    await this.log(t.id, user.id, 'STATUS_CHANGED', { from: t.status, to });
  }

  /**
   * Keeps the 14-step fields (currentStep, state, reasons) in line with the status while the
   * old screens are still in use. Phase 3 moves the screens onto the 14 steps directly.
   */
  private async syncStep(id: string) {
    const t = await this.prisma.tender.findUniqueOrThrow({
      where: { id },
      select: {
        status: true, quotedPrice: true, disqualifyReason: true, appliedAt: true,
        techDecisions: { select: { decision: true, reason: true, createdAt: true } },
        bidResults: { select: { bidderName: true, isOurCompany: true, rank: true, finalPrice: true } },
      },
    });
    const m = mapTender(t);
    await this.prisma.tender.update({
      where: { id },
      data: {
        currentStep: m.currentStep, state: m.state, onHold: m.onHold, noBidReason: m.noBidReason, lostReason: m.lostReason,
        ...(m.applied && !t.appliedAt ? { appliedAt: new Date() } : {}),
      },
    });
  }

  /** Tells TEC attendees where and when to go, and reminds them the day before. */
  private async notifyTecAttendees(t: Tender, actor: AuthUser, userIds: string[]) {
    if (!userIds.length) return;
    const when = t.tecDateTime ? fmtIst(t.tecDateTime) : 'date to be confirmed';
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds }, actorId: actor.id, tenderId: t.id,
      type: 'TEC_ATTENDEE', message: `TEC for ${t.bidNo}: ${when} at ${t.tecVenue ?? 'venue to be confirmed'}. Attendees updated.`,
    });
    if (t.tecDateTime) {
      await this.reminders.schedule({
        tenderId: t.id, userIds, date: t.tecDateTime,
        daysBefore: await this.reminders.daysSetting('TEC_REMINDER_DAYS', '1'),
        message: `TEC for ${t.bidNo} is tomorrow at ${t.tecVenue ?? 'the venue'}`,
      });
    }
  }

  private async tecAttendeeIds(tenderId: string): Promise<string[]> {
    const rows = await this.prisma.tecAttendee.findMany({ where: { tenderId }, select: { userId: true } });
    return rows.map((r) => r.userId);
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

/** The tender's owner (older tenders without one fall back to whoever uploaded them). */
function ownerOf(t: { ownerId: string | null; createdById: string }): string {
  return t.ownerId ?? t.createdById;
}

/** A value for a nullable Json column: Prisma needs JsonNull rather than null. Decimals become strings. */
function jsonValue(v: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (v == null) return Prisma.JsonNull;
  if (typeof v === 'object' && v !== null && 'toFixed' in v) return String(v); // Prisma.Decimal
  return v as Prisma.InputJsonValue;
}
