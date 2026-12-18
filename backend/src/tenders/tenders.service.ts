import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DocumentType, Prisma, TenderState } from '@prisma/client';
import { AuthUser } from '../auth/guards';
import { P } from '../auth/permissions';
import { daysLeft, isAtRisk, urgency } from '../common/calc';
import { fmtIst, fmtIstDate, startOfIstDay } from '../common/ist';
import { ALLOWED_MIME, MAX_FILE_BYTES, UPLOAD_RULES, canViewDocument, stageOf } from '../documents/document-rules';
import { assertCanDownload } from '../documents/download';
import { hasEntryPassId } from '../records/doc-rules';
import { contentMatches, isPdf, markDuplicates, sha256 } from '../documents/file-checks';
import { ExtractionService } from '../documents/extraction.service';
import { parseSpecs, SPEC_FIELDS, standardSpecs } from '../documents/spec-parser';
import { specText } from '../documents/spec-reader';
import { StorageService } from '../documents/documents.module';
import { factsOf, FlowService, ownerOf } from '../flow/flow.service';
import { redactTender } from '../flow/redact';
import { nextAction, STEPS, stepStatus } from '../flow/steps';
import { NotificationsService } from '../notifications/notifications.module';
import { CalendarSyncService } from '../integrations/integrations.module';
import { driveFolderId, GoogleDriveClient } from '../integrations/google-drive';
import { guessBidTitle } from '../documents/bid-titles';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.module';
import { CorrectDto, UpdateBidFieldsDto } from './dto';
import { canSeeTender, visibilityWhere } from './visibility';
import { DATE_FIELDS, planCorrection } from './corrections';

const FMT = { dateTime: fmtIst, date: fmtIstDate, startOfDay: startOfIstDay };

/** What the step rules need from a tender, loaded alongside it. */
const FLOW_INCLUDE = {
  coWorkers: { select: { userId: true, user: { select: { id: true, name: true } } } },
  techAssignee: { select: { id: true, name: true } },
  tecAttendees: { select: { userId: true, side: true } },
  prebidAttendees: { select: { userId: true } },
  competitors: { select: { competitorId: true, competitor: { select: { isOurCompany: true } } } },
} satisfies Prisma.TenderInclude;

/**
 * Tenders: reading (lists, the tender page), documents, step 1 upload, owner, and Admin corrections.
 * The steps themselves (2–10) are in flow/flow.service.ts.
 */
@Injectable()
export class TendersService {
  private readonly logger = new Logger('Tenders');
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private extraction: ExtractionService,
    private notifications: NotificationsService,
    private calendar: CalendarSyncService,
    private flow: FlowService,
  ) {}

  // ───────────────────────── Reading ─────────────────────────

  /** The Bids board and list: each tender with its step, next action and urgency. */
  async list(user: AuthUser, filter: { state?: TenderState; step?: number } = {}) {
    const rows = await this.prisma.tender.findMany({
      where: {
        AND: [
          filter.state ? { state: filter.state } : {},
          filter.step ? { currentStep: filter.step } : {},
          visibilityWhere(user),
        ],
      },
      orderBy: [{ bidEndDate: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, bidEndDate: true, emdAmount: true,
        reverseAuction: true, organisation: true, appliedAt: true, prebidDateTime: true, prebidVenue: true,
        currentStep: true, state: true, onHold: true, tecDateTime: true, tecVenue: true, projectManagerId: true,
        prebidHeld: true, prebidAttending: true, qualified: true, tecOtherSales: true, tecOtherTech: true,
        quotedPrice: true, costPrice: true, noBidReason: true, lostReason: true, createdAt: true, updatedAt: true,
        noBidCategory: true, lossCategory: true,
        owner: { select: { id: true, name: true } },
        techAssignee: { select: { id: true, name: true } },
        coWorkers: FLOW_INCLUDE.coWorkers, // Bids list: owner-or-co-worker filter and stacked avatars
        // For the Evaluation list (brief v2 mockup 03): open queries, a pending representation or matching offer, an order
        queries: { where: { repliedAt: null }, select: { replyDue: true } },
        representation: { select: { outcome: true, deadline: true } },
        matchingOffer: { select: { decision: true, respondBy: true } },
        supplyOrder: { select: { id: true } },
        tecAttendees: FLOW_INCLUDE.tecAttendees,
        prebidAttendees: FLOW_INCLUDE.prebidAttendees,
        competitors: { select: { competitorId: true, rank: true, competitor: { select: { isOurCompany: true } } } },
        stepLogs: { where: { action: 'DONE' }, orderBy: { at: 'desc' }, take: 1, select: { at: true } },
      },
    });
    const now = new Date();
    const prices = user.permissions.includes(P.finalPrices.view);
    return rows.map(({ tecAttendees, prebidAttendees: _p, competitors, stepLogs, queries, representation, matchingOffer, supplyOrder, ...r }) => {
      const facts = factsOf({ ...r, tecAttendees, competitors } as unknown as Parameters<typeof factsOf>[0]);
      const days = r.state === 'OPEN' && r.currentStep <= 9 ? daysLeft(r.bidEndDate, now) : null;
      const ourRank = competitors.find((c) => c.competitor.isOurCompany)?.rank ?? null;
      return redactTender({
        ...r,
        tecAttendees,
        tec: { pm: !!r.projectManagerId, sales: facts.salesAttendees, tech: facts.techAttendees },
        competitorCount: facts.competitors,
        ourRank: prices ? ourRank : null,
        atStepSince: stepLogs[0]?.at ?? r.createdAt, // when the tender reached its current step
        openQueries: queries.length,
        nextReplyDue: queries.map((q) => q.replyDue).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
        representationPending: representation?.outcome === 'PENDING',
        matchingPending: !!matchingOffer && !matchingOffer.decision,
        hasOrder: !!supplyOrder,
        daysLeft: days,
        urgency: urgency(days),
        atRisk: isAtRisk(r, now),
        next: nextAction(facts, now, FMT),
      }, user.permissions, user.id);
    });
  }

  /** Counts for the menu badges and board columns: open tenders per step, and closed per state. */
  async counts(user: AuthUser) {
    const [steps, states] = await Promise.all([
      this.prisma.tender.groupBy({ by: ['currentStep'], where: { AND: [{ state: { in: ['OPEN', 'WON', 'WON_MATCHED'] } }, visibilityWhere(user)] }, _count: true }),
      this.prisma.tender.groupBy({ by: ['state'], where: visibilityWhere(user), _count: true }),
    ]);
    return {
      byStep: Object.fromEntries(steps.map((r) => [r.currentStep, r._count])),
      byState: Object.fromEntries(states.map((r) => [r.state, r._count])),
    };
  }

  /** The tender page: everything the user's role may see, with each step's status and who did it. */
  async get(id: string, user: AuthUser) {
    const tender = await this.prisma.tender.findUnique({
      where: { id },
      include: {
        documents: { orderBy: { uploadedAt: 'desc' }, include: { uploadedBy: { select: { name: true } } } },
        techDecisions: { orderBy: { createdAt: 'desc' }, include: { decidedBy: { select: { name: true } } } },
        specRequirements: { orderBy: { position: 'asc' } },
        prebidAttendees: { include: { user: { select: { id: true, name: true } } } },
        bomItems: true,
        tecAttendees: { include: { user: { select: { id: true, name: true } } } },
        coWorkers: { select: { userId: true, user: { select: { id: true, name: true } } } },
        techAssignee: { select: { id: true, name: true } },
        projectManager: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
        customer: { include: { contacts: true } },
        competitors: { include: { competitor: { select: { id: true, name: true, isOurCompany: true, type: true } } } },
        calendarEvents: { where: { status: 'SCHEDULED' }, orderBy: { start: 'asc' } },
        items: { orderBy: { position: 'asc' } },
        corrigenda: { orderBy: { issuedOn: 'desc' } },
        queries: { orderBy: { receivedAt: 'desc' } },
        raResult: true,
        matchingOffer: true,
        representation: true,
        supplyOrder: {
          select: {
            epbg: { select: { id: true } },
            id: true, orderNo: true, orderDate: true, daysToDeliver: true, deliverBy: true, dispatchBy: true, deliveryCity: true, deliveryState: true,
            stage: true, erpBomName: true, atp: { select: { at: true, location: true, completedAt: true } }, payments: { select: { receivedOn: true } },
            delivery: { select: { doneAt: true } },
          },
        },
        activityLogs: { orderBy: { createdAt: 'desc' }, take: 30, include: { user: { select: { name: true } } } },
        stepLogs: { orderBy: { at: 'desc' }, include: { byUser: { select: { name: true } } } },
      },
    });
    if (!tender) throw new NotFoundException();
    if (!canSeeTender(accessFacts(tender, await this.actorIds(id)), user)) throw new NotFoundException(); // same as "doesn't exist"

    const can = (perm: string) => user.permissions.includes(perm);
    const facts = factsOf(tender);
    const now = new Date();
    // Who did each step and when (latest first); corrections with old and new values are Admin only
    const doneBy = new Map<number, { by: string; at: Date; outcome: unknown }>();
    for (const l of tender.stepLogs) {
      if (l.action === 'DONE' && !doneBy.has(l.step)) doneBy.set(l.step, { by: l.byUser.name, at: l.at, outcome: l.newValue });
    }
    const days = tender.state === 'OPEN' && tender.currentStep <= 9 ? daysLeft(tender.bidEndDate, now) : null;
    // Competitors sorted by rank, then name; "us" flagged for the UI
    const competitors = [...tender.competitors]
      .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.competitor.name.localeCompare(b.competitor.name))
      .map((c) => ({ ...c, isUs: c.competitor.isOurCompany }));
    // Gate passes: is each TEC attendee's ID (Aadhaar or company ID) on file? Only the yes/no, never the document
    const idDocs = tender.tecAttendees.length
      ? await this.prisma.employeeDocument.findMany({ where: { userId: { in: tender.tecAttendees.map((a) => a.user.id) } }, select: { userId: true, type: true, validUntil: true } })
      : [];
    const entryPass = Object.fromEntries(tender.tecAttendees.map((a) => [a.user.id, hasEntryPassId(idDocs.filter((d) => d.userId === a.user.id), now) ? 'ON_FILE' : 'MISSING']));

    // Whether each half of the TEC team is in: sent as yes/no, so a Tech user (who can't see the Sales
    // attendees) still sees that Sales has done its part
    const tecSides = {
      sales: !!tender.tecDateTime && !!tender.projectManagerId && (tender.tecAttendees.some((a) => a.side === 'SALES') || tender.tecOtherSales.length > 0),
      tech: tender.tecAttendees.some((a) => a.side === 'TECH') || tender.tecOtherTech.length > 0,
    };
    return redactTender({
      ...tender,
      tecSides,
      entryPass,
      competitors,
      documents: markDuplicates(tender.documents)
        .filter((d) => canViewDocument(d.type, user.permissions))
        .map(({ fileUrl: _key, sha256: _hash, ...d }) => d),
      stepLogs: user.permissions.includes(P.actCorrect.view) ? tender.stepLogs.filter((l) => l.action !== 'DONE') : [],
      activityLogs: can(P.users.view) || can(P.tenders.view) ? tender.activityLogs : [],
      steps: STEPS.map((s) => ({
        ...s,
        status: stepStatus(s.n, facts),
        done: doneBy.get(s.n) ?? null,
      })),
      next: nextAction(facts, now, FMT),
      daysLeft: days,
      urgency: urgency(days),
      atRisk: isAtRisk(tender, now),
    }, user.permissions, user.id);
  }

  // ──────────────── Owner (Admin) ────────────────

  /** Hands the tender to another person (the "Change owner" switch, on bids the user can see). */
  async setOwner(id: string, user: AuthUser, ownerId: string) {
    const t = await this.loadVisible(id, user);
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

  /** Co-workers get the same access as the owner, within their own role. */
  async setCoWorkers(id: string, user: AuthUser, userIds: string[]) {
    const t = await this.loadVisible(id, user);
    const ids = [...new Set(userIds)].filter((u) => u !== (t.ownerId ?? t.createdById));
    const people = await this.prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, name: true } });
    if (people.length !== ids.length) throw new BadRequestException('Choose Active Users as Co-Workers');
    const before = t.coWorkers.map((c) => c.userId);
    await this.prisma.$transaction([
      this.prisma.tenderCoWorker.deleteMany({ where: { tenderId: id, userId: { notIn: ids } } }),
      this.prisma.tenderCoWorker.createMany({ data: ids.map((userId) => ({ tenderId: id, userId })), skipDuplicates: true }),
    ]);
    const added = ids.filter((u) => !before.includes(u));
    await this.log(id, user.id, 'CO_WORKERS_CHANGED', { coWorkers: people.map((p) => p.name) });
    if (added.length) {
      await this.notifications.notify({ target: { userIds: added }, actorId: user.id, tenderId: id, type: 'CO_WORKER_ADDED', message: `You were added to the team on bid ${t.bidNo}` });
    }
  }

  /** Tech Manager gives the bid's Tech desk work (feasibility, cost price) to an engineer. */
  async setTechAssignee(id: string, user: AuthUser, userId: string | null) {
    const t = await this.loadVisible(id, user);
    if (userId) {
      const u = await this.prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true } });
      if (!u) throw new BadRequestException('Choose an Active User');
    }
    await this.prisma.tender.update({ where: { id }, data: { techAssigneeId: userId } });
    await this.log(id, user.id, 'TECH_ASSIGNED', { to: userId });
    if (userId && userId !== user.id) {
      await this.notifications.notify({ target: { userIds: [userId] }, actorId: user.id, tenderId: id, type: 'TECH_ASSIGNED', message: `Bid ${t.bidNo} was assigned to you on the Tech desk` });
    }
  }

  /**
   * Bids list: give the selected bids a new owner in one step (when someone leaves), and
   * optionally switch that person off. Only bids this user can see are changed.
   */
  async bulkOwner(user: AuthUser, dto: { ids: string[]; ownerId: string; deactivateUserId?: string }) {
    const owner = await this.prisma.user.findFirst({ where: { id: dto.ownerId, isActive: true } });
    if (!owner) throw new BadRequestException('Choose an active user as the new owner');
    const visible = await this.prisma.tender.findMany({ where: { AND: [{ id: { in: dto.ids } }, visibilityWhere(user)] }, select: { id: true } });
    const ids = visible.map((t) => t.id);
    await this.prisma.tender.updateMany({ where: { id: { in: ids } }, data: { ownerId: dto.ownerId } });
    await this.prisma.activityLog.createMany({ data: ids.map((tenderId) => ({ tenderId, userId: user.id, action: 'OWNER_CHANGED', details: { to: dto.ownerId, bulk: true } })) });
    let deactivated: string | null = null;
    if (dto.deactivateUserId) {
      if (!user.permissions.includes(P.users.edit)) throw new ForbiddenException('Switching a user off needs Users & roles Edit');
      if (dto.deactivateUserId === user.id) throw new BadRequestException('You Cannot Switch Yourself Off');
      const gone = await this.prisma.user.update({ where: { id: dto.deactivateUserId }, data: { isActive: false, tokenVersion: { increment: 1 } }, select: { name: true } });
      deactivated = gone.name;
      await this.prisma.permissionLog.create({ data: { actorId: user.id, action: 'USER_ACTIVE', userId: dto.deactivateUserId, userName: gone.name, before: { isActive: true }, after: { isActive: false, bidsMovedTo: owner.name, bids: ids.length } } });
    }
    if (ids.length) {
      await this.notifications.notify({ target: { userIds: [dto.ownerId] }, actorId: user.id, type: 'OWNER_ASSIGNED', message: `You are now the owner of ${ids.length} bid(s)${deactivated ? ` previously with ${deactivated}` : ''}.` });
    }
    return { changed: ids.length, skipped: dto.ids.length - ids.length, deactivated };
  }

  /** Bids list: add one team member to each selected bid (skips bids they own or are already on). */
  async bulkTeam(user: AuthUser, dto: { ids: string[]; userId: string }) {
    const person = await this.prisma.user.findFirst({ where: { id: dto.userId, isActive: true }, select: { id: true, name: true } });
    if (!person) throw new BadRequestException('Choose an Active User');
    const visible = await this.prisma.tender.findMany({
      where: { AND: [{ id: { in: dto.ids } }, visibilityWhere(user)] },
      select: { id: true, ownerId: true, createdById: true, coWorkers: { select: { userId: true } } },
    });
    const ids = visible.filter((t) => (t.ownerId ?? t.createdById) !== person.id && !t.coWorkers.some((c) => c.userId === person.id)).map((t) => t.id);
    await this.prisma.tenderCoWorker.createMany({ data: ids.map((tenderId) => ({ tenderId, userId: person.id })), skipDuplicates: true });
    await this.prisma.activityLog.createMany({ data: ids.map((tenderId) => ({ tenderId, userId: user.id, action: 'CO_WORKERS_CHANGED', details: { added: person.name, bulk: true } })) });
    if (ids.length) {
      await this.notifications.notify({ target: { userIds: [person.id] }, actorId: user.id, type: 'CO_WORKER_ADDED', message: `You were added to the team on ${ids.length} bid(s).` });
    }
    return { added: ids.length, skipped: dto.ids.length - ids.length, name: person.name };
  }

  // ──────────────── Documents: application (step 4 on) and TEC (step 6 on) ────────────────

  /** Upload several documents at once, each with a title (e.g. "Technical bid"). */
  async uploadDocuments(id: string, user: AuthUser, type: DocumentType, files: Express.Multer.File[], titles: string[]) {
    const rule = UPLOAD_RULES[type];
    if (!rule) throw new BadRequestException('These Documents Can’t Be Uploaded Here');
    if (![rule.edit].flat().some((p) => user.permissions.includes(p))) throw new ForbiddenException('You do not have permission for this action');
    const t = await this.loadAtSteps(id, user, rule.steps);
    if (!files?.length) throw new BadRequestException('Choose at Least One File');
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
    if (type === 'PREBID_MOM') await this.flow.prebidMomAdded(id, user);
    const what = { PREBID_MOM: 'pre-bid minutes file', TEC_DOCUMENT: 'TEC Document', CORRIGENDUM: 'corrigendum file', REPRESENTATION_LETTER: 'representation letter' }[type as string] ?? 'application document';
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: user.id, tenderId: id,
      type: 'DOCUMENTS_UPLOADED',
      message: `${saved.length} ${what}${saved.length === 1 ? '' : 's'} uploaded for ${t.bidNo}: ${saved.map((d) => d.title ?? d.fileName).join(', ')}`,
    });
    return saved;
  }

  // ──────────────── Application documents from a Google Drive folder (step 4 on) ────────────────

  private driveBusy = new Set<string>();

  /** Save (or clear) the Drive folder link, then fetch its PDFs straight away. */
  async setAppDrive(id: string, user: AuthUser, url: string) {
    const rule = UPLOAD_RULES.BID_SUBMISSION!;
    if (![rule.edit].flat().some((p) => user.permissions.includes(p))) throw new ForbiddenException('You do not have permission for this action');
    await this.loadAtSteps(id, user, rule.steps);
    const link = url.trim();
    if (!link) {
      await this.prisma.tender.update({ where: { id }, data: { appDriveUrl: null, appDriveFolderId: null, appDriveById: null, appDriveError: null } });
      return { linked: false };
    }
    const folderId = driveFolderId(link);
    if (!folderId) throw new BadRequestException('Paste a Google Drive folder link, e.g. https://drive.google.com/drive/folders/…');
    const drive = GoogleDriveClient.fromEnv();
    if (!drive) throw new BadRequestException('Google Drive isn’t set up on the server yet. Ask Admin to add the Google service account.');
    let name: string;
    try { name = await drive.folderName(folderId); } catch (e) { throw new BadRequestException((e as Error).message); }
    await this.prisma.tender.update({ where: { id }, data: { appDriveUrl: link, appDriveFolderId: folderId, appDriveById: user.id, appDriveError: null } });
    await this.log(id, user.id, 'DRIVE_FOLDER_LINKED', { folder: name });
    const added = await this.syncAppDrive(id);
    return { linked: true, folder: name, added };
  }

  /** "Fetch now" from the dashboard. */
  async fetchAppDrive(id: string, user: AuthUser) {
    await this.loadAtSteps(id, user, UPLOAD_RULES.BID_SUBMISSION!.steps);
    return { added: await this.syncAppDrive(id, true) };
  }

  /**
   * Copies new PDFs from the folder into the application documents. A file is fetched once
   * (by its Drive id); the same file content already on the bid is skipped. Returns how many were added.
   */
  async syncAppDrive(id: string, throwOnError = false): Promise<number> {
    if (this.driveBusy.has(id)) return 0;
    this.driveBusy.add(id);
    try {
      const t = await this.prisma.tender.findUnique({ where: { id }, select: { id: true, bidNo: true, state: true, currentStep: true, appDriveFolderId: true, appDriveById: true, ownerId: true, createdById: true } });
      if (!t?.appDriveFolderId || !t.appDriveById) return 0;
      const rule = UPLOAD_RULES.BID_SUBMISSION!;
      if (t.state !== 'OPEN' || !rule.steps.includes(t.currentStep)) return 0;
      const drive = GoogleDriveClient.fromEnv();
      if (!drive) return 0;
      try {
        const files = await drive.listPdfs(t.appDriveFolderId);
        const have = await this.prisma.tenderDocument.findMany({ where: { tenderId: id }, select: { driveFileId: true, sha256: true } });
        const seen = new Set(have.map((d: { driveFileId: string | null }) => d.driveFileId).filter(Boolean));
        const hashes = new Set(have.filter((d: { sha256: string | null }) => d.sha256).map((d: { sha256: string | null }) => d.sha256));
        const saved: string[] = [];
        const skipped: string[] = [];
        for (const f of files) {
          if (seen.has(f.id)) continue;
          if (f.size != null && f.size > MAX_FILE_BYTES) { skipped.push(`${f.name} (over 25 MB)`); continue; }
          const buffer = await drive.download(f.id);
          if (!isPdf(buffer)) { skipped.push(`${f.name} (not a real PDF)`); continue; }
          const hash = sha256(buffer);
          const fileName = /\.pdf$/i.test(f.name) ? f.name : `${f.name}.pdf`;
          if (hashes.has(hash)) {
            // Already on the bid (uploaded by hand): remember the Drive file so it isn't checked again
            await this.prisma.tenderDocument.updateMany({ where: { tenderId: id, sha256: hash, driveFileId: null }, data: { driveFileId: f.id } });
            continue;
          }
          const file = { originalname: fileName, mimetype: 'application/pdf', buffer, size: buffer.length } as Express.Multer.File;
          const key = await this.storage.upload(file, `${rule.folder}/${id}`);
          await this.prisma.tenderDocument.create({
            data: {
              tenderId: id, type: 'BID_SUBMISSION', stage: stageOf('BID_SUBMISSION'), fileName, fileUrl: key, mimeType: 'application/pdf',
              size: buffer.length, sha256: hash, driveFileId: f.id, title: guessBidTitle(fileName), uploadedById: t.appDriveById,
            },
          });
          hashes.add(hash);
          saved.push(fileName);
        }
        await this.prisma.tender.update({
          where: { id },
          data: { appDriveSyncedAt: new Date(), appDriveError: skipped.length ? `Not fetched: ${skipped.join(', ')}` : null },
        });
        if (saved.length) {
          await this.log(id, t.appDriveById, 'DOCUMENTS_UPLOADED', { type: 'BID_SUBMISSION', files: saved, from: 'Google Drive' });
          await this.notifications.notify({
            target: { roles: ['Admin'], userIds: [ownerOf(t)] }, actorId: t.appDriveById, tenderId: id, type: 'DOCUMENTS_UPLOADED',
            message: `${saved.length} application document${saved.length === 1 ? '' : 's'} fetched from Google Drive for ${t.bidNo}: ${saved.join(', ')}`,
          });
        }
        return saved.length;
      } catch (e) {
        const msg = (e as Error).message;
        await this.prisma.tender.update({ where: { id }, data: { appDriveError: msg, appDriveSyncedAt: new Date() } });
        if (throwOnError) throw new BadRequestException(msg);
        return 0;
      }
    } finally {
      this.driveBusy.delete(id);
    }
  }

  /** Every 10 minutes: fetch new PDFs for open bids that have a Drive folder linked. */
  @Cron('*/10 * * * *')
  async syncAllAppDrives() {
    if (!GoogleDriveClient.fromEnv()) return;
    const rows = await this.prisma.tender.findMany({
      where: { appDriveFolderId: { not: null }, state: 'OPEN', currentStep: { in: UPLOAD_RULES.BID_SUBMISSION!.steps } },
      select: { id: true },
    });
    for (const r of rows) await this.syncAppDrive(r.id).catch((e) => this.logger.warn(`Drive fetch ${r.id}: ${(e as Error).message}`));
  }

  /** A 5-minute link to open a document, for anyone who can see the tender and that document's module. */
  async documentLink(id: string, docId: string, user: AuthUser, download = false) {
    await this.loadVisible(id, user);
    const doc = await this.prisma.tenderDocument.findFirst({ where: { id: docId, tenderId: id } });
    if (!doc || !canViewDocument(doc.type, user.permissions)) throw new NotFoundException();
    assertCanDownload(user, download);
    return { url: await this.storage.signedUrl(doc.fileUrl, doc.fileName, download) };
  }

  /**
   * Admin only: delete a bid for good, with everything on it (steps, items, competitors, supply order,
   * notifications) and its stored files. Used to clear test bids. Cannot be undone.
   */
  async deleteTender(id: string, user: AuthUser) {
    if (user.realRole !== 'Admin' || user.viewAs) throw new ForbiddenException('Only Admin Can Delete a Bid');
    const t = await this.prisma.tender.findUnique({ where: { id }, select: { id: true, bidNo: true, customerName: true, documents: { select: { fileUrl: true } } } });
    if (!t) throw new NotFoundException();
    await this.prisma.tender.delete({ where: { id } }); // every related row cascades
    let files = 0;
    for (const d of t.documents) {
      await this.storage.remove(d.fileUrl).then(() => files++).catch(() => {}); // the record is gone either way
    }
    this.logger.warn(`Bid ${t.bidNo} (${id}) deleted permanently by ${user.name}, ${files} file(s) removed`);
    // Kept with no bid attached, so it survives the delete; Admin sees it in Settings → Deleted bids
    await this.prisma.activityLog.create({
      data: { tenderId: null, userId: user.id, action: 'BID_DELETED', details: { bidNo: t.bidNo, customerName: t.customerName, files } },
    }).catch((e) => this.logger.error(`Could not record the delete of ${t.bidNo}: ${(e as Error).message}`));
    return { id, bidNo: t.bidNo, files };
  }

  /** Admin only: bids deleted for good, newest first. */
  async deletedBids(user: AuthUser) {
    if (user.realRole !== 'Admin' || user.viewAs) throw new ForbiddenException('Only Admin Can See Deleted Bids');
    const rows = await this.prisma.activityLog.findMany({
      where: { action: 'BID_DELETED', tenderId: null }, orderBy: { createdAt: 'desc' }, take: 500,
      select: { id: true, createdAt: true, details: true, user: { select: { name: true } } },
    });
    return rows.map((r) => {
      const d = (r.details ?? {}) as { bidNo?: string; customerName?: string | null; files?: number };
      return { id: r.id, at: r.createdAt, by: r.user.name, bidNo: d.bidNo ?? '', customerName: d.customerName ?? null, files: d.files ?? 0 };
    });
  }

  /** Remove a wrongly uploaded application or TEC document while those steps are still open. */
  async deleteDocument(id: string, docId: string, user: AuthUser) {
    const doc = await this.prisma.tenderDocument.findFirst({ where: { id: docId, tenderId: id } });
    const rule = doc ? UPLOAD_RULES[doc.type] : undefined;
    if (!doc || !rule) throw new NotFoundException();
    if (![rule.edit].flat().some((p) => user.permissions.includes(p))) throw new ForbiddenException('You do not have permission for this action');
    await this.loadAtSteps(id, user, rule.steps);
    await this.prisma.tenderDocument.delete({ where: { id: docId } });
    await this.storage.remove(doc.fileUrl).catch(() => {}); // the record is gone either way
    await this.log(id, user.id, 'DOCUMENT_REMOVED', { fileName: doc.fileName, title: doc.title });
    return { id: docId };
  }

  // ──────────────── Step 1 · Sales: upload + extract ────────────────

  async createFromUpload(user: AuthUser, bidDoc: Express.Multer.File, techSpec: Express.Multer.File) {
    if (!bidDoc || !techSpec) throw new BadRequestException('Both the bid document and tech specification are required');

    // Checked by content, not just the name: a renamed Word file or picture is refused
    if (!isPdf(bidDoc.buffer)) throw new BadRequestException(`${bidDoc.originalname} is not a PDF. The bid document must be the PDF from GeM.`);
    if (!isPdf(techSpec.buffer)) throw new BadRequestException(`${techSpec.originalname} is not a PDF. The tech specification must be a PDF.`);
    const [bidHash, specHash] = [sha256(bidDoc.buffer), sha256(techSpec.buffer)];
    if (bidHash === specHash) throw new BadRequestException('The same file was chosen for the bid document and the tech specification.');
    const { fields, missing, rawText } = await this.extraction.extract(bidDoc.buffer);
    const existing = fields.bidNo ? await this.prisma.tender.findUnique({ where: { bidNo: fields.bidNo }, select: { id: true } }) : null;
    if (existing) {
      // Refused with a link to the bid that's already there (brief v2)
      throw new ConflictException({ statusCode: 409, message: `Bid ${fields.bidNo} is already in the dashboard.`, existingId: existing.id });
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
        currentStep: 1,
        state: 'OPEN',
        documents: {
          create: [
            { type: 'BID_DOCUMENT', stage: 'BID', fileName: bidDoc.originalname, fileUrl: bidKey, uploadedById: user.id,
              mimeType: 'application/pdf', size: bidDoc.size, sha256: bidHash },
            { type: 'TECH_SPEC', stage: 'BID', fileName: techSpec.originalname, fileUrl: specKey, uploadedById: user.id,
              mimeType: 'application/pdf', size: techSpec.size, sha256: specHash },
          ],
        },
      },
    });
    await this.log(tender.id, user.id, 'CREATED', { missing });
    // Standard specs (range, flight time, payload…) are read after the upload returns: OCR of a
    // scanned spec takes a minute or so. The bid page shows "Reading…" until it's done.
    this.queueSpecs(tender.id, techSpec.buffer);
    return { tender: { ...tender, rawExtractedText: undefined, specsStatus: 'READING' }, missing }; // UI shows the check form with missing fields highlighted
  }

  // ──────────────── Standard specs from the tech specification ────────────────

  /** One spec read at a time: OCR is heavy on this PC's CPU. */
  private specQueue: Promise<void> = Promise.resolve();

  /** A restart (e.g. a deploy) stops any reading in progress: mark those bids so the re-read button shows. */
  async onModuleInit() {
    const r = await this.prisma.tender.updateMany({ where: { specsStatus: 'READING' }, data: { specsStatus: 'FAILED' } }).catch(() => ({ count: 0 }));
    if (r.count) this.logger.warn(`${r.count} bid(s) were still reading their specs at restart; marked to read again`);
  }

  private queueSpecs(id: string, pdf: Buffer) {
    void this.prisma.tender.update({ where: { id }, data: { specsStatus: 'READING' } }).catch(() => undefined);
    this.specQueue = this.specQueue.then(() => this.readSpecs(id, pdf));
  }

  private async readSpecs(id: string, pdf: Buffer) {
    try {
      const { text, ocr } = await specText(pdf);
      const found = standardSpecs(parseSpecs(text));
      const t = await this.prisma.tender.findUnique({ where: { id }, select: { specs: true } });
      if (!t) return;
      // Values Sales already typed in stay; only empty ones are filled from the new reading
      const kept = (t.specs ?? {}) as Record<string, unknown>;
      const edited = kept.edited === true;
      const specs = edited ? { ...found, ...kept } : { ...found };
      const any = Object.keys(found).length > 0;
      await this.prisma.tender.update({
        where: { id },
        data: { specs: specs as Prisma.InputJsonValue, specsStatus: any ? 'DONE' : 'NONE' },
      });
      this.logger.log(`Specs for ${id}: ${Object.keys(found).length} found (${ocr ? 'OCR' : 'text'})`);
    } catch (e) {
      this.logger.warn(`Could not read the specs for ${id}: ${(e as Error).message}`);
      await this.prisma.tender.update({ where: { id }, data: { specsStatus: 'FAILED' } }).catch(() => undefined);
    }
  }

  private assertSpecsAccess(user: AuthUser) {
    if (![P.bidUpload.view, P.techReview.view].some((p) => user.permissions.includes(p))) {
      throw new ForbiddenException('You do not have permission for this action');
    }
  }

  /** Read the specs again from the tech specification (values Sales typed in are kept). */
  async rereadSpecs(id: string, user: AuthUser) {
    this.assertSpecsAccess(user);
    await this.loadVisible(id, user);
    const doc = await this.prisma.tenderDocument.findFirst({ where: { tenderId: id, type: 'TECH_SPEC' }, orderBy: { uploadedAt: 'desc' } });
    if (!doc) throw new BadRequestException('This Bid Has No Tech Specification');
    this.queueSpecs(id, await this.storage.read(doc.fileUrl));
    return { specsStatus: 'READING' };
  }

  /** Sales (or Tech) corrects the standard specs. Empty values are removed. */
  async updateSpecs(id: string, user: AuthUser, input: Record<string, unknown>) {
    this.assertSpecsAccess(user);
    const t = await this.loadVisible(id, user);
    if (t.state === 'NO_BID' || t.state === 'CANCELLED') throw new ConflictException('This tender is closed. Reopen it to change anything.');
    const specs: Record<string, unknown> = { edited: true };
    for (const { key } of SPEC_FIELDS) {
      const v = input?.[key] as { value?: unknown; bound?: unknown } | null | undefined;
      if (v == null || v.value == null || v.value === '') continue;
      const value = Number(v.value);
      if (typeof value === 'number' && !Number.isFinite(value)) throw new BadRequestException(`${key} must be a number`);
      specs[key] = { value, ...(v.bound === '≥' || v.bound === '≤' ? { bound: v.bound } : {}) };
    }
    await this.prisma.tender.update({ where: { id }, data: { specs: specs as Prisma.InputJsonValue, specsStatus: 'DONE' } });
    await this.log(id, user.id, 'SPECS_UPDATED', specs);
    return { specs, specsStatus: 'DONE' };
  }

  /** Step 1: Sales checks and fixes what was read from the PDF, before sending it to Tech. */
  async updateDraft(id: string, user: AuthUser, dto: UpdateBidFieldsDto) {
    const t = await this.loadVisible(id, user);
    if (t.state !== 'OPEN' || t.currentStep !== 1) {
      throw new ConflictException('This bid has already been sent to Tech. Admin can correct it from the tender page.');
    }
    if (dto.bidNo) {
      const other = await this.prisma.tender.findUnique({ where: { bidNo: dto.bidNo } });
      if (other && other.id !== id) throw new ConflictException({ statusCode: 409, message: `Bid ${dto.bidNo} is already in the dashboard.`, existingId: other.id });
    }
    // "No pre-bid" on the check form records step 5 as no pre-bid (and clears its date and place)
    const { noPrebid, ...fields } = dto;
    const prebid = noPrebid === true ? { prebidHeld: false, prebidAttending: null, prebidDateTime: null, prebidVenue: null }
      : noPrebid === false && t.prebidHeld === false ? { prebidHeld: null } : {};
    const tender = await this.prisma.tender.update({ where: { id }, data: { ...fields, ...prebid } });
    await this.log(id, user.id, 'FIELDS_UPDATED', dto);
    return { ...tender, rawExtractedText: undefined };
  }

  // ──────────────── Admin: correct a finished step (audit A16) ────────────────

  /** Changes values on a finished step, with a reason; every change is kept in TenderStepLog. */
  async correct(id: string, user: AuthUser, dto: CorrectDto) {
    if (!user.permissions.includes(P.actCorrect.view)) throw new ForbiddenException('Correcting a finished step needs the "Correct a finished step" permission');
    const t = await this.prisma.tender.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    const changes: Record<string, unknown> = Object.fromEntries(Object.entries(dto.changes ?? {}).filter(([, v]) => v !== undefined));
    // Bid details: "No pre-bid meeting" ticked or unticked
    const noPrebid = changes.noPrebid as boolean | undefined;
    delete changes.noPrebid;
    if (noPrebid === true) Object.assign(changes, { prebidHeld: false, prebidDateTime: null, prebidVenue: null });
    if (noPrebid === true && dto.step === 5) changes.prebidSkipReason = null;
    if (noPrebid === false && t.prebidHeld === false) changes.prebidHeld = null;
    // A pre-bid date or place entered on a bid marked "no pre-bid": the pre-bid is on again
    if (noPrebid !== true && t.prebidHeld === false && (changes.prebidDateTime || changes.prebidVenue)) changes.prebidHeld = null;
    let plan: ReturnType<typeof planCorrection>;
    try {
      plan = planCorrection(dto.step, {
        currentStep: t.currentStep, state: t.state, prebidRecorded: t.prebidHeld != null || t.prebidAttending != null,
      }, changes, t as unknown as Record<string, unknown>);
    } catch (msg) {
      throw new BadRequestException(String(msg));
    }
    if (!plan.length) throw new BadRequestException('Nothing Changed');
    if (changes.bidNo && changes.bidNo !== t.bidNo && (await this.prisma.tender.findUnique({ where: { bidNo: changes.bidNo as string } }))) {
      throw new ConflictException(`A tender with Bid No ${changes.bidNo} already exists`);
    }

    const data: Record<string, unknown> = {};
    for (const { field, newValue } of plan) data[field] = DATE_FIELDS.includes(field) && newValue ? new Date(newValue as string) : newValue;
    if (noPrebid === true) data.prebidAttending = null;
    await this.prisma.$transaction([
      this.prisma.tender.update({ where: { id }, data: data as Prisma.TenderUpdateInput }),
      this.prisma.tenderStepLog.createMany({
        data: plan.map((c) => ({
          tenderId: id, step: dto.step, action: 'CORRECTED', field: c.field, reason: dto.reason.trim(), byUserId: user.id,
          oldValue: jsonValue(c.oldValue instanceof Date ? c.oldValue.toISOString() : c.oldValue),
          newValue: jsonValue(c.newValue),
        })),
      }),
    ]);
    // Keep the TEC on the calendar in line with a corrected date or place
    if ('tecDateTime' in data || 'tecDateTo' in data || 'tecVenue' in data) {
      await this.prisma.calendarEvent.updateMany({
        where: { tenderId: id, kind: 'TEC', status: 'SCHEDULED' },
        data: { ...(data.tecDateTime ? { start: data.tecDateTime as Date } : {}), ...(data.tecDateTo ? { end: new Date((data.tecDateTo as Date).getTime() + 86_400_000) } : {}), ...('tecVenue' in data ? { location: data.tecVenue as string } : {}) },
      });
      await this.calendar.syncTender(id);
    }
    await this.log(id, user.id, 'STEP_CORRECTED', { step: dto.step, fields: plan.map((c) => c.field), reason: dto.reason });
  }

  // ───────────────────────── helpers ─────────────────────────

  /** The tender if it exists and this user may see it; otherwise "not found". */
  async loadVisible(id: string, user: AuthUser) {
    const t = await this.prisma.tender.findUnique({ where: { id }, include: FLOW_INCLUDE });
    if (!t) throw new NotFoundException();
    if (!canSeeTender(accessFacts(t, await this.actorIds(id)), user)) throw new NotFoundException();
    return t;
  }

  /** Visible, open (or won) and at one of these steps. */
  private async loadAtSteps(id: string, user: AuthUser, steps: number[]) {
    const t = await this.loadVisible(id, user);
    if (t.state !== 'OPEN' || !steps.includes(t.currentStep)) {
      throw new ConflictException(`These documents can be changed from ${STEPS[steps[0]! - 1]!.title} to ${STEPS[steps[steps.length - 1]! - 1]!.title} only. The page has been refreshed.`);
    }
    return t;
  }

  /** Everyone who has done a step on the tender, so it stays visible to them afterwards. */
  private async actorIds(tenderId: string): Promise<string[]> {
    const rows = await this.prisma.activityLog.findMany({ where: { tenderId }, select: { userId: true }, distinct: ['userId'] });
    return rows.map((r) => r.userId);
  }

  private log(tenderId: string, userId: string, action: string, details?: unknown) {
    return this.prisma.activityLog.create({
      data: { tenderId, userId, action, details: details as Prisma.InputJsonValue },
    });
  }
}

function accessFacts(
  t: { currentStep: number; state: string; ownerId: string | null; createdById: string; projectManagerId: string | null;
       tecAttendees: { userId: string }[]; prebidAttendees: { userId: string }[]; coWorkers?: { userId: string }[]; techAssigneeId?: string | null },
  actorIds: string[],
) {
  return {
    currentStep: t.currentStep, state: t.state, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
    tecAttendeeIds: t.tecAttendees.map((a) => a.userId), prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId), actorIds,
    coWorkerIds: (t.coWorkers ?? []).map((c) => c.userId), techAssigneeId: t.techAssigneeId ?? null,
  };
}

/** A value for a nullable Json column: Prisma needs JsonNull rather than null. Decimals become strings. */
function jsonValue(v: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (v == null) return Prisma.JsonNull;
  if (typeof v === 'object' && v !== null && 'toFixed' in v) return String(v); // Prisma.Decimal
  return v as Prisma.InputJsonValue;
}
