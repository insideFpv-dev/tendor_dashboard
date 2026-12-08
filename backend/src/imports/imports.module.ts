/**
 * Import past bids from Excel (brief v2, Part C 18; Admin): template, preview with ready / duplicate /
 * error counts, import, and undo for 7 days. Imported bids are closed records: no tasks, reminders
 * or invites. Missing customers and competitors can be created; they are listed for review.
 */
import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, Post, Res,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { nameKey } from '../migration/map-to-14-steps';
import { PrismaService } from '../prisma/prisma.module';
import { checkRows, IMPORT_FIELDS, suggestMapping, TEMPLATE_EXAMPLE, type CheckedRow, type Mapping } from './import-rules';
import { readCsv, readXlsx, writeXlsx } from './xlsx';

const UNDO_DAYS = 7;
const MAX_ROWS = 5000;

class ImportDto {
  @IsString() @MaxLength(2000) mapping!: string; // JSON: { bidNo: 0, customer: 1, … }
  @IsOptional() @IsIn(['true', 'false']) createMissing?: 'true' | 'false';
}

const STATUS = { WON: 'WON', WON_MATCHED: 'WON', LOST: 'LOST', NO_BID: 'NOT_BIDDING', CANCELLED: 'LOST', DISQUALIFIED: 'DISQUALIFIED' } as const;

@Injectable()
export class ImportsService {
  constructor(private prisma: PrismaService) {}

  private read(file?: Express.Multer.File): string[][] {
    if (!file) throw new BadRequestException('Choose the Excel file');
    const name = file.originalname.toLowerCase();
    let rows: string[][];
    try {
      rows = name.endsWith('.csv') ? readCsv(file.buffer.toString('utf8')) : readXlsx(file.buffer);
    } catch (e) {
      throw new BadRequestException(`${(e as Error).message}. Use the template (.xlsx) or a .csv file.`);
    }
    if (rows.length < 2) throw new BadRequestException('The file has no rows under the header');
    if (rows.length > MAX_ROWS + 1) throw new BadRequestException(`Up to ${MAX_ROWS} bids per import`);
    return rows;
  }

  private mapping(json: string): Mapping {
    let m: unknown;
    try { m = JSON.parse(json); } catch { throw new BadRequestException('Column mapping is not valid'); }
    const out: Mapping = {};
    for (const f of IMPORT_FIELDS) {
      const v = (m as Record<string, unknown>)?.[f.key];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 200) out[f.key] = v;
    }
    if (out.bidNo === undefined || out.result === undefined) throw new BadRequestException('Choose the columns for Bid No and Result');
    return out;
  }

  private async check(rows: string[][], mapping: Mapping) {
    const nos = rows.slice(1).map((r) => (r[mapping.bidNo!] ?? '').trim()).filter(Boolean);
    const existing = await this.prisma.tender.findMany({ where: { bidNo: { in: nos, mode: 'insensitive' } }, select: { bidNo: true } });
    return checkRows(rows, mapping, new Set(existing.map((t) => t.bidNo.toLowerCase())));
  }

  /** Customers / competitors named in ready rows that aren't in the lists yet */
  private async missing(checked: CheckedRow[]) {
    const ready = checked.filter((r) => r.status === 'ready');
    const custNames = [...new Map(ready.filter((r) => r.values.customer).map((r) => [nameKey(r.values.customer!), r.values.customer!])).entries()];
    const compNames = [...new Map(ready.filter((r) => r.values.l1Bidder).map((r) => [nameKey(r.values.l1Bidder!), r.values.l1Bidder!])).entries()];
    const custs = await this.prisma.customer.findMany({ where: { nameKey: { in: custNames.map(([k]) => k) } }, select: { nameKey: true } });
    const comps = await this.prisma.competitor.findMany({ select: { nameKey: true, aliases: true } });
    const known = new Set([...comps.map((c) => c.nameKey), ...comps.flatMap((c) => c.aliases.map(nameKey))]);
    return {
      customers: custNames.filter(([k]) => !custs.some((c) => c.nameKey === k)).map(([, n]) => n),
      competitors: compNames.filter(([k]) => !known.has(k)).map(([, n]) => n),
    };
  }

  /** Step 1: the header and a suggested mapping. */
  inspect(file?: Express.Multer.File) {
    const rows = this.read(file);
    return { header: rows[0], sample: rows.slice(1, 6), rowCount: rows.length - 1, suggested: suggestMapping(rows[0]!), fields: IMPORT_FIELDS.map(({ key, label, required }) => ({ key, label, required })) };
  }

  /** Step 2: every row checked with the chosen mapping. */
  async preview(file: Express.Multer.File | undefined, dto: ImportDto) {
    const rows = this.read(file);
    const checked = await this.check(rows, this.mapping(dto.mapping));
    return {
      counts: { ready: checked.filter((r) => r.status === 'ready').length, duplicate: checked.filter((r) => r.status === 'duplicate').length, error: checked.filter((r) => r.status === 'error').length },
      rows: checked.map((r) => ({ line: r.line, status: r.status, problems: r.problems, bidNo: r.values.bidNo, customer: r.values.customer, result: r.values.state })),
      missing: await this.missing(checked),
    };
  }

  /** Step 3: create the ready rows as closed bids. */
  async run(user: AuthUser, file: Express.Multer.File | undefined, dto: ImportDto) {
    const rows = this.read(file);
    const checked = await this.check(rows, this.mapping(dto.mapping));
    const ready = checked.filter((r) => r.status === 'ready');
    if (!ready.length) throw new BadRequestException('Nothing to import: every row is a duplicate or has an error');
    const createMissing = dto.createMissing === 'true';
    const miss = await this.missing(checked);

    return this.prisma.$transaction(async (tx) => {
      // Customers and competitors (new ones only if asked)
      const customerIds: string[] = [];
      const competitorIds: string[] = [];
      const customers = new Map((await tx.customer.findMany({ select: { id: true, nameKey: true } })).map((c) => [c.nameKey, c.id]));
      const comps = await tx.competitor.findMany({ select: { id: true, nameKey: true, aliases: true, isOurCompany: true } });
      const compByKey = new Map<string, string>();
      for (const c of comps) { compByKey.set(c.nameKey, c.id); for (const a of c.aliases) compByKey.set(nameKey(a), c.id); }
      let us = comps.find((c) => c.isOurCompany)?.id;
      if (!us) us = (await tx.competitor.create({ data: { name: 'insideFPV', nameKey: nameKey('insideFPV'), isOurCompany: true, type: 'OEM', class1: true } })).id;
      if (createMissing) {
        for (const name of miss.customers) {
          const c = await tx.customer.create({ data: { unitName: name, nameKey: nameKey(name) } });
          customers.set(c.nameKey, c.id);
          customerIds.push(c.id);
        }
        for (const name of miss.competitors) {
          const c = await tx.competitor.create({ data: { name, nameKey: nameKey(name) } });
          compByKey.set(c.nameKey, c.id);
          competitorIds.push(c.id);
        }
      }
      const batch = await tx.importBatch.create({
        data: { byId: user.id, fileName: file!.originalname.slice(0, 200), rows: checked.length, created: ready.length, skipped: checked.length - ready.length - checked.filter((r) => r.status === 'error').length, errors: checked.filter((r) => r.status === 'error').length, customerIds, competitorIds },
      });
      for (const r of ready) {
        const v = r.values;
        const state = v.state!;
        const won = state === 'WON' || state === 'WON_MATCHED';
        const custId = v.customer ? customers.get(nameKey(v.customer)) ?? null : null;
        const t = await tx.tender.create({
          data: {
            bidNo: v.bidNo, customerName: v.customer, organisation: v.organisation, itemCategory: v.item, quantity: v.qty, bidEndDate: v.bidCloses,
            quotedPrice: v.quoted, state, status: STATUS[state], currentStep: 10, createdById: user.id, ownerId: user.id, customerId: custId,
            appliedAt: v.quoted !== null && state !== 'NO_BID' ? v.bidCloses ?? new Date() : null,
            noBidReason: state === 'NO_BID' ? 'Imported past bid' : null, noBidCategory: state === 'NO_BID' ? 'OTHER' : null,
            lostReason: state === 'LOST' ? (v.l1Bidder ? `L1 was ${v.l1Bidder}` : 'Imported past bid') : state === 'DISQUALIFIED' ? 'Disqualified at TEC (imported)' : state === 'CANCELLED' ? 'Cancelled: imported past bid' : null,
            lossCategory: state === 'LOST' ? 'PRICE' : state === 'DISQUALIFIED' ? 'DISQUALIFIED' : null,
            qualified: state === 'DISQUALIFIED' ? false : won || state === 'LOST' ? true : null,
            importBatchId: batch.id,
          },
        });
        // Final prices: L1 and us
        const l1Id = v.l1Bidder ? compByKey.get(nameKey(v.l1Bidder)) : undefined;
        if (won || v.quoted !== null) {
          await tx.tenderCompetitor.create({ data: { tenderId: t.id, competitorId: us, qualified: state !== 'DISQUALIFIED', finalPrice: v.quoted, rank: won ? (state === 'WON' ? 1 : v.ourRank ?? 2) : v.ourRank } });
        }
        if (l1Id && l1Id !== us && !won) {
          await tx.tenderCompetitor.create({ data: { tenderId: t.id, competitorId: l1Id, qualified: true, finalPrice: v.l1Price, rank: 1 } });
        }
        await tx.activityLog.create({ data: { tenderId: t.id, userId: user.id, action: 'IMPORTED', details: { batch: batch.id, line: r.line } } });
      }
      return {
        batchId: batch.id, created: ready.length, skipped: batch.skipped, errors: batch.errors,
        newCustomers: createMissing ? miss.customers : [], newCompetitors: createMissing ? miss.competitors : [],
        notCreated: createMissing ? { customers: [], competitors: [] } : miss,
      };
    }, { timeout: 120_000 });
  }

  async batches() {
    const rows = await this.prisma.importBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.byId) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const now = Date.now();
    return rows.map((b) => ({ ...b, by: names.get(b.byId) ?? '—', canUndo: !b.undoneAt && now - b.createdAt.getTime() < UNDO_DAYS * 86_400_000 }));
  }

  /** Removes the bids of an import (and customers / competitors it created that nothing else uses). */
  async undo(id: string) {
    const b = await this.prisma.importBatch.findUnique({ where: { id } });
    if (!b) throw new NotFoundException();
    if (b.undoneAt) throw new ConflictException('This import was already undone');
    if (Date.now() - b.createdAt.getTime() > UNDO_DAYS * 86_400_000) throw new ConflictException(`An import can be undone for ${UNDO_DAYS} days`);
    const touched = await this.prisma.tender.count({ where: { importBatchId: id, OR: [{ supplyOrder: { isNot: null } }, { state: 'OPEN' }] } });
    if (touched) throw new ConflictException('Some imported bids have been worked on since (reopened or given an order); undo is not possible');
    return this.prisma.$transaction(async (tx) => {
      const removed = await tx.tender.deleteMany({ where: { importBatchId: id } });
      const custs = await tx.customer.deleteMany({ where: { id: { in: b.customerIds }, tenders: { none: {} } } });
      const comps = await tx.competitor.deleteMany({ where: { id: { in: b.competitorIds }, tenders: { none: {} } } });
      await tx.importBatch.update({ where: { id }, data: { undoneAt: new Date() } });
      return { bids: removed.count, customers: custs.count, competitors: comps.count };
    });
  }
}

@Controller('imports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ImportsController {
  constructor(private imports: ImportsService) {}

  @Get('template')
  @RequirePermissions(P.actImport.view)
  template(@Res() res: Response) {
    const xlsx = writeXlsx(IMPORT_FIELDS.map((f) => f.label), [TEMPLATE_EXAMPLE]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="past-bids-template.xlsx"');
    res.end(xlsx);
  }

  @Post('inspect')
  @HttpCode(200)
  @RequirePermissions(P.actImport.view)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  inspect(@UploadedFile() file?: Express.Multer.File) {
    return this.imports.inspect(file);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermissions(P.actImport.view)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  preview(@Body() dto: ImportDto, @UploadedFile() file?: Express.Multer.File) {
    return this.imports.preview(file, dto);
  }

  @Post()
  @RequirePermissions(P.actImport.view)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  run(@CurrentUser() u: AuthUser, @Body() dto: ImportDto, @UploadedFile() file?: Express.Multer.File) {
    return this.imports.run(u, file, dto);
  }

  @Get()
  @RequirePermissions(P.actImport.view)
  batches() {
    return this.imports.batches();
  }

  @Post(':id/undo')
  @HttpCode(200)
  @RequirePermissions(P.actImport.view)
  undo(@Param('id') id: string) {
    return this.imports.undo(id);
  }
}

@Module({ controllers: [ImportsController], providers: [ImportsService] })
export class ImportsModule {}
