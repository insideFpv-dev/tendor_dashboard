/**
 * Company documents and employee documents (brief v2, Part C 13 and 16, Part D).
 *
 * Company documents: reusable papers attached to bid applications; expired ones can't be attached;
 * a reminder goes 30 days before expiry.
 * Employee documents: HR and Admin only. Aadhaar is kept masked; files are encrypted before they are
 * stored and only ever served through the API; every upload, view, download and send is logged.
 * Sales can email an attendee's ID to the buyer for a gate pass without opening it.
 */
import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Logger, Module,
  NotFoundException, Param, Patch, Post, Query, Res, ServiceUnavailableException, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Cron } from '@nestjs/schedule';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { RequiredText } from '../common/validation';
import { fmtIstDate } from '../common/ist';
import { ALLOWED_MIME, MAX_FILE_BYTES } from '../documents/document-rules';
import { assertCanDownload } from '../documents/download';
import { DocumentsModule, StorageService } from '../documents/documents.module';
import { contentMatches, sha256 } from '../documents/file-checks';
import { MailService } from '../mail/mail.module';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersModule, RemindersService } from '../reminders/reminders.module';
import { parseOffsets } from '../reminders/reminder-rules';
import { TendersModule } from '../tenders/tenders.module';
import { TendersService } from '../tenders/tenders.service';
import {
  canAttach, COMPANY_DOC_TYPES, decrypt, docStatus, EMPLOYEE_DOC_TYPES, encrypt, encryptionKey, ENTRY_PASS_TYPES, hasEntryPassId, maskAadhaar,
  type CompanyDocType, type EmployeeDocType,
} from './doc-rules';

const FILE_LIMIT = { limits: { fileSize: MAX_FILE_BYTES } };
const emptyToUndefined = Transform(({ value }) => (value === '' || value === null ? undefined : value));

export const COMPANY_DOC_LABEL: Record<CompanyDocType, string> = {
  REGISTRATION: 'Registration', EMD_EXEMPTION: 'EMD exemption', MII: 'MII', QUALITY: 'Quality', OEM: 'OEM',
  FINANCIAL: 'Financial', PAST_PERFORMANCE: 'Past performance', OTHER: 'Other',
};
const EMPLOYEE_DOC_LABEL: Record<EmployeeDocType, string> = { AADHAAR: 'Aadhaar card', COMPANY_ID: 'Company ID card', POLICE_VERIFICATION: 'Police verification' };

export class CompanyDocDto {
  @IsIn(COMPANY_DOC_TYPES) type!: CompanyDocType;
  @RequiredText(200) title!: string;
  @emptyToUndefined @IsOptional() @IsString() @MaxLength(100) number?: string;
  @emptyToUndefined @IsOptional() @IsDateString() validUntil?: string;
  @emptyToUndefined @IsOptional() @IsString() ownerId?: string;
}
/** PATCH: every field optional; "clearValidUntil" removes the date */
export class CompanyDocUpdateDto {
  @emptyToUndefined @IsOptional() @IsIn(COMPANY_DOC_TYPES) type?: CompanyDocType;
  @emptyToUndefined @IsOptional() @RequiredText(200) title?: string;
  @IsOptional() @IsString() @MaxLength(100) number?: string;
  @emptyToUndefined @IsOptional() @IsDateString() validUntil?: string;
  @IsOptional() @IsIn(['true', 'false']) clearValidUntil?: 'true' | 'false';
  @emptyToUndefined @IsOptional() @IsString() ownerId?: string;
}
export class AttachDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsString({ each: true }) ids!: string[];
}
export class EmployeeDocDto {
  @IsString() userId!: string;
  @IsIn(EMPLOYEE_DOC_TYPES) type!: EmployeeDocType;
  @emptyToUndefined @IsOptional() @IsString() @MaxLength(60) number?: string;
  @emptyToUndefined @IsOptional() @IsDateString() validUntil?: string;
}
export class SendIdsDto {
  @emptyToUndefined @IsOptional() @IsString() tenderId?: string;
  @emptyToUndefined @IsOptional() @IsString() supplyOrderId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsString({ each: true }) userIds!: string[];
  @IsEmail({}, { message: 'Enter the buyer’s email address' }) to!: string;
  @emptyToUndefined @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

function checkFile(f: Express.Multer.File | undefined, required: boolean) {
  if (!f) {
    if (required) throw new BadRequestException('Choose the file');
    return;
  }
  if (!ALLOWED_MIME.includes(f.mimetype)) throw new BadRequestException(`${f.originalname}: use PDF, Word, Excel, JPG, PNG or ZIP`);
  if (f.size > MAX_FILE_BYTES) throw new BadRequestException(`${f.originalname} is larger than 25 MB`);
  if (!contentMatches(f.mimetype, f.buffer)) throw new BadRequestException(`${f.originalname} doesn't match its file type`);
}

// ───────────────────────── Company documents ─────────────────────────

@Injectable()
export class CompanyDocsService {
  private readonly logger = new Logger('CompanyDocs');
  constructor(
    private prisma: PrismaService, private storage: StorageService, private tenders: TendersService, private notifications: NotificationsService,
    private reminders: RemindersService,
  ) {}

  async list() {
    const now = new Date();
    const rows = await this.prisma.companyDocument.findMany({
      orderBy: [{ validUntil: 'asc' }, { title: 'asc' }],
      include: { owner: { select: { id: true, name: true } }, _count: { select: { usedIn: true } } },
    });
    return rows.map(({ fileUrl: _k, sha256: _h, _count, ...d }) => ({ ...d, usedInBids: _count.usedIn, ...docStatus(d.validUntil, now) }));
  }

  async create(user: AuthUser, dto: CompanyDocDto, file?: Express.Multer.File) {
    checkFile(file, true);
    const key = await this.storage.upload(file!, 'company-documents');
    const d = await this.prisma.companyDocument.create({
      data: {
        type: dto.type, title: dto.title.trim(), number: dto.number?.trim() || null, validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
        ownerId: dto.ownerId ?? user.id, fileUrl: key, fileName: file!.originalname, mimeType: file!.mimetype, size: file!.size,
        sha256: sha256(file!.buffer), uploadedById: user.id,
      },
    });
    return { id: d.id };
  }

  async update(id: string, user: AuthUser, dto: CompanyDocUpdateDto, file?: Express.Multer.File) {
    const d = await this.prisma.companyDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    checkFile(file, false);
    const validUntil = dto.clearValidUntil === 'true' ? null : dto.validUntil ? new Date(dto.validUntil) : d.validUntil;
    const fileData = file ? {
      fileUrl: await this.storage.upload(file, 'company-documents'), fileName: file.originalname, mimeType: file.mimetype, size: file.size, sha256: sha256(file.buffer),
    } : {};
    await this.prisma.companyDocument.update({
      where: { id },
      data: {
        ...(dto.type ? { type: dto.type } : {}), ...(dto.title ? { title: dto.title.trim() } : {}),
        ...(dto.number !== undefined ? { number: dto.number.trim() || null } : {}), ...(dto.ownerId ? { ownerId: dto.ownerId } : {}),
        validUntil, ...(validUntil?.getTime() !== d.validUntil?.getTime() ? { expiryNotifiedAt: null } : {}), ...fileData,
      },
    });
    if (file) await this.storage.remove(d.fileUrl).catch(() => undefined);
  }

  async remove(id: string) {
    const d = await this.prisma.companyDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    await this.prisma.companyDocument.delete({ where: { id } }); // links to bids go with it
    await this.storage.remove(d.fileUrl).catch(() => undefined);
  }

  async link(id: string, user: AuthUser, download: boolean) {
    const d = await this.prisma.companyDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    assertCanDownload(user, download);
    return { url: await this.storage.signedUrl(d.fileUrl, d.fileName, download) };
  }

  // ── on a bid's application (step 4) ──

  private async openApplication(tenderId: string, user: AuthUser) {
    const t = await this.tenders.loadVisible(tenderId, user);
    if (t.state !== 'OPEN' || t.currentStep < 4 || t.currentStep > 9) {
      throw new ConflictException('Company documents can be attached from Apply on GeM until final bidding');
    }
    return t;
  }

  async forTender(tenderId: string, user: AuthUser) {
    await this.tenders.loadVisible(tenderId, user);
    const now = new Date();
    const rows = await this.prisma.tenderCompanyDocument.findMany({
      where: { tenderId }, orderBy: { attachedAt: 'asc' },
      include: { companyDocument: { select: { id: true, type: true, title: true, number: true, validUntil: true, fileName: true, mimeType: true, size: true } } },
    });
    return rows.map((r) => ({ ...r.companyDocument, attachedAt: r.attachedAt, ...docStatus(r.companyDocument.validUntil, now) }));
  }

  async attach(tenderId: string, user: AuthUser, ids: string[]) {
    const t = await this.openApplication(tenderId, user);
    const docs = await this.prisma.companyDocument.findMany({ where: { id: { in: ids } } });
    if (docs.length !== new Set(ids).size) throw new NotFoundException('Document not found');
    const expired = docs.filter((d) => !canAttach(d.validUntil));
    if (expired.length) throw new BadRequestException(`Expired, can't be attached: ${expired.map((d) => d.title).join(', ')}. Upload the renewed document first.`);
    await this.prisma.tenderCompanyDocument.createMany({ data: docs.map((d) => ({ tenderId, companyDocumentId: d.id, attachedById: user.id })), skipDuplicates: true });
    await this.prisma.activityLog.create({ data: { tenderId, userId: user.id, action: 'COMPANY_DOCS_ATTACHED', details: { bid: t.bidNo, documents: docs.map((d) => d.title) } } });
  }

  async detach(tenderId: string, docId: string, user: AuthUser) {
    await this.openApplication(tenderId, user);
    await this.prisma.tenderCompanyDocument.deleteMany({ where: { tenderId, companyDocumentId: docId } });
  }

  async tenderLink(tenderId: string, docId: string, user: AuthUser, download: boolean) {
    await this.tenders.loadVisible(tenderId, user);
    const r = await this.prisma.tenderCompanyDocument.findUnique({ where: { tenderId_companyDocumentId: { tenderId, companyDocumentId: docId } }, include: { companyDocument: true } });
    if (!r) throw new NotFoundException();
    assertCanDownload(user, download);
    return { url: await this.storage.signedUrl(r.companyDocument.fileUrl, r.companyDocument.fileName, download) };
  }

  /** Every day at 8:30 am IST: documents expiring within 30 days get one reminder (owner, company-document editors, Admin). */
  @Cron('0 3 * * *')
  async remindExpiring() {
    try {
      const now = new Date();
      // How early: the longest offset of the "Company document expires" rule (Settings → Reminders; default 30 days)
      const rule = await this.reminders.rule('COMPANY_DOC_EXPIRY');
      const lead = rule.enabled && rule.offsets.trim() ? Math.max(...parseOffsets(rule.offsets)) : 0;
      const soon = new Date(now.getTime() + Math.max(lead, 30 * 86_400_000));
      const company = rule.enabled ? await this.prisma.companyDocument.findMany({ where: { validUntil: { gte: now, lte: new Date(now.getTime() + lead) }, expiryNotifiedAt: null } }) : [];
      for (const d of company) {
        await this.notifications.notify({
          target: { permissions: [P.companyDocs.edit], userIds: await this.reminders.usersFor(rule.recipients, d.ownerId ? [d.ownerId] : []) }, actorId: 'system', email: true,
          type: 'COMPANY_DOC_EXPIRING', message: `Company document "${d.title}" expires on ${fmtIstDate(d.validUntil!)}. Upload the renewed one before it is needed on a bid.`,
        });
        await this.prisma.companyDocument.update({ where: { id: d.id }, data: { expiryNotifiedAt: now } });
      }
      const employee = await this.prisma.employeeDocument.findMany({ where: { validUntil: { gte: now, lte: soon }, expiryNotifiedAt: null }, include: { user: { select: { name: true } } } });
      for (const d of employee) {
        await this.notifications.notify({
          target: { permissions: [P.employeeDocs.edit] }, actorId: 'system', email: true,
          type: 'EMPLOYEE_DOC_EXPIRING', message: `${EMPLOYEE_DOC_LABEL[d.type as EmployeeDocType] ?? d.type} of ${d.user.name} expires on ${fmtIstDate(d.validUntil!)}.`,
        });
        await this.prisma.employeeDocument.update({ where: { id: d.id }, data: { expiryNotifiedAt: now } });
      }
    } catch (e) {
      this.logger.error(`Expiry reminders failed: ${(e as Error).message}`);
    }
  }
}

// ───────────────────────── Employee documents ─────────────────────────

@Injectable()
export class EmployeeDocsService {
  constructor(
    private prisma: PrismaService, private storage: StorageService, private tenders: TendersService, private mail: MailService,
  ) {}

  private key() {
    const k = encryptionKey();
    if (!k) throw new ServiceUnavailableException('Employee documents are encrypted, but no key is set. Add EMPLOYEE_DOC_KEY to backend/.env (create one with: openssl rand -hex 32) and restart the backend.');
    return k;
  }

  private log(actorId: string, employeeId: string, action: string, extra: { documentId?: string; tenderId?: string; supplyOrderId?: string; detail?: string } = {}) {
    return this.prisma.employeeDocLog.create({ data: { actorId, employeeId, action, ...extra } });
  }

  /** Every document, plus a "Missing" row for each active person without an Aadhaar card. */
  async list() {
    const now = new Date();
    const [docs, users, sends] = await Promise.all([
      this.prisma.employeeDocument.findMany({ orderBy: { createdAt: 'desc' }, include: { user: { select: { id: true, name: true, isActive: true, role: { select: { name: true } } } } } }),
      this.prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      this.prisma.employeeDocLog.groupBy({ by: ['documentId'], where: { action: 'SEND', documentId: { not: null } }, _count: true }),
    ]);
    const sent = new Map(sends.map((s) => [s.documentId, s._count]));
    const rows = docs.map(({ fileUrl: _k, user, ...d }) => ({
      ...d, missing: false, employee: { id: user.id, name: user.name, department: user.role.name, isActive: user.isActive },
      entryPasses: sent.get(d.id) ?? 0, ...docStatus(d.validUntil, now),
    }));
    const withAadhaar = new Set(docs.filter((d) => d.type === 'AADHAAR').map((d) => d.userId));
    const missing = users.filter((u) => !withAadhaar.has(u.id)).map((u) => ({
      id: `missing-${u.id}`, userId: u.id, type: 'AADHAAR', maskedNumber: null, validUntil: null, fileName: null, missing: true,
      employee: { id: u.id, name: u.name, department: u.role.name, isActive: true }, entryPasses: 0, status: 'MISSING', daysLeft: null,
    }));
    return [...rows, ...missing];
  }

  async create(actor: AuthUser, dto: EmployeeDocDto, file?: Express.Multer.File) {
    checkFile(file, true);
    const key = this.key();
    const employee = await this.prisma.user.findUnique({ where: { id: dto.userId }, select: { id: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    let masked: string | null = null;
    if (dto.type === 'AADHAAR') {
      if (!dto.number) throw new BadRequestException('Enter the 12-digit Aadhaar number (only the last 4 digits are kept)');
      masked = maskAadhaar(dto.number);
      if (!masked) throw new BadRequestException('An Aadhaar number has 12 digits and doesn’t start with 0 or 1');
    } else {
      masked = dto.number?.trim() || null;
    }
    const blob = encrypt(file!.buffer, key);
    const fileUrl = await this.storage.uploadBytes(blob, `employee-docs/${dto.userId}`, 'document.enc');
    const d = await this.prisma.employeeDocument.create({
      data: {
        userId: dto.userId, type: dto.type, maskedNumber: masked, validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
        fileUrl, fileName: file!.originalname, mimeType: file!.mimetype, size: file!.size, uploadedById: actor.id,
      },
    });
    await this.log(actor.id, dto.userId, 'UPLOAD', { documentId: d.id, detail: EMPLOYEE_DOC_LABEL[dto.type] });
    return { id: d.id };
  }

  /** Decrypts and sends the file; never through a public link. Logged as a view or a download. */
  async file(id: string, actor: AuthUser, download: boolean, res: Response) {
    const d = await this.prisma.employeeDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    assertCanDownload(actor, download);
    const plain = decrypt(await this.storage.read(d.fileUrl), this.key());
    await this.log(actor.id, d.userId, download ? 'DOWNLOAD' : 'VIEW', { documentId: d.id });
    res.setHeader('Content-Type', d.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${d.fileName.replace(/["\r\n]/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(plain);
  }

  async remove(id: string, actor: AuthUser) {
    const d = await this.prisma.employeeDocument.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    await this.log(actor.id, d.userId, 'DELETE', { detail: `${EMPLOYEE_DOC_LABEL[d.type as EmployeeDocType] ?? d.type} ${d.maskedNumber ?? ''}`.trim() });
    await this.prisma.employeeDocument.delete({ where: { id } });
    await this.storage.remove(d.fileUrl).catch(() => undefined);
  }

  async accessLog() {
    const rows = await this.prisma.employeeDocLog.findMany({ orderBy: { at: 'desc' }, take: 200 });
    const ids = [...new Set(rows.flatMap((r) => [r.actorId, r.employeeId]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map((r) => ({ ...r, actor: names.get(r.actorId) ?? '—', employee: names.get(r.employeeId) ?? '—' }));
  }

  async sentFor(actor: AuthUser, tenderId?: string, supplyOrderId?: string) {
    if (!tenderId === !supplyOrderId) throw new BadRequestException('Give one TEC (bid) or one ATP (supply order)');
    let tid = tenderId;
    if (supplyOrderId) {
      const o = await this.prisma.supplyOrder.findUnique({ where: { id: supplyOrderId }, select: { tenderId: true } });
      if (!o) throw new NotFoundException();
      tid = o.tenderId;
    }
    await this.tenders.loadVisible(tid!, actor);
    const rows = await this.prisma.employeeDocLog.findMany({
      where: { action: 'SEND', ...(supplyOrderId ? { supplyOrderId } : { tenderId, supplyOrderId: null }) },
      orderBy: { at: 'desc' }, select: { employeeId: true, at: true, detail: true },
    });
    // Latest send per person; "to x@y · TEC for …" → x@y
    const latest = new Map<string, { at: Date; to: string | null; times: number }>();
    for (const r of rows) {
      const cur = latest.get(r.employeeId);
      if (cur) { cur.times++; continue; }
      latest.set(r.employeeId, { at: r.at, to: /^to (\S+)/.exec(r.detail ?? '')?.[1] ?? null, times: 1 });
    }
    return [...latest].map(([userId, v]) => ({ userId, ...v }));
  }

  /**
   * Emails attendees' IDs (Aadhaar, else company ID) to the buyer for a gate pass. Allowed for the
   * people of that TEC (tender) or ATP (supply order) only. The sender never sees the files.
   */
  async send(actor: AuthUser, dto: SendIdsDto) {
    if (!dto.tenderId === !dto.supplyOrderId) throw new BadRequestException('Send IDs for one TEC (bid) or one ATP (supply order)');
    let allowed: Set<string>;
    let label: string;
    let tenderId: string;
    if (dto.tenderId) {
      const t = await this.tenders.loadVisible(dto.tenderId, actor);
      allowed = new Set(t.tecAttendees.map((a) => a.userId));
      label = `TEC for ${t.bidNo}`;
      tenderId = t.id;
    } else {
      const o = await this.prisma.supplyOrder.findUnique({ where: { id: dto.supplyOrderId }, include: { atp: true, tender: { select: { id: true, bidNo: true } } } });
      if (!o) throw new NotFoundException();
      await this.tenders.loadVisible(o.tender.id, actor);
      const names = [...(o.atp?.techTeam ?? []), ...(o.atp?.salesTeam ?? [])];
      const users = await this.prisma.user.findMany({ where: { name: { in: names } }, select: { id: true } });
      allowed = new Set(users.map((u) => u.id));
      label = `ATP for ${o.orderNo ?? o.tender.bidNo}`;
      tenderId = o.tender.id;
    }
    const stray = dto.userIds.filter((id) => !allowed.has(id));
    if (stray.length) throw new ForbiddenException('IDs can only be sent for people on this TEC or ATP team');
    if (!this.mail.configured) throw new ServiceUnavailableException('Email isn’t set up on this server (SMTP in backend/.env), so the IDs can’t be sent.');
    const key = this.key();
    const now = new Date();
    const docs = await this.prisma.employeeDocument.findMany({ where: { userId: { in: dto.userIds }, type: { in: ENTRY_PASS_TYPES } }, orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true } } } });
    const chosen = dto.userIds.map((uid) => {
      const mine = docs.filter((d) => d.userId === uid && hasEntryPassId([d], now));
      return mine.find((d) => d.type === 'AADHAAR') ?? mine[0] ?? null;
    });
    const files: { filename: string; content: Buffer; contentType?: string }[] = [];
    for (const d of chosen) {
      if (!d) continue;
      const ext = d.fileName.includes('.') ? d.fileName.slice(d.fileName.lastIndexOf('.')) : '';
      files.push({ filename: `${d.user.name} - ${EMPLOYEE_DOC_LABEL[d.type as EmployeeDocType]}${ext}`, content: decrypt(await this.storage.read(d.fileUrl), key), contentType: d.mimeType ?? undefined });
    }
    if (!files.length) throw new BadRequestException('None of these people has an Aadhaar on file. HR can add them under Employee documents.');
    const names = chosen.filter(Boolean).map((d) => d!.user.name);
    const ok = await this.mail.send(dto.to, `insideFPV: attendee IDs for the ${label}`,
      `Please find attached the identity documents of our attendees for the ${label}:\n${names.map((n) => `• ${n}`).join('\n')}\n${dto.note ? `\n${dto.note}\n` : ''}\nRegards,\ninsideFPV`, files);
    if (!ok) throw new ServiceUnavailableException('The email could not be sent. Check the mail settings and try again.');
    for (const d of chosen) {
      if (d) await this.log(actor.id, d.userId, 'SEND', { documentId: d.id, tenderId, supplyOrderId: dto.supplyOrderId, detail: `to ${dto.to} · ${label}` });
    }
    const missingIds = dto.userIds.filter((_, i) => !chosen[i]);
    const missing = (await this.prisma.user.findMany({ where: { id: { in: missingIds } }, select: { name: true } })).map((u) => u.name);
    await this.prisma.activityLog.create({ data: { tenderId, userId: actor.id, action: 'ENTRY_PASS_IDS_SENT', details: { to: dto.to, people: names, missing } } });
    return { sent: names, missing };
  }
}

// ───────────────────────── Routes ─────────────────────────

@Controller('company-documents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CompanyDocsController {
  constructor(private docs: CompanyDocsService) {}

  @Get()
  @RequirePermissions(P.companyDocs.view)
  list() {
    return this.docs.list();
  }

  @Post()
  @RequirePermissions(P.companyDocs.edit)
  @UseInterceptors(FileInterceptor('file', FILE_LIMIT))
  create(@CurrentUser() u: AuthUser, @Body() dto: CompanyDocDto, @UploadedFile() file?: Express.Multer.File) {
    return this.docs.create(u, dto, file);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions(P.companyDocs.edit)
  @UseInterceptors(FileInterceptor('file', FILE_LIMIT))
  update(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CompanyDocUpdateDto, @UploadedFile() file?: Express.Multer.File) {
    return this.docs.update(id, u, dto, file);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(P.companyDocs.edit)
  remove(@Param('id') id: string) {
    return this.docs.remove(id);
  }

  @Get(':id/link')
  @RequirePermissions(P.companyDocs.view)
  link(@Param('id') id: string, @CurrentUser() u: AuthUser, @Query('download') download?: string) {
    return this.docs.link(id, u, download === '1');
  }
}

/** Company documents on a bid's application (step 4). */
@Controller('tenders/:tenderId/company-documents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TenderCompanyDocsController {
  constructor(private docs: CompanyDocsService) {}

  @Get()
  @RequirePermissions(P.apply.view)
  list(@Param('tenderId') tenderId: string, @CurrentUser() u: AuthUser) {
    return this.docs.forTender(tenderId, u);
  }

  @Post()
  @HttpCode(204)
  @RequirePermissions(P.apply.edit, P.companyDocs.view)
  attach(@Param('tenderId') tenderId: string, @CurrentUser() u: AuthUser, @Body() dto: AttachDto) {
    return this.docs.attach(tenderId, u, dto.ids);
  }

  @Delete(':docId')
  @HttpCode(204)
  @RequirePermissions(P.apply.edit)
  detach(@Param('tenderId') tenderId: string, @Param('docId') docId: string, @CurrentUser() u: AuthUser) {
    return this.docs.detach(tenderId, docId, u);
  }

  @Get(':docId/link')
  @RequirePermissions(P.apply.view)
  link(@Param('tenderId') tenderId: string, @Param('docId') docId: string, @CurrentUser() u: AuthUser, @Query('download') download?: string) {
    return this.docs.tenderLink(tenderId, docId, u, download === '1');
  }
}

@Controller('employee-documents')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class EmployeeDocsController {
  constructor(private docs: EmployeeDocsService) {}

  @Get()
  @RequirePermissions(P.employeeDocs.view)
  list() {
    return this.docs.list();
  }

  @Get('log')
  @RequirePermissions(P.employeeDocs.view)
  log() {
    return this.docs.accessLog();
  }

  @Post()
  @RequirePermissions(P.employeeDocs.edit)
  @UseInterceptors(FileInterceptor('file', FILE_LIMIT))
  create(@CurrentUser() u: AuthUser, @Body() dto: EmployeeDocDto, @UploadedFile() file?: Express.Multer.File) {
    return this.docs.create(u, dto, file);
  }

  /** When each attendee's Aadhaar was last sent for this TEC (tenderId) or ATP (supplyOrderId), and to whom. */
  @Get('sent')
  sent(@CurrentUser() u: AuthUser, @Query('tenderId') tenderId?: string, @Query('supplyOrderId') supplyOrderId?: string) {
    if (!u.permissions.includes(P.entryPass.view) && !u.permissions.includes(P.employeeDocs.edit)) throw new ForbiddenException('You do not have permission for this action');
    return this.docs.sentFor(u, tenderId, supplyOrderId);
  }

  /** Send attendees' IDs to the buyer: Sales (entry-pass permission) or HR/Admin. */
  @Post('send')
  send(@CurrentUser() u: AuthUser, @Body() dto: SendIdsDto) {
    if (!u.permissions.includes(P.entryPass.view) && !u.permissions.includes(P.employeeDocs.edit)) throw new ForbiddenException('You do not have permission for this action');
    return this.docs.send(u, dto);
  }

  @Get(':id/file')
  @RequirePermissions(P.employeeDocs.view)
  file(@Param('id') id: string, @CurrentUser() u: AuthUser, @Res() res: Response, @Query('download') download?: string) {
    return this.docs.file(id, u, download === '1', res);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(P.employeeDocs.edit)
  remove(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.docs.remove(id, u);
  }
}

@Module({
  imports: [DocumentsModule, NotificationsModule, TendersModule, RemindersModule],
  controllers: [CompanyDocsController, TenderCompanyDocsController, EmployeeDocsController],
  providers: [CompanyDocsService, EmployeeDocsService],
})
export class CompanyEmployeeDocsModule {}
