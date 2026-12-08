import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException,
  Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested,
} from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { IsIndianPhone, PersonName, PlaceText, RequiredText } from '../common/validation';
import { nameKey } from '../migration/map-to-14-steps';
import { PrismaService } from '../prisma/prisma.module';
import { visibilityWhere } from '../tenders/visibility';
import { competitorStats, customerStats } from './stats';

// ───────────────────────── DTOs ─────────────────────────

const ROLES = ['CO', 'TWO_IC', 'PROJECT_OFFICER', 'OTHER'] as const;

export class ContactDto {
  @IsIn(ROLES) role!: (typeof ROLES)[number];
  @PersonName() name!: string;
  @IsOptional() @IsIndianPhone() phone?: string;
  @IsOptional() @IsEmail({}, { message: 'Enter a valid email address' }) @MaxLength(120) email?: string;
}

export class CustomerDto {
  @RequiredText(200) unitName!: string;
  @IsOptional() @IsString() @MaxLength(200) organisation?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
  @IsOptional() @PlaceText() city?: string;
  @IsOptional() @PlaceText() state?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Pincode is 6 digits' }) pincode?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ContactDto) contacts?: ContactDto[];
}

export class CustomerUpdateDto {
  @IsOptional() @RequiredText(200) unitName?: string;
  @IsOptional() @IsString() @MaxLength(200) organisation?: string;
  @IsOptional() @IsString() @MaxLength(500) address?: string;
  @IsOptional() @PlaceText() city?: string;
  @IsOptional() @PlaceText() state?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Pincode is 6 digits' }) pincode?: string;
}

const TYPES = ['OEM', 'TRADER', 'UNKNOWN'] as const;

export class CompetitorDto {
  @RequiredText(120) name!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(120, { each: true }) aliases?: string[];
  @IsOptional() @IsIn(TYPES) type?: (typeof TYPES)[number];
  @IsOptional() @IsBoolean() class1?: boolean;
}

export class CompetitorUpdateDto {
  @IsOptional() @RequiredText(120) name?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(120, { each: true }) aliases?: string[];
  @IsOptional() @IsIn(TYPES) type?: (typeof TYPES)[number];
  @IsOptional() @IsBoolean() class1?: boolean;
}

export class MergeDto {
  @IsString() intoId!: string;
}

// ───────────────────────── Customers ─────────────────────────

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}

  /** Every customer with its bid counts (only the bids this user can see are counted). */
  async list(user: AuthUser, q?: string) {
    const rows = await this.prisma.customer.findMany({
      where: q?.trim() ? { OR: [{ unitName: { contains: q.trim(), mode: 'insensitive' } }, { organisation: { contains: q.trim(), mode: 'insensitive' } }, { city: { contains: q.trim(), mode: 'insensitive' } }] } : {},
      orderBy: { unitName: 'asc' },
      include: {
        _count: { select: { contacts: true } },
        contacts: { where: { role: 'CO' }, take: 1, select: { name: true, phone: true } },
        tenders: { where: visibilityWhere(user), select: { state: true, currentStep: true } },
      },
    });
    // The commanding officer is shown in the list (brief v2 mockup 11)
    return rows.map(({ tenders, _count, contacts, ...c }) => ({ ...c, contactCount: _count.contacts, co: contacts[0] ?? null, ...customerStats(tenders) }));
  }

  async get(id: string, user: AuthUser) {
    const c = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: { role: 'asc' } },
        tenders: {
          where: visibilityWhere(user),
          orderBy: { createdAt: 'desc' },
          select: { id: true, bidNo: true, itemCategory: true, quantity: true, bidEndDate: true, state: true, currentStep: true },
        },
      },
    });
    if (!c) throw new NotFoundException();
    return { ...c, ...customerStats(c.tenders) };
  }

  async create(dto: CustomerDto) {
    const key = nameKey(dto.unitName);
    if (await this.prisma.customer.findUnique({ where: { nameKey: key } })) throw new ConflictException(`${dto.unitName} is already a customer`);
    const { contacts, ...fields } = dto;
    return this.prisma.customer.create({
      data: { ...fields, unitName: dto.unitName.trim(), nameKey: key, contacts: { create: contacts ?? [] } },
      include: { contacts: true },
    });
  }

  async update(id: string, dto: CustomerUpdateDto) {
    await this.exists(id);
    const data: Record<string, unknown> = { ...dto };
    if (dto.unitName) {
      const key = nameKey(dto.unitName);
      const other = await this.prisma.customer.findUnique({ where: { nameKey: key } });
      if (other && other.id !== id) throw new ConflictException(`${dto.unitName} is already a customer`);
      Object.assign(data, { unitName: dto.unitName.trim(), nameKey: key });
    }
    return this.prisma.customer.update({ where: { id }, data, include: { contacts: true } });
  }

  /** Only a customer with no bids can be deleted (otherwise the bids would lose their customer). */
  async remove(id: string) {
    const c = await this.prisma.customer.findUnique({ where: { id }, include: { _count: { select: { tenders: true } } } });
    if (!c) throw new NotFoundException();
    if (c._count.tenders) throw new ConflictException(`${c.unitName} has ${c._count.tenders} bid(s) and can't be deleted`);
    await this.prisma.customer.delete({ where: { id } });
  }

  async addContact(id: string, dto: ContactDto) {
    await this.exists(id);
    return this.prisma.contact.create({ data: { ...dto, customerId: id } });
  }

  async updateContact(id: string, contactId: string, dto: ContactDto) {
    await this.contactOf(id, contactId);
    return this.prisma.contact.update({ where: { id: contactId }, data: dto });
  }

  async removeContact(id: string, contactId: string) {
    await this.contactOf(id, contactId);
    await this.prisma.contact.delete({ where: { id: contactId } });
  }

  private async exists(id: string) {
    if (!(await this.prisma.customer.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException();
  }

  private async contactOf(id: string, contactId: string) {
    if (!(await this.prisma.contact.findFirst({ where: { id: contactId, customerId: id } }))) throw new NotFoundException();
  }
}

@Controller('customers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomersController {
  constructor(private customers: CustomersService) {}

  @Get()
  @RequirePermissions(P.customers.view)
  list(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    return this.customers.list(u, q);
  }

  @Get(':id')
  @RequirePermissions(P.customers.view)
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.customers.get(id, u);
  }

  @Post()
  @RequirePermissions(P.customers.edit)
  create(@Body() dto: CustomerDto) {
    return this.customers.create(dto);
  }

  @Patch(':id')
  @RequirePermissions(P.customers.edit)
  update(@Param('id') id: string, @Body() dto: CustomerUpdateDto) {
    return this.customers.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(P.customers.edit)
  remove(@Param('id') id: string) {
    return this.customers.remove(id);
  }

  @Post(':id/contacts')
  @RequirePermissions(P.customers.edit)
  addContact(@Param('id') id: string, @Body() dto: ContactDto) {
    return this.customers.addContact(id, dto);
  }

  @Patch(':id/contacts/:contactId')
  @RequirePermissions(P.customers.edit)
  updateContact(@Param('id') id: string, @Param('contactId') contactId: string, @Body() dto: ContactDto) {
    return this.customers.updateContact(id, contactId, dto);
  }

  @Delete(':id/contacts/:contactId')
  @HttpCode(204)
  @RequirePermissions(P.customers.edit)
  removeContact(@Param('id') id: string, @Param('contactId') contactId: string) {
    return this.customers.removeContact(id, contactId);
  }
}

// ───────────────────────── Competitors ─────────────────────────

const num = (v: unknown) => (v == null ? null : Number(v));

@Injectable()
export class CompetitorsService {
  constructor(private prisma: PrismaService) {}

  /** The master list with stats. Prices (and the price gap) only for Final bidding viewers. */
  async list(user: AuthUser, q?: string) {
    const term = q?.trim();
    const rows = await this.prisma.competitor.findMany({
      where: {
        isOurCompany: false,
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { aliases: { has: term } }] } : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        tenders: {
          where: { tender: visibilityWhere(user) },
          select: { tenderId: true, qualified: true, finalPrice: true, rank: true, tender: { select: { id: true, bidNo: true, bidEndDate: true } } },
        },
      },
    });
    const ours = await this.ourRows(rows.flatMap((r) => r.tenders.map((t) => t.tenderId)));
    const prices = user.permissions.includes(P.finalPrices.view);
    return rows.map(({ tenders, ...c }) => {
      const stats = competitorStats(tenders.map((t) => ({ them: row(t), us: ours.get(t.tenderId) ?? null })));
      const last = [...tenders].sort((a, b) => (b.tender.bidEndDate?.getTime() ?? 0) - (a.tender.bidEndDate?.getTime() ?? 0))[0];
      return { ...c, ...stats, ...(prices ? {} : { avgGapPct: null }), lastSeen: last ? { id: last.tender.id, bidNo: last.tender.bidNo, date: last.tender.bidEndDate } : null };
    });
  }

  /** One competitor with its head-to-head history against us. */
  async get(id: string, user: AuthUser) {
    const c = await this.prisma.competitor.findUnique({
      where: { id },
      include: {
        tenders: {
          where: { tender: visibilityWhere(user) },
          include: { tender: { select: { id: true, bidNo: true, itemCategory: true, quantity: true, customerName: true, bidEndDate: true, state: true, currentStep: true } } },
        },
      },
    });
    if (!c || c.isOurCompany) throw new NotFoundException();
    const ours = await this.ourRows(c.tenders.map((t) => t.tenderId));
    const prices = user.permissions.includes(P.finalPrices.view);
    const qualified = prices || user.permissions.includes(P.tecOutcome.view);
    const history = c.tenders
      .sort((a, b) => (b.tender.bidEndDate?.getTime() ?? 0) - (a.tender.bidEndDate?.getTime() ?? 0))
      .map((t) => {
        const us = ours.get(t.tenderId) ?? null;
        return {
          tender: t.tender,
          them: { qualified: qualified ? t.qualified : null, finalPrice: prices ? num(t.finalPrice) : null, rank: prices ? t.rank : null },
          us: us && { qualified: qualified ? us.qualified : null, finalPrice: prices ? us.finalPrice : null, rank: prices ? us.rank : null },
        };
      });
    const stats = competitorStats(c.tenders.map((t) => ({ them: row(t), us: ours.get(t.tenderId) ?? null })));
    const { tenders: _t, ...rest } = c;
    return { ...rest, ...stats, ...(prices ? {} : { avgGapPct: null }), history };
  }

  async create(dto: CompetitorDto) {
    const name = dto.name.trim();
    await this.checkNames(null, [name, ...(dto.aliases ?? [])]);
    return this.prisma.competitor.create({
      data: { name, nameKey: nameKey(name), aliases: cleanAliases(dto.aliases, name), type: dto.type, class1: dto.class1 },
    });
  }

  async update(id: string, dto: CompetitorUpdateDto) {
    const c = await this.prisma.competitor.findUnique({ where: { id } });
    if (!c) throw new NotFoundException();
    const name = dto.name?.trim() ?? c.name;
    await this.checkNames(id, [name, ...(dto.aliases ?? [])]);
    return this.prisma.competitor.update({
      where: { id },
      data: {
        name, nameKey: nameKey(name),
        ...(dto.aliases ? { aliases: cleanAliases(dto.aliases, name) } : {}),
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.class1 !== undefined ? { class1: dto.class1 } : {}),
      },
    });
  }

  /**
   * Two records that are the same company ("raphe" and "Raphe mPhibr"): moves this one's bids
   * onto the other, keeps its name as an alias there, and removes it.
   */
  async merge(id: string, intoId: string) {
    if (id === intoId) throw new BadRequestException('Choose a different competitor to merge into');
    const [from, into] = await Promise.all([
      this.prisma.competitor.findUnique({ where: { id }, include: { tenders: true } }),
      this.prisma.competitor.findUnique({ where: { id: intoId }, include: { tenders: { select: { tenderId: true } } } }),
    ]);
    if (!from || !into || from.isOurCompany || into.isOurCompany) throw new NotFoundException();
    const already = new Set(into.tenders.map((t) => t.tenderId));
    const both = from.tenders.filter((t) => already.has(t.tenderId));
    if (both.length) {
      throw new ConflictException(`Both took part in ${both.length} of the same bid(s), so they look like different companies. Fix those bids first.`);
    }
    await this.prisma.$transaction([
      this.prisma.tenderCompetitor.updateMany({ where: { competitorId: id }, data: { competitorId: intoId } }),
      this.prisma.competitor.update({ where: { id: intoId }, data: { aliases: cleanAliases([...into.aliases, from.name, ...from.aliases], into.name) } }),
      this.prisma.competitor.delete({ where: { id } }),
    ]);
  }

  /** Only a competitor that was never on a bid can be deleted. */
  async remove(id: string) {
    const c = await this.prisma.competitor.findUnique({ where: { id }, include: { _count: { select: { tenders: true } } } });
    if (!c || c.isOurCompany) throw new NotFoundException();
    if (c._count.tenders) throw new ConflictException(`${c.name} is on ${c._count.tenders} bid(s). Merge it into another record instead.`);
    await this.prisma.competitor.delete({ where: { id } });
  }

  /** A name or alias may belong to one competitor only. */
  private async checkNames(selfId: string | null, names: string[]) {
    for (const n of names.map((x) => x.trim()).filter(Boolean)) {
      const clash = await this.prisma.competitor.findFirst({
        where: { id: selfId ? { not: selfId } : undefined, OR: [{ nameKey: nameKey(n) }, { aliases: { has: n } }] },
      });
      if (clash) throw new ConflictException(`"${n}" is already used by ${clash.name}`);
    }
  }

  /** Our own row on each of these tenders. */
  private async ourRows(tenderIds: string[]) {
    const rows = await this.prisma.tenderCompetitor.findMany({
      where: { tenderId: { in: [...new Set(tenderIds)] }, competitor: { isOurCompany: true } },
      select: { tenderId: true, qualified: true, finalPrice: true, rank: true },
    });
    return new Map(rows.map((r) => [r.tenderId, row(r)]));
  }
}

const row = (t: { qualified: boolean | null; finalPrice: unknown; rank: number | null }) =>
  ({ qualified: t.qualified, finalPrice: num(t.finalPrice), rank: t.rank });

/** Aliases without blanks, repeats or the name itself. */
function cleanAliases(aliases: string[] | undefined, name: string): string[] {
  const key = nameKey(name);
  const seen = new Set<string>();
  return (aliases ?? []).map((a) => a.trim()).filter((a) => {
    const k = nameKey(a);
    if (!a || k === key || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

@Controller('competitors')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CompetitorsController {
  constructor(private competitors: CompetitorsService) {}

  // Step 7 pickers use this list too, so step-7 View is enough to read it
  @Get()
  list(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    this.canRead(u);
    return this.competitors.list(u, q);
  }

  @Get(':id')
  @RequirePermissions(P.competitors.view)
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.competitors.get(id, u);
  }

  @Post()
  @RequirePermissions(P.competitors.edit)
  create(@Body() dto: CompetitorDto) {
    return this.competitors.create(dto);
  }

  @Patch(':id')
  @RequirePermissions(P.competitors.edit)
  update(@Param('id') id: string, @Body() dto: CompetitorUpdateDto) {
    return this.competitors.update(id, dto);
  }

  @Post(':id/merge')
  @HttpCode(204)
  @RequirePermissions(P.competitors.edit)
  merge(@Param('id') id: string, @Body() dto: MergeDto) {
    return this.competitors.merge(id, dto.intoId);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(P.competitors.edit)
  remove(@Param('id') id: string) {
    return this.competitors.remove(id);
  }

  private canRead(u: AuthUser) {
    if (![P.competitors.view, P.tecCompetitors.view].some((p) => u.permissions.includes(p))) {
      throw new ForbiddenException('You do not have permission for this action');
    }
  }
}

@Module({
  controllers: [CustomersController, CompetitorsController],
  providers: [CustomersService, CompetitorsService],
})
export class RecordsModule {}
