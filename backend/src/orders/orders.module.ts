import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module,
  NotFoundException, Param, Patch, Post, Put, UploadedFile, UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { DocumentType, Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { hasEntryPassId } from '../records/doc-rules';
import { daysLeft, deliverBy, dispatchBy } from '../common/calc';
import { addDays, addMonths } from '../common/dates';
import { fmtIst, fmtIstDate } from '../common/ist';
import { PlaceText, RequiredText } from '../common/validation';
import { ALLOWED_MIME, canViewDocument, MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD, stageOf } from '../documents/document-rules';
import { DocumentsModule, StorageService } from '../documents/documents.module';
import { ExtractionService } from '../documents/extraction.service';
import { contentMatches, isPdf, markDuplicates, sha256 } from '../documents/file-checks';
import { CalendarSyncService, ErpService } from '../integrations/integrations.module';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { RemindersModule, RemindersService } from '../reminders/reminders.module';
import { canSeeTender, visibilityWhere } from '../tenders/visibility';
import {
  atpCountsError, atpMissing, CRAC_DAYS, deliveredQty, deliveryMissing, epbgAmount, orderNext, scaleForQuantity, settlement, STAGE_LABEL, STEP_OF_STAGE,
  transitDaysFor, type Stage,
} from './order-rules';

const PAID = 17; // tender step once the payment is in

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
  @IsOptional() @IsString() @MaxLength(100) gemContractNo?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000_000) quantity?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(MAX_RUPEES) orderValue?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(120) warrantyMonths?: number;
}

export class EpbgDto {
  @RequiredText(60) number!: string;
  @RequiredText(120) bank!: string;
  @IsNumber() @Min(1) @Max(MAX_RUPEES) amount!: number;
  @IsDateString() submittedOn!: string;
  @IsDateString() validUntil!: string;
}
export class ConsignmentDto {
  @IsOptional() @IsInt() @Min(1) @Max(1000) lot?: number;
  @IsOptional() @IsDateString() dispatchDate?: string;
  @IsInt() @Min(1) @Max(10_000_000) qty!: number;
  @IsIn(['PLANNED', 'DISPATCHED', 'DELIVERED']) status!: 'PLANNED' | 'DISPATCHED' | 'DELIVERED';
  @IsOptional() @IsDateString() deliveredOn?: string;
}
export class ExtensionDto {
  @IsDateString() requestedOn!: string;
  @IsDateString() newDeliverBy!: string;
  @IsOptional() @IsBoolean() approved?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(100) ldPercent?: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class QuantityChangeDto {
  @IsDateString() changedOn!: string;
  @IsInt() @Min(1) @Max(10_000_000) qtyAfter!: number;
  @IsOptional() @IsDateString() newDeliverBy?: string;
}
export class InvoiceDto {
  @IsOptional() @IsDateString() cracDate?: string;
  @RequiredText(60) invoiceNo!: string;
  @IsDateString() invoiceDate!: string;
  @IsOptional() @IsDateString() expectedPaymentOn?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) amount?: number;
}
export class WarrantyDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(600) months!: number;
  @IsDateString() startsOn!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class PerfCertDto {
  @IsOptional() @IsDateString() requestedOn?: string;
  @IsOptional() @IsDateString() followUpOn?: string;
  @IsOptional() @IsDateString() receivedOn?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class DeductionStatusDto {
  @IsIn(['PENDING', 'ACCEPTED']) status!: 'PENDING' | 'ACCEPTED';
}
export class CracDto {
  @IsOptional() @IsDateString() expectedOn?: string;
  @IsOptional() @IsDateString() actualOn?: string;
  @IsOptional() @IsString() @MaxLength(80) number?: string;
}
export class DeductionDto {
  @IsIn(['TDS', 'GST_TDS', 'LD', 'OTHER']) type!: 'TDS' | 'GST_TDS' | 'LD' | 'OTHER';
  @IsNumber() @Min(0) @Max(MAX_RUPEES) amount!: number;
  @IsOptional() @IsIn(['PENDING', 'ACCEPTED']) status?: 'PENDING' | 'ACCEPTED';
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class UpdateOrderDto {
  @IsOptional() @RequiredText(100) orderNo?: string;
  @IsOptional() @IsDateString() orderDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3650) daysToDeliver?: number;
  @IsOptional() @PlaceText() deliveryCity?: string;
  @IsOptional() @PlaceText() deliveryState?: string;
  @IsOptional() @IsString() @MaxLength(140) erpBomName?: string;
  @IsOptional() @IsString() @MaxLength(100) gemContractNo?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) orderValue?: number;
  @IsOptional() @IsInt() @Min(0) @Max(120) warrantyMonths?: number;
}

export class LinesDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}

export class BomDto {
  @IsString() @MaxLength(140) erpBomName!: string;
}

const ORDER_DOC_TYPES = ['ORDER_DOCUMENT', 'DELIVERY_CHALLAN', 'ACCEPTANCE_LETTER', 'TRAINING_SHEET', 'ATP_CERTIFICATE', 'ATP_PHOTO', 'PERFORMANCE_CERTIFICATE', 'EPBG_DOCUMENT', 'INVOICE_DOCUMENT', 'CRAC_CERTIFICATE', 'PAYMENT_DOCUMENT', 'BUYER_LETTER', 'OTHER'] as const;
export class OrderDocsDto {
  @IsIn(ORDER_DOC_TYPES) type!: (typeof ORDER_DOC_TYPES)[number];
  @IsOptional() @IsString() titlesJson?: string;
  @IsOptional() @IsString() consignmentId?: string; // a challan for one lot
  @IsOptional() @IsString() paymentId?: string; // supporting document for one bank credit
}

export class AtpDto {
  @IsDateString() at!: string;
  @PlaceText() location!: string;
  @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) techTeam!: string[];
  @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) salesTeam!: string[];
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) dronesTested?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) dronesPassed?: number;
  @IsOptional() @IsBoolean() perfCertRequested?: boolean; // performance certificate asked from the buyer
  @IsOptional() @IsString() @MaxLength(2000) failureNote?: string; // what failed, if not every drone passed
}

export class PaymentDto {
  @IsDateString() receivedOn!: string;
  @IsNumber() @Min(1) @Max(MAX_RUPEES) amount!: number; // amount received
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) amountExpected?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => DeductionDto) deductions?: DeductionDto[];
  @Matches(/^[A-Za-z0-9/-]{6,40}$/, { message: 'Enter the bank reference (UTR), 6 to 40 letters and digits' }) bankRef!: string;
}

/** Who may upload each kind of order document, and at which stages. */
const DOC_RULES: Record<(typeof ORDER_DOC_TYPES)[number], { edit: string; stages: Stage[] }> = {
  ORDER_DOCUMENT: { edit: P.supplyOrders.edit, stages: ['SUPPLY_ORDER', 'DELIVERY'] },
  // After the order is confirmed, ePBG, delivery and ATP run side by side
  DELIVERY_CHALLAN: { edit: P.delivery.edit, stages: ['DELIVERY', 'ATP'] },
  // The acceptance letter is the drone acceptance certificate (ATP_CERTIFICATE); kept for old records
  ACCEPTANCE_LETTER: { edit: P.atp.edit, stages: ['DELIVERY', 'ATP'] },
  TRAINING_SHEET: { edit: P.atp.edit, stages: ['DELIVERY', 'ATP', 'COMPLETED'] },
  ATP_CERTIFICATE: { edit: P.atp.edit, stages: ['DELIVERY', 'ATP', 'COMPLETED'] },
  ATP_PHOTO: { edit: P.atp.edit, stages: ['DELIVERY', 'ATP', 'COMPLETED'] },
  PERFORMANCE_CERTIFICATE: { edit: P.atp.edit, stages: ['ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'] },
  EPBG_DOCUMENT: { edit: P.epbg.edit, stages: ['SUPPLY_ORDER', 'DELIVERY', 'ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'] },
  INVOICE_DOCUMENT: { edit: P.payment.edit, stages: ['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'] },
  CRAC_CERTIFICATE: { edit: P.payment.edit, stages: ['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'] },
  PAYMENT_DOCUMENT: { edit: P.payment.edit, stages: ['INVOICED', 'PAYMENT_RECEIVED'] },
  BUYER_LETTER: { edit: P.supplyOrders.edit, stages: ['SUPPLY_ORDER', 'DELIVERY', 'ATP'] },
  OTHER: { edit: P.supplyOrders.edit, stages: ['SUPPLY_ORDER', 'DELIVERY', 'ATP', 'COMPLETED', 'INVOICED'] },
};
const ORDER_VIEWS = [P.supplyOrders.view, P.epbg.view, P.delivery.view, P.atp.view, P.payment.view];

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
  payments: { orderBy: { receivedOn: 'asc' }, include: { recordedBy: { select: { name: true } }, deductions: { orderBy: { id: 'asc' } } } },
  calendarEvents: { where: { status: 'SCHEDULED' } },
  epbg: true,
  consignments: { orderBy: { lot: 'asc' } },
  extensions: { orderBy: { requestedOn: 'asc' } },
  quantityChanges: { orderBy: { changedOn: 'asc' } },
  invoice: true,
  tender: {
    select: {
      id: true, bidNo: true, customerName: true, customerAddress: true, itemCategory: true, quantity: true, state: true, currentStep: true, epbgPercent: true, epbgDuration: true,
      matchingOffer: { select: { quantityAwarded: true, decision: true } },
      ownerId: true, createdById: true, projectManagerId: true, owner: { select: { id: true, name: true } },
      tecAttendees: { select: { userId: true } }, prebidAttendees: { select: { userId: true } }, coWorkers: { select: { userId: true } },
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
          delivery: { include: { lines: { select: { section: true, orderedQty: true, deliveredQty: true } } } },
          atp: true, payments: { select: { receivedOn: true, amount: true } },
          consignments: { select: { qty: true, status: true, challanDocId: true } }, epbg: { select: { id: true } },
          documents: { select: { type: true, title: true } },
          tender: { select: { id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, owner: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.tender.findMany({
        where: { AND: [{ state: { in: ['WON', 'WON_MATCHED'] }, currentStep: 11, supplyOrder: null, importBatchId: null }, visibilityWhere(user)] }, // imported past bids are records only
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
          atpAt: o.atp?.at ?? null, paidOn: o.stage === 'PAYMENT_RECEIVED' ? o.payments.reduce((m: Date | null, p: { receivedOn: Date }) => (!m || p.receivedOn > m ? p.receivedOn : m), null as Date | null) : null,
          quantity: o.quantity, gemContractNo: o.gemContractNo, epbgDone: !!o.epbg, warrantyEndsOn: o.warrantyEndsOn,
          lotsDelivered: o.consignments.filter((c) => c.status === 'DELIVERED').length, lots: o.consignments.length,
          next: orderNext(o.stage, facts),
          // Final BOM page: what's entered so far
          bom: {
            sections: new Set((o.delivery?.lines ?? []).map((l) => l.section)).size,
            items: o.delivery?.lines.length ?? 0,
            units: (o.delivery?.lines ?? []).reduce((a, l) => a + l.orderedQty, 0),
            file: o.documents.some((d) => d.type === 'OTHER' && d.title === 'Final BOM'),
          },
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
    // Activity since the order was added (the same log as the tender page), for the same readers
    const activityLogs = can(P.users.view) || can(P.tenders.view)
      ? (await this.prisma.activityLog.findMany({
        where: { tenderId: o.tender.id, createdAt: { gte: o.createdAt } }, orderBy: { createdAt: 'desc' }, take: 50,
        select: { id: true, action: true, details: true, createdAt: true, user: { select: { name: true } } },
      })).map((a) => ({ ...a, details: a.action === 'STEP_DONE' ? a.details : null }))
      : [];
    const ourFinal = o.tender.competitors[0]?.finalPrice ?? null;
    const { competitors: _c, tecAttendees: _t, prebidAttendees: _p, ...tender } = o.tender;
    const now = new Date();
    // Gate passes for the ATP team (kept as names): ON_FILE / MISSING for people with a login, UNKNOWN for others
    const team = [...(o.atp?.techTeam ?? []), ...(o.atp?.salesTeam ?? [])];
    const people = team.length ? await this.prisma.user.findMany({ where: { name: { in: team } }, select: { id: true, name: true, employeeDocs: { select: { type: true, validUntil: true } } } }) : [];
    const entryPass = Object.fromEntries(team.map((n) => {
      const u = people.find((p) => p.name === n);
      return [n, u ? { userId: u.id, status: hasEntryPassId(u.employeeDocs, now) ? 'ON_FILE' : 'MISSING' } : { userId: null, status: 'UNKNOWN' }];
    }));
    return {
      ...o,
      entryPass,
      tender: { ...tender, customerName: can(P.supplyOrders.view) || can(P.bidUpload.view) ? tender.customerName : null, customerAddress: can(P.supplyOrders.view) ? tender.customerAddress : null },
      // Order value: as on the supply order (else our final price); money roles only
      orderValue: can(P.finalPrices.view) || can(P.payment.view) || can(P.epbg.view) ? (o.orderValue ?? ourFinal) : null,
      awardedQty: o.tender.matchingOffer?.decision === 'ACCEPT' ? o.tender.matchingOffer.quantityAwarded : null,
      deliveredQty: deliveredQty(facts.delivery),
      epbg: can(P.epbg.view) ? o.epbg : o.epbg ? { submittedOn: o.epbg.submittedOn, validUntil: o.epbg.validUntil } : null,
      epbgSuggested: (o.orderValue ?? ourFinal) != null ? epbgAmount(Number(o.orderValue ?? ourFinal), Number(o.tender.epbgPercent ?? 5)) : null,
      epbgValidMonths: o.tender.epbgDuration ?? null,
      invoice: can(P.payment.view) ? o.invoice : o.invoice ? { invoiceDate: o.invoice.invoiceDate } : null,
      cracDue: o.atp?.completedAt ? addDays(o.atp.completedAt, CRAC_DAYS) : null,
      extensions: o.extensions.map((e) => ({ ...e, ldAmount: can(P.payment.view) || can(P.supplyOrders.view) ? e.ldAmount : null })),
      erpLink: this.erp.link(o.erpBomName),
      stageLabel: STAGE_LABEL[o.stage],
      step: STEP_OF_STAGE[o.stage],
      deliverByDays: daysLeft(o.deliverBy, now),
      dispatchByDays: daysLeft(o.dispatchBy, now),
      next: orderNext(o.stage, facts),
      deliveryMissing: o.stage === 'DELIVERY' ? deliveryMissing(facts.delivery) : [],
      atpMissing: o.stage === 'ATP' ? atpMissing(facts.atp) : [],
      payments: can(P.payment.view) ? o.payments : o.payments.map((p) => ({ id: p.id, receivedOn: p.receivedOn })),
      settlement: can(P.payment.view)
        ? settlement(this.invoiceTotal(o), o.payments.map((p) => ({ amount: Number(p.amount), deductions: p.deductions.map((d) => ({ amount: Number(d.amount), status: d.status })) })))
        : null,
      invoiceTotal: can(P.payment.view) ? this.invoiceTotal(o) : null,
      documents: markDuplicates(docs).filter((d) => canViewDocument(d.type, user.permissions)).map(({ fileUrl: _k, sha256: _h, ...d }) => d),
      activityLogs,
    };
  }

  // ───── step 11 · supply order ─────

  async create(user: AuthUser, dto: CreateOrderDto, file?: Express.Multer.File) {
    const t = await this.prisma.tender.findUnique({ where: { id: dto.tenderId }, include: { supplyOrder: true, tecAttendees: { select: { userId: true } }, prebidAttendees: { select: { userId: true } }, coWorkers: { select: { userId: true } } } });
    if (!t || !canSeeTender(this.access(t, []), user)) throw new NotFoundException('Bid not found');
    if (t.state !== 'WON' && t.state !== 'WON_MATCHED') throw new ConflictException('A supply order can only be added to a won bid');
    // A matched-L1 win is limited to the awarded quantity
    const offer = await this.prisma.matchingOffer.findUnique({ where: { tenderId: t.id } });
    const cap = t.state === 'WON_MATCHED' ? offer?.quantityAwarded ?? null : null;
    const quantity = dto.quantity ?? cap ?? t.quantity ?? null;
    if (cap && quantity && quantity > cap) throw new BadRequestException(`This bid was won on a matching offer for ${cap}; the supply order can't be for more`);
    if (t.supplyOrder) throw new ConflictException(`${t.bidNo} already has a supply order`);
    if (!file) throw new BadRequestException('Attach the supply order PDF');
    if (!isPdf(file.buffer)) throw new BadRequestException(`${file.originalname} is not a PDF`);

    let lines = parseLines(dto.linesJson);
    if (dto.erpBomName) {
      const bom = await this.erp.bom(dto.erpBomName, user);
      lines = bom.lines;
    }
    // The Final BOM may already be in (it opens at L1 in the reverse auction): it becomes the delivery list
    if (!lines.length) {
      lines = (await this.prisma.finalBomLine.findMany({ where: { tenderId: t.id }, orderBy: { position: 'asc' } }))
        .map((l) => ({ section: l.section, item: l.item, orderedQty: l.orderedQty }));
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
          transitDays: transit, dispatchBy: dispatchBy(by, transit), erpBomName: dto.erpBomName || t.finalBomErpName || null,
          stage: 'DELIVERY', createdById: user.id,
          gemContractNo: dto.gemContractNo?.trim() || null, quantity, orderValue: dto.orderValue ?? null, warrantyMonths: dto.warrantyMonths ?? null,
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
      await tx.tender.update({ where: { id: t.id }, data: { currentStep: 13, status: 'ORDER_RECEIVED' } });
      return o;
    });
    await this.done(t.id, 11, user);
    await this.erp.writeBack(order.id);
    await this.reminders.schedule({
      tenderId: t.id, userIds: [t.ownerId ?? t.createdById], date: by, event: 'DELIVER_BY',
      message: `Supply order ${order.orderNo} (${t.bidNo}) must be delivered by ${fmtIstDate(by)}`,
    });
    if (order.dispatchBy) {
      await this.reminders.schedule({
        tenderId: t.id, userIds: [t.ownerId ?? t.createdById], date: order.dispatchBy, event: 'DISPATCH_BY',
        message: `Supply order ${order.orderNo} (${t.bidNo}) must leave Surat by ${fmtIstDate(order.dispatchBy)}`,
      });
    }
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
        ...(dto.gemContractNo !== undefined ? { gemContractNo: dto.gemContractNo.trim() || null } : {}),
        ...(dto.orderValue !== undefined ? { orderValue: dto.orderValue } : {}),
        ...(dto.warrantyMonths !== undefined ? { warrantyMonths: dto.warrantyMonths } : {}),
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
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 13 } }),
      ...(o.delivery ? [] : [this.prisma.delivery.create({ data: { supplyOrderId: id } })]),
      ...(o.atp ? [] : [this.prisma.atp.create({ data: { supplyOrderId: id } })]),
    ]);
    await this.done(o.tender.id, 11, user);
  }

  /** Fills the deliverables from a Deliverables BOM in ERPNext (keeps delivered quantities of matching lines). */
  async pullBom(id: string, user: AuthUser, name: string) {
    const o = await this.load(id, user);
    if (!['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage)) throw new ConflictException('The deliverables can be changed until the order is completed');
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
    if (!['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage)) throw new ConflictException('The delivery can be changed until the order is completed');
    const deliveryId = o.delivery?.id ?? (await this.prisma.delivery.create({ data: { supplyOrderId: id } })).id;
    await this.prisma.$transaction([
      this.prisma.deliveryLine.deleteMany({ where: { deliveryId } }),
      this.prisma.deliveryLine.createMany({
        data: dto.lines.map((l) => ({
          deliveryId, section: l.section.trim().toUpperCase(), item: l.item.trim(), orderedQty: l.orderedQty, deliveredQty: l.deliveredQty ?? null,
        })),
      }),
    ]);
    // Keep the Final BOM the same list (sections, items, ordered quantities)
    await this.prisma.$transaction([
      this.prisma.finalBomLine.deleteMany({ where: { tenderId: o.tender.id } }),
      this.prisma.finalBomLine.createMany({
        data: dto.lines.map((l, i) => ({ tenderId: o.tender.id, section: l.section.trim().toUpperCase(), item: l.item.trim(), orderedQty: l.orderedQty, position: i })),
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
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 14 } }),
    ]);
    await this.done(o.tender.id, 13, user);
    // The ATP may already be in (it can be recorded alongside the delivery)
    await this.completeIfReady(id, user);
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.atp.edit] }, actorId: user.id, tenderId: o.tender.id,
      type: 'DELIVERY_DONE', message: `Delivery done for supply order ${o.orderNo} (${o.tender.bidNo}). Next: the ATP.`,
    });
  }

  // ───── step 13 · ATP ─────

  async saveAtp(id: string, user: AuthUser, dto: AtpDto) {
    const o = await this.load(id, user);
    if (!['DELIVERY', 'ATP', 'COMPLETED'].includes(o.stage)) throw new ConflictException(o.stage === 'SUPPLY_ORDER' ? 'Confirm the supply order first' : 'The ATP can no longer be changed');
    const countsErr = atpCountsError(dto.dronesTested, dto.dronesPassed);
    if (countsErr) throw new BadRequestException(countsErr);
    const at = new Date(dto.at);
    const clean = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];
    if (!clean(dto.techTeam).length && !clean(dto.salesTeam).length) throw new BadRequestException('Add who goes to the ATP');
    const changedTime = !o.atp?.at || o.atp.at.getTime() !== at.getTime() || o.atp.location !== dto.location.trim();
    await this.prisma.atp.upsert({
      where: { supplyOrderId: id },
      update: { at, location: dto.location.trim(), techTeam: clean(dto.techTeam), salesTeam: clean(dto.salesTeam), dronesTested: dto.dronesTested ?? null, dronesPassed: dto.dronesPassed ?? null, failureNote: dto.failureNote?.trim() || null },
      create: { supplyOrderId: id, at, location: dto.location.trim(), techTeam: clean(dto.techTeam), salesTeam: clean(dto.salesTeam), dronesTested: dto.dronesTested ?? null, dronesPassed: dto.dronesPassed ?? null, failureNote: dto.failureNote?.trim() || null },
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
        tenderId: o.tender.id, userIds: [o.tender.ownerId ?? o.tender.createdById], date: at, event: 'ATP',
        message: `ATP for supply order ${o.orderNo} at ${dto.location.trim()}, ${fmtIst(at)}`,
      });
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.atp.edit] }, actorId: user.id, tenderId: o.tender.id,
        type: 'ATP_SET', message: `ATP for ${o.orderNo} (${o.tender.bidNo}): ${fmtIst(at)} at ${dto.location.trim()}.`,
      });
    }
    await this.completeIfReady(id, user);
  }

  /** Completes the ATP by hand, for orders whose details and files were all in before the rules changed. */
  async completeAtp(id: string, user: AuthUser) {
    const o = await this.load(id, user);
    if (o.stage !== 'ATP') throw new ConflictException(o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY' ? 'Mark the delivery done first' : 'The ATP is already complete');
    const types = new Set((await this.prisma.tenderDocument.findMany({ where: { supplyOrderId: id }, select: { type: true } })).map((d) => d.type));
    const missing = atpMissing(this.facts(o, types).atp);
    if (missing.length) throw new BadRequestException(`Before completing the ATP, add: ${missing.join(', ')}`);
    await this.completeIfReady(id, user);
  }

  /** Attaching the drone acceptance certificate (with the ATP details in) marks the order Completed. */
  private async completeIfReady(id: string, user: AuthUser) {
    const o = await this.prisma.supplyOrder.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE });
    if (o.stage !== 'ATP') return;
    const cert = await this.prisma.tenderDocument.findFirst({ where: { supplyOrderId: id, type: 'ATP_CERTIFICATE' }, orderBy: { uploadedAt: 'desc' } });
    const types = new Set((await this.prisma.tenderDocument.findMany({ where: { supplyOrderId: id }, select: { type: true } })).map((d) => d.type));
    const facts = this.facts(o, types);
    if (atpMissing(facts.atp).length) return;
    const now = new Date();
    // Warranty starts at ATP acceptance
    const warrantyEndsOn = o.warrantyMonths ? addMonths(now, o.warrantyMonths) : null;
    const warrantyStartsOn = now;
    await this.prisma.$transaction([
      this.prisma.atp.update({ where: { supplyOrderId: id }, data: { completedAt: now, certificateDocId: cert!.id } }),
      this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'COMPLETED', warrantyEndsOn, warrantyStartsOn } }),
      this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 15 } }),
    ]);
    await this.done(o.tender.id, 14, user);
    if (warrantyEndsOn) {
      await this.reminders.schedule({
        tenderId: o.tender.id, userIds: [o.tender.ownerId ?? o.tender.createdById], date: warrantyEndsOn, event: 'WARRANTY_END',
        message: `Warranty for supply order ${o.orderNo} (${o.tender.bidNo}) ends on ${fmtIstDate(warrantyEndsOn)}`,
      });
    }
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.payment.edit] }, actorId: user.id, tenderId: o.tender.id,
      email: true, type: 'ORDER_COMPLETED', message: `Supply order ${o.orderNo} (${o.tender.bidNo}) is completed: ATP passed. Next: CRAC and invoice.`,
    });
  }

  // ───── step 15 · CRAC and invoice ─────

  async invoice(id: string, user: AuthUser, dto: InvoiceDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'COMPLETED' && o.stage !== 'INVOICED' && o.stage !== 'PAYMENT_RECEIVED') throw new ConflictException('CRAC and invoice open once the order is completed (ATP certificate attached)');
    if (dto.expectedPaymentOn && dto.expectedPaymentOn < dto.invoiceDate) throw new BadRequestException('The expected payment date cannot be before the invoice date');
    // CRAC: the recorded CRAC (actual, else expected), else 60 days after acceptance
    const cracDate = dto.cracDate ? new Date(dto.cracDate) : o.cracOn ?? o.cracExpectedOn ?? addDays(o.atp?.completedAt ?? new Date(), CRAC_DAYS);
    const data = {
      cracDate, invoiceNo: dto.invoiceNo.trim(), invoiceDate: new Date(dto.invoiceDate),
      expectedPaymentOn: dto.expectedPaymentOn ? new Date(dto.expectedPaymentOn) : null, amount: dto.amount ?? null,
      docId: (await this.prisma.tenderDocument.findFirst({ where: { supplyOrderId: id, type: 'INVOICE_DOCUMENT' }, orderBy: { uploadedAt: 'desc' } }))?.id ?? null,
    };
    const first = o.stage === 'COMPLETED';
    await this.prisma.$transaction([
      this.prisma.invoice.upsert({ where: { supplyOrderId: id }, update: data, create: { ...data, supplyOrderId: id, recordedById: user.id } }),
      ...(first ? [
        this.prisma.supplyOrder.update({ where: { id }, data: { stage: 'INVOICED' } }),
        this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 16 } }),
      ] : []),
    ]);
    if (first) await this.done(o.tender.id, 15, user);
    else await this.log(o.tender.id, user, 'INVOICE_UPDATED', { invoiceNo: dto.invoiceNo });
    // A changed amount can settle the order, or reopen one marked paid
    const total = dto.amount ?? (o.orderValue == null ? null : Number(o.orderValue));
    const now = settlement(total, o.payments.map((p) => ({ amount: Number(p.amount), deductions: p.deductions.map((d) => ({ amount: Number(d.amount), status: d.status })) })));
    if (!first) {
      const last = o.payments.at(-1)?.receivedOn ?? new Date();
      await this.applySettlement(o, user, now.settled, last);
    }
    // One "payment expected" reminder per invoice: the old one goes, and none once paid
    await this.reminders.cancel(o.tender.id, 'Payment for invoice ');
    if (data.expectedPaymentOn && !now.settled) {
      await this.reminders.schedule({ tenderId: o.tender.id, userIds: [user.id], date: data.expectedPaymentOn, event: 'PAYMENT_EXPECTED', message: `Payment for invoice ${data.invoiceNo} (${o.tender.bidNo}) is expected today` });
    }
  }

  /** CRAC on its own: planned date, actual date (when the buyer issues it) and reference. */
  async saveCrac(id: string, user: AuthUser, dto: CracDto) {
    const o = await this.load(id, user);
    if (!['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage)) throw new ConflictException('The CRAC opens once the order is completed (ATP done)');
    const actualOn = dto.actualOn ? new Date(dto.actualOn) : null;
    if (actualOn && actualOn.getTime() > Date.now() + 86_400_000) throw new BadRequestException('The actual CRAC date cannot be in the future');
    await this.prisma.supplyOrder.update({
      where: { id },
      data: { cracExpectedOn: dto.expectedOn ? new Date(dto.expectedOn) : null, cracOn: actualOn, cracNumber: dto.number?.trim() || null },
    });
    // Keep the invoice's CRAC date in step
    if (o.invoice && (actualOn || dto.expectedOn)) await this.prisma.invoice.update({ where: { supplyOrderId: id }, data: { cracDate: actualOn ?? new Date(dto.expectedOn!) } });
    await this.log(o.tender.id, user, 'CRAC_SAVED', { order: o.orderNo, actualOn: dto.actualOn ?? null, number: dto.number ?? null });
  }

  // ───── step 16 · payment ─────

  /** Invoice amount the payments settle: the invoiced amount, else the order value. */
  private invoiceTotal(o: { invoice: { amount: unknown } | null; orderValue: unknown }) {
    const v = o.invoice?.amount ?? o.orderValue;
    return v == null ? null : Number(v);
  }

  /**
   * Step 16: record one bank credit (or correct one, with paymentId). Several credits can settle an
   * invoice; the order moves to Payment received once credits plus accepted deductions cover it.
   */
  async payment(id: string, user: AuthUser, dto: PaymentDto, paymentId?: string) {
    const o = await this.load(id, user);
    if (o.stage !== 'INVOICED' && o.stage !== 'PAYMENT_RECEIVED') throw new ConflictException(o.stage === 'COMPLETED' ? 'Record the invoice first' : 'Payment opens once the invoice is raised');
    const current = paymentId ? o.payments.find((p) => p.id === paymentId) : null;
    if (paymentId && !current) throw new NotFoundException();
    const receivedOn = new Date(dto.receivedOn);
    if (receivedOn.getTime() > Date.now() + 86_400_000) throw new BadRequestException('The bank credit date can’t be in the future');
    const bankRef = dto.bankRef.toUpperCase();
    if (o.payments.some((p) => p.id !== paymentId && p.bankRef.toUpperCase() === bankRef)) throw new BadRequestException('This bank reference (UTR) is already recorded on this order');
    const deductions = (dto.deductions ?? []).filter((d) => d.amount > 0);
    const others = o.payments.filter((p) => p.id !== paymentId).map((p) => ({ amount: Number(p.amount), deductions: p.deductions.map((d) => ({ amount: Number(d.amount), status: d.status })) }));
    const total = this.invoiceTotal(o);
    const before = settlement(total, others);
    if (before.balance != null && dto.amount + deductions.reduce((n, d) => n + d.amount, 0) > before.balance + 1) {
      throw new BadRequestException(`The bank credit and deductions come to more than the ₹${before.balance.toLocaleString('en-IN')} still outstanding`);
    }
    const data = {
      receivedOn, amount: dto.amount, bankRef, amountExpected: total,
      deductions: { create: deductions.map((d) => ({ type: d.type, amount: d.amount, status: d.status ?? 'PENDING', note: d.note?.trim() || null })) },
    };
    if (current) {
      await this.prisma.$transaction([
        this.prisma.deduction.deleteMany({ where: { paymentId: current.id } }),
        this.prisma.payment.update({ where: { id: current.id }, data }),
      ]);
      await this.log(o.tender.id, user, 'PAYMENT_CORRECTED', { order: o.orderNo, bankRef, amount: dto.amount });
    } else {
      await this.prisma.payment.create({ data: { ...data, supplyOrderId: id, recordedById: user.id } });
      await this.log(o.tender.id, user, 'PAYMENT_RECORDED', { order: o.orderNo, bankRef, amount: dto.amount });
    }
    const after = settlement(total, [...others, { amount: dto.amount, deductions: deductions.map((d) => ({ amount: d.amount, status: d.status ?? 'PENDING' })) }]);
    await this.applySettlement(o, user, after.settled, receivedOn);
    return { balance: after.balance, settled: after.settled };
  }

  /** Accept or reject-to-pending a deduction under review. */
  async setDeductionStatus(id: string, deductionId: string, user: AuthUser, status: 'PENDING' | 'ACCEPTED') {
    const o = await this.load(id, user);
    const d = o.payments.flatMap((p) => p.deductions).find((x) => x.id === deductionId);
    if (!d) throw new NotFoundException();
    await this.prisma.deduction.update({ where: { id: deductionId }, data: { status } });
    await this.log(o.tender.id, user, 'DEDUCTION_' + status, { order: o.orderNo, type: d.type, amount: Number(d.amount) });
    const fresh = await this.load(id, user);
    const s = settlement(this.invoiceTotal(fresh), fresh.payments.map((p) => ({ amount: Number(p.amount), deductions: p.deductions.map((x) => ({ amount: Number(x.amount), status: x.status })) })));
    await this.applySettlement(fresh, user, s.settled, new Date());
  }

  /** Moves the order to Payment received when settled, and back to Invoiced if a correction reopens it. */
  private async applySettlement(o: { id: string; stage: Stage; orderNo: string | null; tender: { id: string; bidNo: string; ownerId: string | null; createdById: string } }, user: AuthUser, settled: boolean, on: Date) {
    if (settled && o.stage === 'INVOICED') {
      await this.prisma.$transaction([
        this.prisma.supplyOrder.update({ where: { id: o.id }, data: { stage: 'PAYMENT_RECEIVED' } }),
        this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: PAID } }),
      ]);
      await this.done(o.tender.id, 16, user);
      await this.reminders.cancel(o.tender.id, 'Payment for invoice '); // paid, so "payment expected today" is no longer needed
      await this.notifications.notify({
        target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById] }, actorId: user.id, tenderId: o.tender.id,
        type: 'PAYMENT_RECEIVED', message: `Payment settled for supply order ${o.orderNo} (${o.tender.bidNo}) on ${fmtIstDate(on)}.`,
      });
    } else if (!settled && o.stage === 'PAYMENT_RECEIVED') {
      await this.prisma.$transaction([
        this.prisma.supplyOrder.update({ where: { id: o.id }, data: { stage: 'INVOICED' } }),
        this.prisma.tender.update({ where: { id: o.tender.id }, data: { currentStep: 16 } }),
      ]);
      await this.log(o.tender.id, user, 'PAYMENT_REOPENED', { order: o.orderNo });
    }
  }

  // ───── step 12 · ePBG (Accounts; alongside delivery) ─────

  async saveEpbg(id: string, user: AuthUser, dto: EpbgDto) {
    const o = await this.load(id, user);
    if (o.stage === 'SUPPLY_ORDER') throw new ConflictException('Confirm the supply order first');
    const doc = await this.prisma.tenderDocument.findFirst({ where: { supplyOrderId: id, type: 'EPBG_DOCUMENT' }, orderBy: { uploadedAt: 'desc' } });
    const data = { number: dto.number.trim(), bank: dto.bank.trim(), amount: dto.amount, submittedOn: new Date(dto.submittedOn), validUntil: new Date(dto.validUntil), docId: doc?.id ?? null };
    const first = !o.epbg;
    await this.prisma.epbg.upsert({ where: { supplyOrderId: id }, update: data, create: { ...data, supplyOrderId: id, recordedById: user.id } });
    if (first) await this.done(o.tender.id, 12, user);
    else await this.log(o.tender.id, user, 'EPBG_UPDATED', { number: dto.number });
    // Reminder 60 days before the ePBG expires
    await this.reminders.cancel(o.tender.id, `ePBG ${o.epbg?.number ?? ''}`);
    await this.reminders.schedule({
      tenderId: o.tender.id, userIds: [user.id], date: data.validUntil, event: 'EPBG_EXPIRY',
      message: `ePBG ${data.number} for ${o.orderNo} (${o.tender.bidNo}) expires on ${fmtIstDate(data.validUntil)}`,
    });
  }

  // ───── step 13 · delivery: lots, extensions, quantity changes ─────

  private openForDelivery(o: { stage: Stage }) {
    if (!['SUPPLY_ORDER', 'DELIVERY', 'ATP'].includes(o.stage)) throw new ConflictException('The delivery can be changed until the order is completed');
  }

  /** Lots split the order's units: together they may not go over the order quantity. */
  private checkLotQty(o: { quantity: number | null; tender: { quantity: number | null }; consignments: { id: string; qty: number }[] }, qty: number, skipId?: string) {
    const total = o.quantity ?? o.tender.quantity;
    if (total == null) return;
    const inLots = o.consignments.filter((c) => c.id !== skipId).reduce((n, c) => n + c.qty, 0);
    if (inLots + qty > total) throw new BadRequestException(`Only ${Math.max(0, total - inLots)} of ${total} units are not in a lot yet`);
  }

  async addConsignment(id: string, user: AuthUser, dto: ConsignmentDto) {
    const o = await this.load(id, user);
    this.openForDelivery(o);
    const lot = dto.lot ?? (o.consignments.reduce((m, c) => Math.max(m, c.lot), 0) + 1);
    this.checkLotQty(o, dto.qty);
    const c = await this.prisma.consignment.create({
      data: {
        supplyOrderId: id, lot, qty: dto.qty, status: dto.status, dispatchDate: dto.dispatchDate ? new Date(dto.dispatchDate) : null,
        deliveredOn: dto.status === 'DELIVERED' ? (dto.deliveredOn ? new Date(dto.deliveredOn) : new Date()) : null,
      },
    });
    await this.log(o.tender.id, user, 'LOT_ADDED', { order: o.orderNo, lot, qty: dto.qty, status: dto.status });
    return { id: c.id };
  }

  async updateConsignment(id: string, cid: string, user: AuthUser, dto: ConsignmentDto) {
    const o = await this.load(id, user);
    this.openForDelivery(o);
    const c = o.consignments.find((x) => x.id === cid);
    if (!c) throw new NotFoundException();
    this.checkLotQty(o, dto.qty, cid);
    await this.prisma.consignment.update({
      where: { id: cid },
      data: {
        lot: dto.lot ?? c.lot, qty: dto.qty, status: dto.status, dispatchDate: dto.dispatchDate ? new Date(dto.dispatchDate) : c.dispatchDate,
        deliveredOn: dto.status === 'DELIVERED' ? (dto.deliveredOn ? new Date(dto.deliveredOn) : c.deliveredOn ?? new Date()) : null,
      },
    });
    await this.log(o.tender.id, user, 'LOT_UPDATED', { order: o.orderNo, lot: c.lot, status: dto.status });
  }

  async deleteConsignment(id: string, cid: string, user: AuthUser) {
    const o = await this.load(id, user);
    this.openForDelivery(o);
    if (!o.consignments.some((x) => x.id === cid)) throw new NotFoundException();
    await this.prisma.consignment.delete({ where: { id: cid } });
  }

  /** A request to extend the delivery period; once approved, deliver-by (and dispatch-by) move. LD from the order value. */
  async saveExtension(id: string, user: AuthUser, dto: ExtensionDto, extId?: string) {
    const o = await this.load(id, user);
    this.openForDelivery(o);
    const newBy = new Date(dto.newDeliverBy);
    const ldAmount = dto.ldPercent != null && o.orderValue != null ? Math.round(Number(o.orderValue) * dto.ldPercent) / 100 : null;
    const data = { requestedOn: new Date(dto.requestedOn), newDeliverBy: newBy, approved: dto.approved ?? null, ldPercent: dto.ldPercent ?? null, ldAmount, note: dto.note?.trim() || null };
    if (extId && !o.extensions.some((e) => e.id === extId)) throw new NotFoundException();
    await this.prisma.$transaction([
      extId ? this.prisma.deliveryExtension.update({ where: { id: extId }, data }) : this.prisma.deliveryExtension.create({ data: { ...data, supplyOrderId: id } }),
      ...(dto.approved ? [this.prisma.supplyOrder.update({ where: { id }, data: { deliverBy: newBy, dispatchBy: dispatchBy(newBy, o.transitDays) } })] : []),
    ]);
    await this.log(o.tender.id, user, 'DELIVERY_EXTENSION', { order: o.orderNo, newDeliverBy: dto.newDeliverBy, approved: dto.approved, ldPercent: dto.ldPercent });
  }

  /**
   * The buyer changes the quantity within the contract's limit: order value (per unit), ePBG amount (5%),
   * the deliverables and, if given, deliver-by follow. Logged.
   */
  async quantityChange(id: string, user: AuthUser, dto: QuantityChangeDto) {
    const o = await this.load(id, user);
    if (o.stage !== 'SUPPLY_ORDER' && o.stage !== 'DELIVERY' && o.stage !== 'ATP') throw new ConflictException('The quantity can be changed until the ATP is done');
    const before = o.quantity ?? o.tender.quantity;
    if (!before) throw new BadRequestException('Enter the order quantity first (Edit order)');
    if (dto.qtyAfter === before) throw new BadRequestException('The quantity is the same');
    const scaled = scaleForQuantity(before, dto.qtyAfter, o.orderValue != null ? Number(o.orderValue) : null, o.delivery?.lines ?? []);
    const letter = await this.prisma.tenderDocument.findFirst({ where: { supplyOrderId: id, type: 'BUYER_LETTER' }, orderBy: { uploadedAt: 'desc' } });
    const newBy = dto.newDeliverBy ? new Date(dto.newDeliverBy) : null;
    await this.prisma.$transaction([
      this.prisma.quantityChange.create({
        data: { supplyOrderId: id, changedOn: new Date(dto.changedOn), qtyBefore: before, qtyAfter: dto.qtyAfter, newDeliverBy: newBy, buyerLetterDocId: letter?.id ?? null, byUserId: user.id },
      }),
      this.prisma.supplyOrder.update({
        where: { id },
        data: { quantity: dto.qtyAfter, orderValue: scaled.orderValue, ...(newBy ? { deliverBy: newBy, dispatchBy: dispatchBy(newBy, o.transitDays) } : {}) },
      }),
      ...(o.delivery?.lines ?? []).map((l, i) => this.prisma.deliveryLine.update({ where: { id: l.id }, data: { orderedQty: scaled.lines[i]! } })),
      ...(o.epbg && scaled.orderValue != null ? [this.prisma.epbg.update({ where: { supplyOrderId: id }, data: { amount: epbgAmount(scaled.orderValue, Number(o.tender.epbgPercent ?? 5)) } })] : []),
    ]);
    await this.log(o.tender.id, user, 'QUANTITY_CHANGED', { order: o.orderNo, before, after: dto.qtyAfter, orderValue: scaled.orderValue });
    await this.notifications.notify({
      target: { roles: ['Admin'], userIds: [o.tender.ownerId ?? o.tender.createdById], permissions: [P.epbg.edit] }, actorId: user.id, tenderId: o.tender.id,
      type: 'QUANTITY_CHANGED', message: `Quantity on ${o.orderNo} (${o.tender.bidNo}) changed from ${before} to ${dto.qtyAfter}.${o.epbg ? ' The ePBG amount was updated.' : ''}`,
    });
  }

  /** Step 14: the performance certificate has been asked from the buyer (it is attached when it arrives). */
  /** Warranty: duration, start (default: ATP acceptance) and remarks; the end date and its reminder follow. */
  async saveWarranty(id: string, user: AuthUser, dto: WarrantyDto) {
    const o = await this.load(id, user);
    if (!['COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage)) throw new ConflictException('The warranty starts once the ATP is done');
    const startsOn = new Date(dto.startsOn);
    const endsOn = addMonths(startsOn, dto.months);
    await this.prisma.supplyOrder.update({ where: { id }, data: { warrantyMonths: dto.months, warrantyStartsOn: startsOn, warrantyEndsOn: endsOn, warrantyNote: dto.note?.trim() || null } });
    await this.reminders.cancel(o.tender.id, `Warranty for supply order ${o.orderNo}`);
    await this.reminders.schedule({
      tenderId: o.tender.id, userIds: [o.tender.ownerId ?? o.tender.createdById], date: endsOn, event: 'WARRANTY_END',
      message: `Warranty for supply order ${o.orderNo} (${o.tender.bidNo}) ends on ${fmtIstDate(endsOn)}`,
    });
    await this.log(o.tender.id, user, 'WARRANTY_SAVED', { order: o.orderNo, months: dto.months, endsOn: fmtIstDate(endsOn) });
  }

  /** Performance certificate: asked on, next follow-up, received on and remarks. */
  async savePerfCert(id: string, user: AuthUser, dto: PerfCertDto) {
    const o = await this.load(id, user);
    if (!o.atp || !['ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage)) throw new ConflictException('The performance certificate is asked for after the ATP');
    const tomorrow = Date.now() + 86_400_000;
    const at = (s?: string) => (s ? new Date(s) : null);
    const requestedOn = at(dto.requestedOn), followUpOn = at(dto.followUpOn), receivedOn = at(dto.receivedOn);
    if ((requestedOn && requestedOn.getTime() > tomorrow) || (receivedOn && receivedOn.getTime() > tomorrow)) throw new BadRequestException('Request and receipt dates cannot be in the future');
    if (requestedOn && followUpOn && followUpOn < requestedOn) throw new BadRequestException('The follow-up cannot be before the request');
    if (requestedOn && receivedOn && receivedOn < requestedOn) throw new BadRequestException('It cannot be received before it was asked for');
    await this.prisma.atp.update({
      where: { supplyOrderId: id },
      data: { perfCertRequestedOn: requestedOn, perfCertFollowUpOn: receivedOn ? null : followUpOn, perfCertReceivedOn: receivedOn, perfCertNote: dto.note?.trim() || null },
    });
    await this.reminders.cancel(o.tender.id, `Follow up the performance certificate for ${o.orderNo}`);
    if (followUpOn && !receivedOn && followUpOn.getTime() > Date.now()) {
      await this.reminders.schedule({ tenderId: o.tender.id, userIds: [user.id], date: followUpOn, message: `Follow up the performance certificate for ${o.orderNo} (${o.tender.bidNo}) with the buyer` });
    }
    await this.log(o.tender.id, user, 'PERF_CERT_SAVED', { order: o.orderNo, requestedOn: dto.requestedOn ?? null, receivedOn: dto.receivedOn ?? null });
  }

  async perfCertRequested(id: string, user: AuthUser) {
    const o = await this.load(id, user);
    if (!['ATP', 'COMPLETED', 'INVOICED', 'PAYMENT_RECEIVED'].includes(o.stage)) throw new ConflictException('The performance certificate is asked for at the ATP');
    await this.prisma.atp.updateMany({ where: { supplyOrderId: id }, data: { perfCertRequestedOn: new Date() } });
    await this.log(o.tender.id, user, 'PERF_CERT_REQUESTED', { order: o.orderNo });
  }

  // ───── documents ─────

  async uploadDocuments(id: string, user: AuthUser, type: (typeof ORDER_DOC_TYPES)[number], files: Express.Multer.File[], titles: string[], consignmentId?: string, paymentId?: string) {
    const rule = DOC_RULES[type];
    if (!user.permissions.includes(rule.edit)) throw new ForbiddenException('You do not have permission for this action');
    const o = await this.load(id, user);
    if (!rule.stages.includes(o.stage)) throw new ConflictException(`These documents can be added at the ${rule.stages.map((s) => STAGE_LABEL[s]).join(' or ')} stage only`);
    if (!files?.length) throw new BadRequestException('Choose at least one file');
    if (consignmentId && (type !== 'DELIVERY_CHALLAN' || !o.consignments.some((c) => c.id === consignmentId))) throw new BadRequestException('Lot not found');
    if (paymentId && (type !== 'PAYMENT_DOCUMENT' || !o.payments.some((p) => p.id === paymentId))) throw new BadRequestException('Payment record not found');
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
    if (type === 'DELIVERY_CHALLAN' && consignmentId) {
      await this.prisma.consignment.update({ where: { id: consignmentId }, data: { challanDocId: lastId } });
    }
    if (type === 'PAYMENT_DOCUMENT' && paymentId) {
      const ids = (await this.prisma.tenderDocument.findMany({ where: { supplyOrderId: id, type, fileName: { in: files.map((f) => f.originalname) } }, orderBy: { uploadedAt: 'desc' }, take: files.length, select: { id: true } })).map((d) => d.id);
      const p = o.payments.find((x) => x.id === paymentId)!;
      await this.prisma.payment.update({ where: { id: paymentId }, data: { docIds: [...new Set([...(p.docIds ?? []), ...ids])] } });
    }
    if (type === 'PERFORMANCE_CERTIFICATE') {
      await this.prisma.atp.updateMany({ where: { supplyOrderId: id }, data: { perfCertDocId: lastId } });
      // Attaching it means it was received (today, unless a date was recorded)
      await this.prisma.atp.updateMany({ where: { supplyOrderId: id, perfCertReceivedOn: null }, data: { perfCertReceivedOn: new Date(), perfCertFollowUpOn: null } });
    }
    if (type === 'ATP_CERTIFICATE' || type === 'TRAINING_SHEET') await this.completeIfReady(id, user);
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

  private access(t: { currentStep: number; state: string; ownerId: string | null; createdById: string; projectManagerId: string | null; tecAttendees: { userId: string }[]; prebidAttendees: { userId: string }[]; coWorkers?: { userId: string }[]; techAssigneeId?: string | null }, actorIds: string[]) {
    return {
      currentStep: t.currentStep, state: t.state, ownerId: t.ownerId, createdById: t.createdById, projectManagerId: t.projectManagerId,
      tecAttendeeIds: t.tecAttendees.map((a) => a.userId), prebidAttendeeIds: t.prebidAttendees.map((a) => a.userId), actorIds,
      coWorkerIds: (t.coWorkers ?? []).map((c) => c.userId), techAssigneeId: t.techAssigneeId ?? null,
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
    o: {
      delivery: { lines: { orderedQty: number; deliveredQty: number | null }[] } | null;
      atp: { at: Date | null; location: string | null; dronesTested: number | null; dronesPassed: number | null } | null;
      consignments?: { qty: number; status: string; challanDocId: string | null }[]; quantity?: number | null;
    },
    types: Set<DocumentType>,
  ) {
    return {
      delivery: {
        challan: types.has('DELIVERY_CHALLAN'), acceptanceLetter: types.has('ACCEPTANCE_LETTER'), trainingSheet: types.has('TRAINING_SHEET'),
        lines: o.delivery?.lines ?? [],
        consignments: (o.consignments ?? []).map((c) => ({ qty: c.qty, status: c.status, challan: !!c.challanDocId })),
        orderQty: o.quantity ?? null,
      },
      atp: {
        at: o.atp?.at ?? null, location: o.atp?.location ?? null, dronesTested: o.atp?.dronesTested ?? null, dronesPassed: o.atp?.dronesPassed ?? null,
        certificate: types.has('ATP_CERTIFICATE'), trainingSheet: types.has('TRAINING_SHEET'),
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
  constructor(private orders: OrdersService, private extraction: ExtractionService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.orders.list(u);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.get(id, u);
  }

  /** Reads the chosen supply order PDF so the form can fill itself in; nothing is saved. */
  @Post('read-pdf')
  @HttpCode(200)
  @RequirePermissions(P.supplyOrders.edit)
  @UseInterceptors(FileInterceptor('file', PDF_LIMIT))
  readPdf(@UploadedFile() file?: Express.Multer.File) {
    if (!file || !isPdf(file.buffer)) throw new BadRequestException('Choose the supply order PDF');
    return this.extraction.readOrder(file.buffer);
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

  // Step 13: deliverables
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

  // Step 14
  @Put(':id/atp')
  @HttpCode(204)
  @RequirePermissions(P.atp.edit)
  atp(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: AtpDto) {
    return this.orders.saveAtp(id, u, dto);
  }

  @Post(':id/atp/complete')
  @HttpCode(204)
  @RequirePermissions(P.atp.edit)
  completeAtp(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.completeAtp(id, u);
  }

  // Step 12
  @Put(':id/epbg')
  @HttpCode(204)
  @RequirePermissions(P.epbg.edit)
  epbg(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: EpbgDto) {
    return this.orders.saveEpbg(id, u, dto);
  }

  // Step 13: lots, extensions, quantity changes
  @Post(':id/consignments')
  @RequirePermissions(P.delivery.edit)
  addLot(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ConsignmentDto) {
    return this.orders.addConsignment(id, u, dto);
  }

  @Patch(':id/consignments/:cid')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  updateLot(@Param('id') id: string, @Param('cid') cid: string, @CurrentUser() u: AuthUser, @Body() dto: ConsignmentDto) {
    return this.orders.updateConsignment(id, cid, u, dto);
  }

  @Delete(':id/consignments/:cid')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  deleteLot(@Param('id') id: string, @Param('cid') cid: string, @CurrentUser() u: AuthUser) {
    return this.orders.deleteConsignment(id, cid, u);
  }

  @Post(':id/extensions')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  addExtension(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ExtensionDto) {
    return this.orders.saveExtension(id, u, dto);
  }

  @Patch(':id/extensions/:eid')
  @HttpCode(204)
  @RequirePermissions(P.delivery.edit)
  updateExtension(@Param('id') id: string, @Param('eid') eid: string, @CurrentUser() u: AuthUser, @Body() dto: ExtensionDto) {
    return this.orders.saveExtension(id, u, dto, eid);
  }

  @Post(':id/quantity-changes')
  @HttpCode(204)
  @RequirePermissions(P.supplyOrders.edit)
  quantityChange(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: QuantityChangeDto) {
    return this.orders.quantityChange(id, u, dto);
  }

  @Put(':id/warranty')
  @HttpCode(204)
  @RequirePermissions(P.supplyOrders.edit)
  warranty(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: WarrantyDto) {
    return this.orders.saveWarranty(id, u, dto);
  }

  @Put(':id/perf-cert')
  @HttpCode(204)
  @RequirePermissions(P.atp.edit)
  perfCertSave(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: PerfCertDto) {
    return this.orders.savePerfCert(id, u, dto);
  }

  @Post(':id/perf-cert-requested')
  @HttpCode(204)
  @RequirePermissions(P.atp.edit)
  perfCert(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.orders.perfCertRequested(id, u);
  }

  // Step 15
  @Put(':id/crac')
  @HttpCode(204)
  @RequirePermissions(P.payment.edit)
  crac(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CracDto) {
    return this.orders.saveCrac(id, u, dto);
  }

  @Put(':id/invoice')
  @HttpCode(204)
  @RequirePermissions(P.payment.edit)
  invoice(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: InvoiceDto) {
    return this.orders.invoice(id, u, dto);
  }

  // Step 16
  @Post(':id/payment')
  @RequirePermissions(P.payment.edit)
  payment(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: PaymentDto) {
    return this.orders.payment(id, u, dto);
  }

  @Put(':id/payments/:pid')
  @RequirePermissions(P.payment.edit)
  correctPayment(@Param('id') id: string, @Param('pid') pid: string, @CurrentUser() u: AuthUser, @Body() dto: PaymentDto) {
    return this.orders.payment(id, u, dto, pid);
  }

  @Patch(':id/deductions/:did')
  @HttpCode(204)
  @RequirePermissions(P.payment.edit)
  deductionStatus(@Param('id') id: string, @Param('did') did: string, @CurrentUser() u: AuthUser, @Body() dto: DeductionStatusDto) {
    return this.orders.setDeductionStatus(id, did, u, dto.status);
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
    return this.orders.uploadDocuments(id, u, dto.type, files, titles, dto.consignmentId, dto.paymentId);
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
