import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Post, Put, Query,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { RequiredText } from '../common/validation';
import { ALLOWED_MIME, MAX_FILE_BYTES } from '../documents/document-rules';
import { DocumentsModule, StorageService } from '../documents/documents.module';
import { contentMatches, sha256 } from '../documents/file-checks';
import { ErpService, IntegrationsModule } from '../integrations/integrations.module';
import { PrismaService } from '../prisma/prisma.module';
import { visibilityWhere } from '../tenders/visibility';

const MAX_QTY = 1_000_000;
export const FINAL_BOM_TITLE = 'Final BOM';

class BomLineDto {
  @RequiredText(60) section!: string;
  @RequiredText(300) item!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(MAX_QTY) orderedQty!: number;
  /** The line's name when it was loaded ("SECTION|item"), so a renamed line keeps its delivered quantity */
  @IsOptional() @IsString() @MaxLength(400) was?: string;
}
class BomDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => BomLineDto) lines!: BomLineDto[];
  /** ERPNext Deliverables BOM to link; null unlinks; left out keeps the current link */
  @IsOptional() @IsString() @MaxLength(140) erpBomName?: string | null;
}

/**
 * When the Final BOM opens for a bid: insideFPV is L1 in the reverse auction, or the bid is won,
 * or it has a supply order, whichever comes first.
 */
export function finalBomOpen(t: { state: string; raResult?: { closingRank: number | null } | null; supplyOrder?: unknown | null }): boolean {
  return t.raResult?.closingRank === 1 || t.state === 'WON' || t.state === 'WON_MATCHED' || !!t.supplyOrder;
}
/** Bids the Final BOM list looks at: L1 in the RA, won, or with a supply order (closed bids drop out unless they have an order). */
const OPEN_WHERE = {
  OR: [
    { raResult: { closingRank: 1 }, state: { in: ['OPEN', 'WON', 'WON_MATCHED'] as ('OPEN' | 'WON' | 'WON_MATCHED')[] } },
    { state: { in: ['WON', 'WON_MATCHED'] as ('WON' | 'WON_MATCHED')[] } },
    { supplyOrder: { isNot: null } },
  ],
};

@Injectable()
export class FinalBomService {
  constructor(private prisma: PrismaService, private storage: StorageService, private erp: ErpService) {}

  async list(user: AuthUser) {
    const rows = await this.prisma.tender.findMany({
      where: { AND: [OPEN_WHERE, visibilityWhere(user), { importBatchId: null }] },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, state: true, currentStep: true, finalBomErpName: true,
        owner: { select: { id: true, name: true } },
        raResult: { select: { closingRank: true, at: true } },
        finalBomLines: { select: { section: true, orderedQty: true } },
        documents: { where: { type: 'OTHER', title: FINAL_BOM_TITLE }, select: { id: true } },
        supplyOrder: {
          select: {
            id: true, orderNo: true, stage: true, deliverBy: true, quantity: true,
            delivery: { select: { doneAt: true, lines: { select: { section: true, orderedQty: true } } } },
          },
        },
      },
    });
    const bid = user.permissions.includes(P.bidUpload.view) || user.permissions.includes(P.supplyOrders.view);
    return rows.map((t) => {
      // Orders entered before the Final BOM page kept their list only on the delivery
      const lines: { section: string; orderedQty: number }[] = t.finalBomLines.length ? t.finalBomLines : t.supplyOrder?.delivery?.lines ?? [];
      return {
        tenderId: t.id, bidNo: t.bidNo, customerName: bid ? t.customerName : null, itemCategory: t.itemCategory,
        quantity: t.supplyOrder?.quantity ?? t.quantity, state: t.state, owner: t.owner,
        openedBy: t.supplyOrder ? 'Supply order' : t.raResult?.closingRank === 1 ? 'L1 in RA' : 'Won',
        order: t.supplyOrder ? { id: t.supplyOrder.id, orderNo: t.supplyOrder.orderNo, stage: t.supplyOrder.stage, deliverBy: t.supplyOrder.deliverBy } : null,
        bom: { sections: new Set(lines.map((l) => l.section)).size, items: lines.length, units: lines.reduce((a, l) => a + l.orderedQty, 0), file: t.documents.length > 0 },
        locked: !!t.supplyOrder?.delivery?.doneAt,
        erpBomName: t.finalBomErpName, erpLink: this.erp.link(t.finalBomErpName),
      };
    });
  }

  private async load(tenderId: string, user: AuthUser) {
    const t = await this.prisma.tender.findFirst({
      where: { AND: [{ id: tenderId }, visibilityWhere(user)] },
      select: {
        id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, state: true, finalBomErpName: true,
        raResult: { select: { closingRank: true } },
        finalBomLines: { orderBy: { position: 'asc' }, select: { section: true, item: true, orderedQty: true } },
        documents: { where: { type: 'OTHER', title: FINAL_BOM_TITLE }, orderBy: { uploadedAt: 'desc' }, select: { id: true, fileName: true, uploadedAt: true } },
        supplyOrder: {
          select: {
            id: true, orderNo: true, stage: true, quantity: true,
            delivery: { select: { id: true, doneAt: true, lines: { select: { section: true, item: true, orderedQty: true, deliveredQty: true } } } },
          },
        },
      },
    });
    if (!t) throw new NotFoundException();
    if (!finalBomOpen(t)) throw new ConflictException('The Final BOM opens once insideFPV is L1 in the reverse auction or there is a supply order');
    return t;
  }

  async get(tenderId: string, user: AuthUser) {
    const t = await this.load(tenderId, user);
    const delivered = new Map((t.supplyOrder?.delivery?.lines ?? []).map((l) => [`${l.section}|${l.item}`, l.deliveredQty]));
    const src: { section: string; item: string; orderedQty: number }[] = t.finalBomLines.length ? t.finalBomLines : t.supplyOrder?.delivery?.lines ?? [];
    const lines = src
      .map((l) => ({ section: l.section, item: l.item, orderedQty: l.orderedQty, deliveredQty: delivered.get(`${l.section}|${l.item}`) ?? null, key: `${l.section}|${l.item}` }));
    return {
      tenderId: t.id, bidNo: t.bidNo, customerName: t.customerName, itemCategory: t.itemCategory, quantity: t.supplyOrder?.quantity ?? t.quantity,
      order: t.supplyOrder ? { id: t.supplyOrder.id, orderNo: t.supplyOrder.orderNo, stage: t.supplyOrder.stage } : null,
      lines, files: t.documents, locked: !!t.supplyOrder?.delivery?.doneAt,
      erpBomName: t.finalBomErpName, erpLink: this.erp.link(t.finalBomErpName),
    };
  }

  /** Saves the Final BOM; with a supply order whose delivery isn't done, the delivery's list follows (delivered quantities kept). */
  async save(tenderId: string, user: AuthUser, dto: BomDto) {
    const t = await this.load(tenderId, user);
    if (t.supplyOrder?.delivery?.doneAt) throw new ConflictException('The delivery is already done, so the Final BOM can no longer change');
    const lines = dto.lines.map((l, i) => ({ section: l.section.trim().toUpperCase(), item: l.item.trim(), orderedQty: l.orderedQty, position: i }));
    // Delivered quantity per new line: an old line with the same name, else the name it had when loaded (renamed)
    const delivered = new Map((t.supplyOrder?.delivery?.lines ?? []).map((l) => [`${l.section}|${l.item}`, l.deliveredQty]));
    const keys = lines.map((l) => `${l.section}|${l.item}`);
    const used = new Set<string>();
    const from: (string | null)[] = keys.map((k) => (delivered.has(k) && !used.has(k) ? (used.add(k), k) : null));
    from.forEach((f, i) => {
      const was = dto.lines[i]!.was;
      if (!f && was && delivered.has(was) && !used.has(was)) { from[i] = was; used.add(was); }
    });
    const ops = [
      this.prisma.finalBomLine.deleteMany({ where: { tenderId } }),
      this.prisma.finalBomLine.createMany({ data: lines.map((l) => ({ tenderId, ...l })) }),
    ];
    const o = t.supplyOrder;
    if (o && (o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY')) {
      const deliveryId = o.delivery?.id ?? (await this.prisma.delivery.create({ data: { supplyOrderId: o.id } })).id;
      ops.push(
        this.prisma.deliveryLine.deleteMany({ where: { deliveryId } }),
        this.prisma.deliveryLine.createMany({
          data: lines.map((l, i) => ({ deliveryId, section: l.section, item: l.item, orderedQty: l.orderedQty, deliveredQty: (from[i] ? delivered.get(from[i]!) : null) ?? null })),
        }),
      );
    }
    // ERPNext Deliverables BOM link: kept on the bid, and on its supply order (written back to ERPNext)
    const link = dto.erpBomName === undefined ? undefined : dto.erpBomName?.trim() || null;
    if (link !== undefined) {
      ops.push(this.prisma.tender.update({ where: { id: tenderId }, data: { finalBomErpName: link } }) as never);
      if (o) ops.push(this.prisma.supplyOrder.update({ where: { id: o.id }, data: { erpBomName: link, erpSyncedAt: null, erpError: null } }) as never);
    }
    await this.prisma.$transaction(ops);
    if (link && o) await this.erp.writeBack(o.id);
    await this.prisma.activityLog.create({ data: { tenderId, userId: user.id, action: 'FINAL_BOM_SAVED', details: { lines: lines.length, erpBomName: link ?? null } } });
  }

  async upload(tenderId: string, user: AuthUser, file?: Express.Multer.File) {
    const t = await this.load(tenderId, user);
    if (!file) throw new BadRequestException('Choose the Final BOM file');
    if (!ALLOWED_MIME.includes(file.mimetype)) throw new BadRequestException(`${file.originalname}: use PDF, Word, Excel, JPG, PNG or ZIP`);
    if (!contentMatches(file.mimetype, file.buffer)) throw new BadRequestException(`${file.originalname} doesn't match its file type`);
    const key = await this.storage.upload(file, `orders/${t.id}`);
    const d = await this.prisma.tenderDocument.create({
      data: {
        tenderId: t.id, supplyOrderId: t.supplyOrder?.id ?? null, type: 'OTHER', stage: 'ORDER', title: FINAL_BOM_TITLE, fileName: file.originalname,
        fileUrl: key, mimeType: file.mimetype, size: file.size, sha256: sha256(file.buffer), uploadedById: user.id,
      },
    });
    await this.prisma.activityLog.create({ data: { tenderId, userId: user.id, action: 'DOCUMENTS_UPLOADED', details: { files: [file.originalname], title: FINAL_BOM_TITLE } } });
    return { id: d.id };
  }
}

@Controller('final-bom')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FinalBomController {
  constructor(private bom: FinalBomService, private erpSvc: ErpService) {}

  @Get()
  @RequirePermissions(P.finalBom.view)
  list(@CurrentUser() u: AuthUser) {
    return this.bom.list(u);
  }

  /** ERPNext Deliverables BOMs, for Final BOM editors (the order screens use the Integrations routes). */
  @Get('erp/boms')
  @RequirePermissions(P.finalBom.edit)
  erpSearch(@Query('q') q = '') {
    return this.erpSvc.search(q.slice(0, 80));
  }

  @Get('erp/boms/:name')
  @RequirePermissions(P.finalBom.edit)
  erpBom(@Param('name') name: string, @CurrentUser() u: AuthUser) {
    return this.erpSvc.bom(name, u);
  }

  @Get(':tenderId')
  @RequirePermissions(P.finalBom.view)
  get(@Param('tenderId') id: string, @CurrentUser() u: AuthUser) {
    return this.bom.get(id, u);
  }

  @Put(':tenderId')
  @HttpCode(204)
  @RequirePermissions(P.finalBom.edit)
  save(@Param('tenderId') id: string, @CurrentUser() u: AuthUser, @Body() dto: BomDto) {
    return this.bom.save(id, u, dto);
  }

  @Post(':tenderId/file')
  @RequirePermissions(P.finalBom.edit)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  upload(@Param('tenderId') id: string, @CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    return this.bom.upload(id, u, file);
  }
}

@Module({
  imports: [DocumentsModule, IntegrationsModule],
  controllers: [FinalBomController],
  providers: [FinalBomService],
})
export class FinalBomModule {}
