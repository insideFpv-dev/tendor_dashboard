import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module,
  NotFoundException, Param, Patch, Post, Put, UploadedFile, UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { DocumentType, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { daysLeft, deliverBy, dispatchBy } from '../common/calc';
import { fmtIst, fmtIstDate } from '../common/ist';
import { PlaceText, RequiredText } from '../common/validation';
import { ALLOWED_MIME, canViewDocument, MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD, stageOf } from '../documents/document-rules';
import { DocumentsModule, StorageService } from '../documents/documents.module';
import { contentMatches, isPdf, markDuplicates, sha256 } from '../documents/file-checks';
import { CalendarSyncService, ErpService } from '../integrations/integrations.module';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersModule, RemindersService } from '../reminders/reminders.module';
import { canSeeTender, visibilityWhere } from '../tenders/visibility';
import { atpCountsError, atpMissing, deliveryMissing, orderNext, STAGE_LABEL, STEP_OF_STAGE, transitDaysFor, type Stage } from './order-rules';

const MAX_QTY = 1_000_000;
const MAX_RUPEES = 10_000_000_000_000;

// ───────────────────────── DTOs ─────────────────────────

export class LineDto {
  @RequiredText(60) section!: string;
  @RequiredText(300) item!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(MAX_QTY) orderedQty!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_QTY) deliveredQty?: number | null;
}

/** Multipart form (with the order PDF as "orderDocument"): numbers arrive as text. */
export class CreateOrderDto {
  @IsString() tenderId!: string;
  @RequiredText(100) orderNo!: string;
  @IsDateString() orderDate!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(3650) daysToDeliver!: number;
  @IsOptional() @PlaceText() deliveryCity?: string;
  @IsOptional() @PlaceText() deliveryState?: string;
  @IsOptional() @IsString() @MaxLength(140) erpBomName?: string;
  @IsOptional() @IsString() linesJson?: string; // [{ section, item, orderedQty }] when not from ERPNext
}

export class UpdateOrderDto {
  @IsOptional() @RequiredText(100) orderNo?: string;
  @IsOptional() @IsDateString() orderDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3650) daysToDeliver?: number;
  @IsOptional() @PlaceText() deliveryCity?: string;
  @IsOptional() @PlaceText() deliveryState?: string;
  @IsOptional() @IsString() @MaxLength(140) erpBomName?: string;
}

export class LinesDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}

export class BomDto {
  @IsString() @MaxLength(140) erpBomName!: string;
}

const ORDER_DOC_TYPES = ['ORDER_DOCUMENT', 'DELIVERY_CHALLAN', 'ACCEPTANCE_LETTER', 'TRAINING_SHEET', 'ATP_CERTIFICATE', 'OTHER'] as const;
export class OrderDocsDto {
  @IsIn(ORDER_DOC_TYPES) type!: (typeof ORDER_DOC_TYPES)[number];
  @IsOptional() @IsString() titlesJson?: string;
}

export class AtpDto {
  @IsDateString() at!: string;
  @PlaceText() location!: string;
  @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) techTeam!: string[];
  @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) salesTeam!: string[];
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) dronesTested?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) dronesPassed?: number;
}

export class PaymentDto {
  @IsDateString() receivedOn!: string;
  @IsNumber() @Min(1) @Max(MAX_RUPEES) amount!: number;
  @Matches(/^[A-Za-z0-9/-]{6,40}$/, { message: 'Enter the bank reference (UTR), 6 to 40 letters and digits' }) bankRef!: string;
}

/** Who may upload each kind of order document, and at which stages. */
const DOC_RULES: Record<(typeof ORDER_DOC_TYPES)[number], { edit: string; stages: Stage[] }> = {
  ORDER_DOCUMENT: { edit: P.supplyOrders.edit, stages: ['SUPPLY_ORDER', 'DELIVERY'] },
  DELIVERY_CHALLAN: { edit: P.delivery.edit, stages: ['DELIVERY'] },
  ACCEPTANCE_LETTER: { edit: P.delivery.edit, stages: ['DELIVERY'] },
  TRAINING_SHEET: { edit: P.delivery.edit, stages: ['DELIVERY'] },
  ATP_CERTIFICATE: { edit: P.atp.edit, stages: ['ATP'] },
  OTHER: { edit: P.supplyOrders.edit, stages: ['SUPPLY_ORDER', 'DELIVERY', 'ATP', 'COMPLETED'] },
};
const ORDER_VIEWS = [P.supplyOrders.view, P.delivery.view, P.atp.view, P.payment.view];

function parseLines(json: string | undefined): { section: string; item: string; orderedQty: number }[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new BadRequestException('The deliverables list could not be read');
  }
  if (!Array.isArray(raw) || raw.length > 300) throw new BadRequestException('The deliverables list could not be read');
  return raw.map((r: { section?: unknown; item?: unknown; orderedQty?: unknown }) => {
    const section = String(r.section ?? '').trim().toUpperCase();
    const item = String(r.item ?? '').trim();
    const orderedQty = Number(r.orderedQty);
    if (!section || section.length > 60 || !item || item.length > 300 || !Number.isInteger(orderedQty) || orderedQty < 0 || orderedQty > MAX_QTY) {
      throw new BadRequestException('Each deliverable needs a section, an item and a whole-number quantity');
    }
    return { section, item, orderedQty };
  });
}

// ───────────────────────── Service ─────────────────────────

const ORDER_INCLUDE = {
  delivery: { include: { lines: { orderBy: [{ section: 'asc' }, { item: 'asc' }] } } },
  atp: true,
  payment: { include: { recordedBy: { select: { name: true } } } },
  calendarEvents: { where: { status: 'SCHEDULED' } },
  tender: {
    select: {
      id: true, bidNo: true, customerName: true, customerAddress: true, itemCategory: true, quantity: true, state: true, currentStep: true,
      ownerId: true, createdById: true, projectManagerId: true, owner: { select: { id: true, name: true } },
      tecAttendees: { select: { userId: true } }, prebidAttendees: { select: { userId: true } },
      competitors: { where: { competitor: { isOurCompany: true } }, select: { finalPrice: true } },
    },
  },
} satisfies Prisma.SupplyOrderInclude;

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private notifications: NotificationsService,
    private reminders: RemindersService,
    private calendar: CalendarSyncService,
    private erp: ErpService,
  ) {}

  // ───── reading ─────

  /** Supply orders table, plus won bids still waiting for their order. */
  async list(user: AuthUser) {
    this.mustView(user);
    const [orders, waiting] = await Promise.all([
      this.prisma.supplyOrder.findMany({
        where: { tender: visibilityWhere(user) },
        orderBy: { deliverBy: 'asc' },
        include: {
          delivery: { include: { lines: { select: { orderedQty: true, deliveredQty: true } } } },
          atp: true, payment: { select: { receivedOn: true, amount: true } },
          documents: { select: { type: true } },
          tender: { select: { id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, owner: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.tender.findMany({
        where: { AND: [{ state: 'WON', currentStep: 11, supplyOrder: null }, visibilityWhere(user)] },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, bidNo: true, customerName: true, customerAddress: true, itemCategory: true, quantity: true, updatedAt: true },
      }),
    ]);
    const bidView = user.permissions.includes(P.bidUpload.view);
    const now = new Date();
    return {
      orders: orders.map((o) => {
        const types = new Set(o.documents.map((d) => d.type));
        const facts = this.facts(o, types);
        return {
          id: o.id, orderNo: o.orderNo, orderDate: o.orderDate, daysToDeliver: o.daysToDeliver, deliverBy: o.deliverBy, dispatchBy: o.dispatchBy,
          deliveryCity: o.deliveryCity, deliveryState: o.deliveryState, erpBomName: o.erpBomName, erpLink: this.erp.link(o.erpBomName),
          stage: o.stage, stageLabel: STAGE_LABEL[o.stage],
          deliverByDays: o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER' ? daysLeft(o.deliverBy, now) : null,
          dispatchByDays: o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER' ? daysLeft(o.dispatchBy, now) : null,
          atpAt: o.atp?.at ?? null, paidOn: o.payment?.receivedOn ?? null,
          next: orderNext(o.stage, facts),
          tender: { ...o.tender, customerName: bidView || user.permissions.includes(P.supplyOrders.view) ? o.tender.customerName : null },
        };
      }),
      waiting: user.permissions.includes(P.supplyOrders.view) ? waiting : [],
    };
  }

  async get(id: string, user: AuthUser) {
    const o = await this.load(id, user);
    const can = (p: string) => user.permissions.includes(p);
    const docs = await this.prisma.tenderDocument.findMany({
      where: { supplyOrderId: id }, orderBy: { uploadedAt: 'desc' }, include: { uploadedBy: { select: { name: true } } },
    });
    const types = new Set(docs.map((d) => d.type));
    const facts = this.facts(o, types);
    const ourFinal = o.tender.competitors[0]?.finalPrice ?? null;
    const { competitors: _c, tecAttendees: _t, prebidAttendees: _p, ...tender } = o.tender;
    const now = new Date();
    return {
      ...o,
      tender: { ...tender, customerName: can(P.supplyOrders.view) || can(P.bidUpload.view) ? tender.customerName : null, customerAddress: can(P.supplyOrders.view) ? tender.customerAddress : null },
      orderValue: can(P.finalPrices.view) || can(P.payment.view) ? ourFinal : null,
      erpLink: this.erp.link(o.erpBomName),
      stageLabel: STAGE_LABEL[o.stage],
      step: STEP_OF_STAGE[o.stage],
      deliverByDays: daysLeft(o.deliverBy, now),
      dispatchByDays: daysLeft(o.dispatchBy, now),
      next: orderNext(o.stage, facts),
      deliveryMissing: o.stage === 'DELIVERY' ? deliveryMissing(facts.delivery) : [],
      atpMissing: o.stage === 'ATP' ? atpMissing(facts.atp) : [],
      payment: can(P.payment.view) ? o.payment : o.payment ? { receivedOn: o.payment.receivedOn } : null,
      documents: markDuplicates(docs).filter((d) => canViewDocument(d.type, user.permissions)).map(({ fileUrl: _k, sha256: _h, ...d }) => d),
    };
  }

  // ───── step 11 · supply order ─────

  async create(user: AuthUser, dto: CreateOrderDto, file?: Express.Multer.File) {
    const t = await this.prisma.tender.findUnique({ where: { id: dto.tenderId }, include: { supplyOrder: true, tecAttendees: { select: { userId: true } }, prebidAttendees: { select: { userId: true } } } });
    if (!t || !canSeeTender(this.access(t, []), user)) throw new NotFoundException('Bid not found');
    if (t.state !== 'WON') throw new ConflictException('A supply order can only be added to a won bid');
    if (t.supplyOrder) throw new ConflictException(`${t.bidNo} already has a supply order`);
    if (!file) throw new BadRequestException('Attach the supply order PDF');
    if (!isPdf(file.buffer)) throw new BadRequestException(`${file.originalname} is not a PDF`);

    let lines = parseLines(dto.linesJson);
    if (dto.erpBomName) {
      const bom = await this.erp.bom(dto.erpBomName, user);
      lines = bom.lines;
    }
    const orderDate = new Date(dto.orderDate);
    const by = deliverBy(orderDate, dto.daysToDeliver);
    const transit = transitDaysFor(await this.prisma.transitTime.findMany(), dto.deliveryCity, dto.deliveryState);
    const key = await this.storage.upload(file, `orders/${t.id}`);

    const order = await this.prisma.$transaction(async (tx) => {
      const o = await tx.supplyOrder.create({
        data: {
          tenderId: t.id, orderNo: dto.orderNo.trim(), orderDate, daysToDeliver: dto.daysToDeliver, deliverBy: by,
          deliveryCity: dto.deliveryCity?.trim() || null, deliveryState: dto.deliveryState?.trim() || null,
          transitDays: transit, dispatchBy: dispatchBy(by, transit), erpBomName: dto.erpBomName || null,
          stage: 'DELIVERY', createdById: user.id,
          delivery: { create: { lines: { create: lines } } },
          atp: { create: {} },
        },
      });
      await tx.tenderDocument.create({
        data: {
          tenderId: t.id, supplyOrderId: o.id, type: 'ORDER_DOCUMENT', stage: 'ORDER', title: 'Supply order', fileName: file.originalname,
          fileUrl: key, mimeType: 'application/pdf', size: file.size, sha256: sha256(file.buffer), uploadedById: user.id,
        },
      });
      await tx.tender.update({ where: { id: t.id }, data: { currentStep: 12, status: 'ORDER_RECEIVED' } });
      return o;
    });
    await this.done(t.id, 11, user);
    await this.erp.writeBack(order.id);
    await this.reminders.schedule({
      tenderId: t.id, userIds: [t.ownerId ?? t.createdById], date: by,
      daysBefore: await this.reminders.daysSetting('DELIVER_BY_REMINDER_DAYS', '7,1'),
      message: `Supply order ${order.orderNo} (${t.bidNo}) must be delivered by ${fmtIstDate(by)}`,
    });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [t.ownerId ?? t.createdById], permissions: [P.delivery.edit] }, actorId: user.id, tenderId: t.id,
      type: 'SUPPLY_ORDER', message: `Supply order ${order.orderNo} entered for ${t.bidNo}. Deliver by ${fmtIstDate(by)}.`,
    });
    return { id: order.id };
  }

  /** Changes order details until delivery is done (deliver-by and dispatch-by follow). */
  async update(id: string, user: AuthUser, dto: UpdateOrderDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'SUPPLY_ORDER' && o.stage !== 'DELIVERY') throw new ConflictException('Order details can be changed until the delivery is done. Admin can still correct them.');
    const orderDate = dto.orderDate ? new Date(dto.orderDate) : o.orderDate;
    const days = dto.daysToDeliver ?? o.daysToDeliver;
    const city = dto.deliveryCity !== undefined ? dto.deliveryCity.trim() || null : o.deliveryCity;
    const state = dto.deliveryState !== undefined ? dto.deliveryState.trim() || null : o.deliveryState;
    const by = deliverBy(orderDate, days);
    const transit = transitDaysFor(await this.prisma.transitTime.findMany(), city, state);
    await this.prisma.supplyOrder.update({
      where: { id },
      data: {
        ...(dto.orderNo ? { orderNo: dto.orderNo.trim() } : {}), orderDate, daysToDeliver: days, deliverBy: by,
        deliveryCity: city, deliveryState: state, transitDays: transit, dispatchBy: dispatchBy(by, transit),
        ...(dto.erpBomName !== undefined ? { erpBomName: dto.erpBomName || null, erpSyncedAt: null, erpError: null } : {}),
      },
    });
    await this.log(o.tender.id, user, 'ORDER_UPDATED', { order: o.orderNo, ...dto });
    if (dto.erpBomName) await this.erp.writeBack(id);
  }

  /** Orders carried over from the old screens: confirm the details once the order PDF is attached. */
  async confirm(id: string, user: AuthUser) {
    const o = await this.load(id, user);
    if (o.stage !== 'SUPPLY_ORDER') throw new ConflictException('This supply order is already confirmed');
    if (!(await this.prisma.tenderDocument.count({ where: { supplyOrderId: id, type: 'ORDER_DOCUMENT' } }))) throw new BadRequestException('Attach the supply order PDF first');
    if (!o.orderNo) throw new BadRequestException('Enter the order number first');
    await this.prisma.$transaction([
      this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'DELIVERY' } }),
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 12 } }),
      ...(o.delivery ? [] : [this.prisma.delivery.create({ data: { supplyOrderId: id } })]),
      ...(o.atp ? [] : [this.prisma.atp.create({ data: { supplyOrderId: id } })]),
    ]);
    await this.done(o.tender.id, 11, user);
  }

  /** Fills the deliverables from a Deliverables BOM in ERPNext (keeps delivered quantities of matching lines). */
  async pullBom(id: string, user: AuthUser, name: string) {
    const o = await this.load(id, user);
    if (o.stage !== 'SUPPLY_ORDER' && o.stage !== 'DELIVERY') throw new ConflictException('The deliverables can be changed until the delivery is done');
    const bom = await this.erp.bom(name, user);
    const delivered = new Map((o.delivery?.lines ?? []).map((l) => [`${l.section}\u0000${l.item}`, l.deliveredQty]));
    const deliveryId = o.delivery?.id ?? (await this.prisma.delivery.create({ data: { supplyOrderId: id } })).id;
    await this.prisma.$transaction([
      this.prisma.deliveryLine.deleteMany({ where: { deliveryId } }),
      this.prisma.deliveryLine.createMany({ data: bom.lines.map((l) => ({ ...l, deliveryId, deliveredQty: delivered.get(`${l.section}\u0000${l.item}`) ?? null })) }),
      this.prisma.supplyOrder.update({ where: { id }, data: { erpBomName: bom.name, erpSyncedAt: null, erpError: null } }),
    ]);
    await this.erp.writeBack(id);
    return { lines: bom.lines.length };
  }

  // ───── step 12 · delivery ─────

  /** The deliverables table: ordered and delivered quantities (Sales adds or corrects lines too). */
  async saveLines(id: string, user: AuthUser, dto: LinesDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'SUPPLY_ORDER' && o.stage !== 'DELIVERY') throw new ConflictException('The delivery is already done');
    const deliveryId = o.delivery?.id ?? (await this.prisma.delivery.create({ data: { supplyOrderId: id } })).id;
    await this.prisma.$transaction([
      this.prisma.deliveryLine.deleteMany({ where: { deliveryId } }),
      this.prisma.deliveryLine.createMany({
        data: dto.lines.map((l) => ({
          deliveryId, section: l.section.trim().toUpperCase(), item: l.item.trim(), orderedQty: l.orderedQty, deliveredQty: l.deliveredQty ?? null,
        })),
      }),
    ]);
    await this.log(o.tender.id, user, 'DELIVERY_QUANTITIES', { order: o.orderNo, lines: dto.lines.length });
  }

  async deliveryDone(id: string, user: AuthUser) {
    const o = await this.load(id, user);
    if (o.stage !== 'DELIVERY') throw new ConflictException(o.stage === 'SUPPLY_ORDER' ? 'Confirm the supply order first' : 'The delivery is already done');
    const types = new Set((await this.prisma.tenderDocument.findMany({ where: { supplyOrderId: id }, select: { type: true } })).map((d) => d.type));
    const missing = deliveryMissing(this.facts(o, types).delivery);
    if (missing.length) throw new BadRequestException(`Before marking the delivery done, add: ${missing.join(', ')}`);
    await this.prisma.$transaction([
      this.prisma.delivery.update({ where: { supplyOrderId: id }, data: { doneAt: new Date() } }),
      this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'ATP' } }),
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 13 } }),
    ]);
    await this.done(o.tender.id, 12, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.atp.edit] }, actorId: user.id, tenderId: o.tender.id,
      type: 'DELIVERY_DONE', message: `Delivery done for supply order ${o.orderNo} (${o.tender.bidNo}). Next: the ATP.`,
    });
  }

  // ───── step 13 · ATP ─────

  async saveAtp(id: string, user: AuthUser, dto: AtpDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'ATP') throw new ConflictException(o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER' ? 'The ATP opens once the delivery is done' : 'The ATP is already complete');
    const countsErr = atpCountsError(dto.dronesTested, dto.dronesPassed);
    if (countsErr) throw new BadRequestException(countsErr);
    const at = new Date(dto.at);
    const clean = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];
    if (!clean(dto.techTeam).length && !clean(dto.salesTeam).length) throw new BadRequestException('Add who goes to the ATP');
    const changedTime = !o.atp?.at || o.atp.at.getTime() !== at.getTime() || o.atp.location !== dto.location.trim();
    await this.prisma.atp.upsert({
      where: { supplyOrderId: id },
      update: { at, location: dto.location.trim(), techTeam: clean(dto.techTeam), salesTeam: clean(dto.salesTeam), dronesTested: dto.dronesTested ?? null, dronesPassed: dto.dronesPassed ?? null },
      create: { supplyOrderId: id, at, location: dto.location.trim(), techTeam: clean(dto.techTeam), salesTeam: clean(dto.salesTeam), dronesTested: dto.dronesTested ?? null, dronesPassed: dto.dronesPassed ?? null },
    });
    // On the calendar (and Google Calendar for the group, when switched on)
    const existing = await this.prisma.calendarEvent.findFirst({ where: { supplyOrderId: id, kind: 'ATP', status: 'SCHEDULED' } });
    const ev = existing
      ? await this.prisma.calendarEvent.update({ where: { id: existing.id }, data: { start: at, location: dto.location.trim() } })
      : await this.prisma.calendarEvent.create({ data: { supplyOrderId: id, kind: 'ATP', start: at, location: dto.location.trim() } });
    await this.calendar.sync(ev.id);
    await this.log(o.tender.id, user, 'ATP_SAVED', { order: o.orderNo, at: dto.at, location: dto.location });
    if (changedTime && at > new Date()) {
      await this.reminders.schedule({
        tenderId: o.tender.id, userIds: [o.tender.ownerId ?? o.tender.createdById], date: at,
        daysBefore: await this.reminders.daysSetting('ATP_REMINDER_DAYS', '1'),
        message: `ATP for supply order ${o.orderNo} at ${dto.location.trim()}, ${fmtIst(at)}`,
      });
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.atp.edit] }, actorId: user.id, tenderId: o.tender.id,
        type: 'ATP_SET', message: `ATP for ${o.orderNo} (${o.tender.bidNo}): ${fmtIst(at)} at ${dto.location.trim()}.`,
      });
    }
    await this.completeIfReady(id, user);
  }

  /** Attaching the drone acceptance certificate (with the ATP details in) marks the order Completed. */
  private async completeIfReady(id: string, user: AuthUser) {
    const o = await this.prisma.supplyOrder.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE });
    if (o.stage !== 'ATP') return;
    const cert = await this.prisma.tenderDocument.findFirst({ where: { supplyOrderId: id, type: 'ATP_CERTIFICATE' }, orderBy: { uploadedAt: 'desc' } });
    const facts = this.facts(o, new Set(cert ? ['ATP_CERTIFICATE' as DocumentType] : []));
    if (atpMissing(facts.atp).length) return;
    await this.prisma.$transaction([
      this.prisma.atp.update({ where: { supplyOrderId: id }, data: { completedAt: new Date(), certificateDocId: cert!.id } }),
      this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'COMPLETED' } }),
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 14 } }),
    ]);
    await this.done(o.tender.id, 13, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.payment.edit] }, actorId: user.id, tenderId: o.tender.id,
      email: true, type: 'ORDER_COMPLETED', message: `Supply order ${o.orderNo} (${o.tender.bidNo}) is completed: ATP passed. Next: payment.`,
    });
  }

  // ───── step 14 · payment ─────

  async payment(id: string, user: AuthUser, dto: PaymentDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'COMPLETED') throw new ConflictException(o.stage === 'PAYMENT_RECEIVED' ? 'The payment is already recorded' : 'Payment opens once the order is completed (ATP certificate attached)');
    const receivedOn = new Date(dto.receivedOn);
    if (receivedOn > new Date()) throw new BadRequestException('The payment date can’t be in the future');
    await this.prisma.$transaction([
      this.prisma.payment.create({ data: { supplyOrderId: id, receivedOn, amount: dto.amount, bankRef: dto.bankRef.toUpperCase(), recordedById: user.id } }),
      this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'PAYMENT_RECEIVED' } }),
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 15 } }),
    ]);
    await this.done(o.tender.id, 14, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById] }, actorId: user.id, tenderId: o.tender.id,
      type: 'PAYMENT_RECEIVED', message: `Payment received for supply order ${o.orderNo} (${o.tender.bidNo}) on ${fmtIstDate(receivedOn)}.`,
    });
  }

  // ───── documents ─────

  async uploadDocuments(id: string, user: AuthUser, type: (typeof ORDER_DOC_TYPES)[number], files: Express.Multer.File[], titles: string[]) {
    const rule = DOC_RULES[type];
    if (!user.permissions.includes(rule.edit)) throw new ForbiddenException('You do not have permission for this action');
    const o = await this.load(id, user);
    if (!rule.stages.includes(o.stage)) throw new ConflictException(`These documents can be added at the ${rule.stages.map((s) => STAGE_LABEL[s]).join(' or ')} stage only`);
    if (!files?.length) throw new BadRequestException('Choose at least one file');
    for (const f of files) {
      if (!ALLOWED_MIME.includes(f.mimetype)) throw new BadRequestException(`${f.originalname}: use PDF, Word, Excel, JPG, PNG or ZIP`);
      if (f.size > MAX_FILE_BYTES) throw new BadRequestException(`${f.originalname} is larger than 25 MB`);
      if (!contentMatches(f.mimetype, f.buffer)) throw new BadRequestException(`${f.originalname} doesn't match its file type`);
    }
    const saved: string[] = [];
    let lastId = '';
    for (const [i, f] of files.entries()) {
      const key = await this.storage.upload(f, `orders/${o.tender.id}`);
      const d = await this.prisma.tenderDocument.create({
        data: {
          tenderId: o.tender.id, supplyOrderId: id, type, stage: type === 'OTHER' ? 'ORDER' : stageOf(type), fileName: f.originalname, fileUrl: key,
          mimeType: f.mimetype, size: f.size, sha256: sha256(f.buffer), title: titles[i]?.trim() || null, uploadedById: user.id,
        },
      });
      saved.push(d.title ?? d.fileName);
      lastId = d.id;
    }
    // The delivery keeps a pointer to the latest of each required document
    const field = { DELIVERY_CHALLAN: 'challanDocId', ACCEPTANCE_LETTER: 'acceptanceLetterDocId', TRAINING_SHEET: 'trainingSheetDocId' }[type as string];
    if (field) {
      await this.prisma.delivery.upsert({
        where: { supplyOrderId: id },
        update: { [field]: lastId } as Prisma.DeliveryUncheckedUpdateInput,
        create: { supplyOrderId: id, [field]: lastId } as Prisma.DeliveryUncheckedCreateInput,
      });
    }
    await this.log(o.tender.id, user, 'ORDER_DOCUMENTS', { order: o.orderNo, type, files: saved });
    if (type === 'ATP_CERTIFICATE') await this.completeIfReady(id, user);
    return { saved: saved.length };
  }

  async deleteDocument(id: string, docId: string, user: AuthUser) {
    const o = await this.load(id, user);
    const d = await this.prisma.tenderDocument.findFirst({ where: { id: docId, supplyOrderId: id } });
    if (!d) throw new NotFoundException();
    const rule = DOC_RULES[d.type as (typeof ORDER_DOC_TYPES)[number]];
    if (!rule || !user.permissions.includes(rule.edit)) throw new ForbiddenException('You do not have permission for this action');
    if (!rule.stages.includes(o.stage)) throw new ConflictException('This stage is finished; the document stays on the record');
    await this.prisma.tenderDocument.delete({ where: { id: docId } });
    await this.storage.remove(d.fileUrl).catch(() => {});
    await this.log(o.tender.id, user, 'DOCUMENT_REMOVED', { fileName: d.fileName });
  }

  // ───── helpers ─────

  private mustView(user: AuthUser) {
    if (!ORDER_VIEWS.some((p) => user.permissions.includes(p))) throw new ForbiddenException('You do not have permission for this action');
  }

  private access(t: { currentStep: number; state: string; ownerId: string | null; createdById: string; projectManagerId: string | null; tecAttendees: { userId: string }[]; prebidAttendees: { userId: string }[] }, actorIds: string[]) {
    return {
      currentStep: t.currentStep, state: t.state, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
      tecAttendeeIds: t.tecAttendees.map((a) => a.userId), prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId), actorIds,
    };
  }

  private async load(id: string, user: AuthUser) {
    this.mustView(user);
    const o = await this.prisma.supplyOrder.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!o) throw new NotFoundException();
    const actors = await this.prisma.activityLog.findMany({ where: { tenderId: o.tender.id }, select: { userId: true }, distinct: ['userId'] });
    if (!canSeeTender(this.access(o.tender, actors.map((a) => a.userId)), user)) throw new NotFoundException();
    return o;
  }

  private facts(
    o: { delivery: { lines: { orderedQty: number; deliveredQty: number | null }[] } | null; atp: { at: Date | null; location: string | null; dronesTested: number | null; dronesPassed: number | null } | null },
    types: Set<DocumentType>,
  ) {
    return {
      delivery: {
        challan: types.has('DELIVERY_CHALLAN'), acceptanceLetter: types.has('ACCEPTANCE_LETTER'), trainingSheet: types.has('TRAINING_SHEET'),
        lines: o.delivery?.lines ?? [],
      },
      atp: {
        at: o.atp?.at ?? null, location: o.atp?.location ?? null, dronesTested: o.atp?.dronesTested ?? null, dronesPassed: o.atp?.dronesPassed ?? null,
        certificate: types.has('ATP_CERTIFICATE'),
      },
    };
  }

  private async done(tenderId: string, step: number, user: AuthUser) {
    await this.prisma.tenderStepLog.create({ data: { tenderId, step, action: 'DONE', byUserId: user.id, newValue: Prisma.JsonNull } });
    await this.log(tenderId, user, 'STEP_DONE', { step });
  }

  private log(tenderId: string, user: AuthUser, action: string, details: Record<string, unknown>) {
    return this.prisma.activityLog.create({ data: { tenderId, userId: user.id, action, details: details as Prisma.InputJsonValue } });
  }
}

// ───────────────────────── Routes ─────────────────────────

const PDF_LIMIT = { limits: { fileSize: MAX_FILE_BYTES } };

@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrdersController {
  constructor(private orders: OrdersService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.orders.list(u);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.get(id, u);
  }

  // Step 11: from a won bid, with the order PDF
  @Post()
  @RequirePermissions(P.supplyOrders.edit)
  @UseInterceptors(FileInterceptor('orderDocument', PDF_LIMIT))
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateOrderDto, @UploadedFile() file?: Express.Multer.File) {
    return this.orders.create(u, dto, file);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions(P.supplyOrders.edit)
  update(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: UpdateOrderDto) {
    return this.orders.update(id, u, dto);
  }

  @Post(':id/confirm')
  @HttpCode(204)
  @RequirePermissions(P.supplyOrders.edit)
  confirm(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.confirm(id, u);
  }

  @Post(':id/bom')
  @RequirePermissions(P.supplyOrders.edit)
  pullBom(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: BomDto) {
    return this.orders.pullBom(id, u, dto.erpBomName);
  }

  // Step 12
  @Put(':id/lines')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  lines(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: LinesDto) {
    return this.orders.saveLines(id, u, dto);
  }

  @Post(':id/delivery-done')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  deliveryDone(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.deliveryDone(id, u);
  }

  // Step 13
  @Put(':id/atp')
  @HttpCode(204)
  @RequirePermissions(P.atp.edit)
  atp(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: AtpDto) {
    return this.orders.saveAtp(id, u, dto);
  }

  // Step 14
  @Post(':id/payment')
  @HttpCode(204)
  @RequirePermissions(P.payment.edit)
  payment(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: PaymentDto) {
    return this.orders.payment(id, u, dto);
  }

  // Documents (permission checked per type in the service)
  @Post(':id/documents')
  @UseInterceptors(FilesInterceptor('files', MAX_FILES_PER_UPLOAD, PDF_LIMIT))
  upload(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: OrderDocsDto, @UploadedFiles() files: Express.Multer.File[]) {
    let titles: string[] = [];
    try {
      const v = JSON.parse(dto.titlesJson ?? '[]');
      titles = Array.isArray(v) ? v.map((x) => String(x ?? '')) : [];
    } catch { /* no titles */ }
    return this.orders.uploadDocuments(id, u, dto.type, files, titles);
  }

  @Delete(':id/documents/:docId')
  @HttpCode(204)
  deleteDocument(@Param('id') id: string, @Param('docId') docId: string, @CurrentUser() u: AuthUser) {
    return this.orders.deleteDocument(id, docId, u);
  }
}

@Module({
  imports: [DocumentsModule, NotificationsModule, RemindersModule],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
