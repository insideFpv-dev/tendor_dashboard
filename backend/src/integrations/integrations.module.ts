import {
  BadRequestException, Body, Controller, Delete, Get, Global, HttpCode, Injectable, Logger, Module, NotFoundException, Param,
  Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsInt, IsObject, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { PlaceText } from '../common/validation';
import { placeKey } from '../orders/order-rules';
import { PrismaService } from '../prisma/prisma.module';
import { bomLink, erpCredentials, ErpClient } from './erpnext';
import { googleCredentials, GoogleCalendarClient } from './google-calendar';

// ───────────────────────── Settings (Admin) ─────────────────────────

type Kind = 'bool' | 'email' | 'days' | 'url' | 'text' | 'field' | 'int' | 'time' | 'weekdays';
/** Every setting the Settings page can change, with its default. Credentials are NOT here: they stay in .env. */
export const SETTINGS: Record<string, { def: string; kind: Kind; label: string }> = {
  CALENDAR_SYNC_ENABLED: { def: 'false', kind: 'bool', label: 'Send TEC and ATP invites to Google Calendar' },
  CALENDAR_SENDER: { def: 'bids@insidefpv.com', kind: 'email', label: 'Invites are sent from' },
  CALENDAR_GROUP: { def: 'trials@insidefpv.com', kind: 'email', label: 'Invite this group' },
  ERP_ENABLED: { def: 'false', kind: 'bool', label: 'Use ERPNext for the final BOM' },
  ERP_WRITE_BACK: { def: 'true', kind: 'bool', label: 'Write bid no. and customer onto the linked BOM' },
  ERP_SECTION_FIELD: { def: 'custom_section', kind: 'field', label: 'Section field on BOM Item' },
  ERP_BID_NO_FIELD: { def: 'custom_bid_no', kind: 'field', label: 'Bid no. field on BOM' },
  ERP_CUSTOMER_FIELD: { def: 'custom_customer', kind: 'field', label: 'Customer field on BOM' },
  CANVA_ACCEPTANCE_TEMPLATE_URL: { def: '', kind: 'url', label: 'Acceptance letter format in Canva' },
  APP_URL: { def: 'http://localhost:3010', kind: 'url', label: 'Dashboard address (for links in invites)' },
  // Reminder timings now live in Settings → Reminders (reminder rules)
  ON_HOLD_DEFAULT_REMINDER_DAYS: { def: '3', kind: 'int', label: 'On hold: review after (days)' },
  // Daily summary email (brief v2, Part F 5)
  DAILY_SUMMARY_ENABLED: { def: 'true', kind: 'bool', label: 'Send the daily summary email' },
  DAILY_SUMMARY_TIME: { def: '08:00', kind: 'time', label: 'Daily summary: time (IST)' },
  DAILY_SUMMARY_DAYS: { def: '1,2,3,4,5,6', kind: 'weekdays', label: 'Daily summary: days (1 = Monday … 7 = Sunday)' },
  DAILY_SUMMARY_ROLES: { def: 'Admin,Management,Sales Manager,Tech Manager', kind: 'text', label: 'Daily summary: roles that get it (comma-separated)' },
  DAILY_SUMMARY_SECTIONS: { def: 'closing,tech,week,money', kind: 'text', label: 'Daily summary: sections (closing, tech, week, money)' },
};

export function settingError(kind: Kind, v: string): string | null {
  if (kind === 'bool') return v === 'true' || v === 'false' ? null : 'must be on or off';
  if (kind === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'must be an email address';
  if (kind === 'days') return /^\d{1,3}(,\d{1,3})*$/.test(v.replace(/\s/g, '')) ? null : 'must be days separated by commas, e.g. 3,1';
  if (kind === 'int') return /^\d{1,3}$/.test(v) ? null : 'must be a number of days';
  if (kind === 'url') return v === '' || /^https?:\/\/\S+$/.test(v) ? null : 'must be a web address starting with http:// or https://';
  if (kind === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : 'must be a time like 08:00';
  if (kind === 'weekdays') return /^[1-7](,[1-7])*$/.test(v.replace(/\s/g, '')) ? null : 'must be days 1–7 separated by commas';
  if (kind === 'field') return /^[a-z][a-z0-9_]{1,60}$/.test(v) ? null : 'must be a field name like custom_section';
  return v.length <= 500 ? null : 'is too long';
}

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  async get(key: keyof typeof SETTINGS | string): Promise<string> {
    return this.prisma.getSetting(key, SETTINGS[key]?.def ?? '');
  }
  async flag(key: string) {
    return (await this.get(key)) === 'true';
  }
  async all() {
    const rows = await this.prisma.setting.findMany({ where: { key: { in: Object.keys(SETTINGS) } } });
    const stored = new Map(rows.map((r) => [r.key, r.value]));
    return Object.entries(SETTINGS).map(([key, s]) => ({ key, label: s.label, kind: s.kind, value: stored.get(key) ?? s.def }));
  }
  async update(values: Record<string, unknown>) {
    const errors: string[] = [];
    const clean: [string, string][] = [];
    for (const [key, raw] of Object.entries(values)) {
      const s = SETTINGS[key];
      if (!s) { errors.push(`${key} is not a setting`); continue; }
      const v = String(raw ?? '').trim().replace(s.kind === 'days' || s.kind === 'weekdays' ? /\s/g : /^$/, '');
      const err = settingError(s.kind, v);
      if (err) errors.push(`${s.label} ${err}`);
      else clean.push([key, v]);
    }
    if (errors.length) throw new BadRequestException(errors.join('; '));
    await this.prisma.$transaction(clean.map(([key, value]) => this.prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } })));
    return this.all();
  }
}

// ───────────────────────── Google Calendar sync ─────────────────────────

@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger('GoogleCalendar');
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  private async client(): Promise<GoogleCalendarClient | null> {
    const creds = googleCredentials();
    if (!creds || !(await this.settings.flag('CALENDAR_SYNC_ENABLED'))) return null;
    return new GoogleCalendarClient(creds, await this.settings.get('CALENDAR_SENDER'));
  }

  async status() {
    const [enabled, sender, group] = await Promise.all([
      this.settings.flag('CALENDAR_SYNC_ENABLED'), this.settings.get('CALENDAR_SENDER'), this.settings.get('CALENDAR_GROUP'),
    ]);
    const pending = await this.prisma.calendarEvent.count({
      where: { kind: { in: ['TEC', 'ATP'] }, status: 'SCHEDULED', start: { gte: new Date() }, OR: [{ googleEventId: null }, { syncError: { not: null } }] },
    });
    const failed = await this.prisma.calendarEvent.findFirst({ where: { syncError: { not: null }, status: 'SCHEDULED' }, orderBy: { updatedAt: 'desc' }, select: { syncError: true } });
    return { configured: !!googleCredentials(), enabled, sender, group, pending, lastError: failed?.syncError ?? null };
  }

  async test(): Promise<string> {
    const creds = googleCredentials();
    if (!creds) throw new BadRequestException('No service account: set GOOGLE_SERVICE_ACCOUNT_FILE (or _EMAIL and _KEY) in backend/.env and restart.');
    try {
      return await new GoogleCalendarClient(creds, await this.settings.get('CALENDAR_SENDER')).test();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  /** Syncs every TEC / ATP event of a tender (after a date, place or attendee change, or a cancel). Never throws. */
  async syncTender(tenderId: string) {
    const events = await this.prisma.calendarEvent.findMany({ where: { OR: [{ tenderId }, { supplyOrder: { tenderId } }], kind: { in: ['TEC', 'ATP'] } }, select: { id: true } });
    for (const e of events) await this.sync(e.id);
  }

  /** Creates, updates or removes the Google event for one CalendarEvent. Never throws: errors are saved on the event. */
  async sync(eventId: string) {
    try {
      const client = await this.client();
      if (!client) return;
      const ev = await this.prisma.calendarEvent.findUnique({
        where: { id: eventId },
        include: {
          tender: { select: { id: true, bidNo: true, customerName: true, itemCategory: true, quantity: true, tecAttendees: { select: { user: { select: { name: true, email: true } } } }, tecOtherSales: true, tecOtherTech: true } },
          supplyOrder: { select: { id: true, orderNo: true, deliveryCity: true, atp: true, tender: { select: { bidNo: true, customerName: true, itemCategory: true, quantity: true } } } },
        },
      });
      if (!ev || (ev.kind !== 'TEC' && ev.kind !== 'ATP')) return;
      if (ev.status === 'CANCELLED') {
        if (ev.googleEventId) await client.remove(ev.googleEventId);
        await this.prisma.calendarEvent.update({ where: { id: ev.id }, data: { googleEventId: null, syncedAt: new Date(), syncError: null } });
        return;
      }
      const appUrl = (await this.settings.get('APP_URL')).replace(/\/$/, '');
      const group = await this.settings.get('CALENDAR_GROUP');
      let invite;
      if (ev.kind === 'TEC' && ev.tender) {
        const t = ev.tender;
        const names = [...t.tecAttendees.map((a) => a.user.name), ...t.tecOtherSales, ...t.tecOtherTech];
        invite = {
          summary: `TEC – ${t.customerName ?? 'Customer'} – ${t.bidNo}`,
          description: `Technical evaluation for bid ${t.bidNo}: ${t.itemCategory ?? ''} × ${t.quantity ?? '—'}.\n`
            + `Attending: ${names.join(', ') || 'to be confirmed'}\n\nOpen in the Tender Dashboard: ${appUrl}/tenders/${t.id}?tab=tec`,
          attendees: [group, ...t.tecAttendees.map((a) => a.user.email)],
        };
      } else if (ev.kind === 'ATP' && ev.supplyOrder) {
        const o = ev.supplyOrder;
        invite = {
          summary: `ATP – ${o.tender.customerName ?? 'Customer'} – ${o.orderNo ?? o.tender.bidNo}`,
          description: `Acceptance test for supply order ${o.orderNo ?? ''} (bid ${o.tender.bidNo}): ${o.tender.itemCategory ?? ''} × ${o.tender.quantity ?? '—'}.\n`
            + `Tech: ${o.atp?.techTeam.join(', ') || '—'} · Sales: ${o.atp?.salesTeam.join(', ') || '—'}\n\nOpen in the Tender Dashboard: ${appUrl}/orders/${o.id}`,
          attendees: [group],
        };
      } else return;
      const googleEventId = await client.upsert(ev.googleEventId, {
        ...invite, location: ev.location ?? '', start: ev.start, end: ev.end ?? new Date(ev.start.getTime() + 2 * 3600_000),
      });
      await this.prisma.calendarEvent.update({ where: { id: ev.id }, data: { googleEventId, syncedAt: new Date(), syncError: null } });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      this.logger.error(`Event ${eventId}: ${msg}`);
      await this.prisma.calendarEvent.update({ where: { id: eventId }, data: { syncError: msg } }).catch(() => {});
    }
  }

  /** Sends anything that hasn't reached Google yet (after switching the sync on, or a failure). */
  async retryPending() {
    const events = await this.prisma.calendarEvent.findMany({
      where: { kind: { in: ['TEC', 'ATP'] }, status: 'SCHEDULED', start: { gte: new Date() }, OR: [{ googleEventId: null }, { syncError: { not: null } }] },
      select: { id: true },
    });
    for (const e of events) await this.sync(e.id);
    return this.status();
  }
}

// ───────────────────────── ERPNext ─────────────────────────

@Injectable()
export class ErpService {
  private readonly logger = new Logger('ERPNext');
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  async client(): Promise<ErpClient | null> {
    const creds = erpCredentials();
    if (!creds || !(await this.settings.flag('ERP_ENABLED'))) return null;
    const [sectionField, bidNoField, customerField] = await Promise.all([
      this.settings.get('ERP_SECTION_FIELD'), this.settings.get('ERP_BID_NO_FIELD'), this.settings.get('ERP_CUSTOMER_FIELD'),
    ]);
    return new ErpClient({ ...creds, sectionField, bidNoField, customerField });
  }

  async status() {
    const creds = erpCredentials();
    return { configured: !!creds, enabled: await this.settings.flag('ERP_ENABLED'), url: creds?.url ?? null };
  }

  link(name: string | null) {
    const creds = erpCredentials();
    return name && creds ? bomLink(creds.url, name) : null;
  }

  async test() {
    const creds = erpCredentials();
    if (!creds) throw new BadRequestException('No ERPNext API key: set ERPNEXT_API_KEY and ERPNEXT_API_SECRET in backend/.env and restart.');
    const [sectionField, bidNoField, customerField] = await Promise.all([
      this.settings.get('ERP_SECTION_FIELD'), this.settings.get('ERP_BID_NO_FIELD'), this.settings.get('ERP_CUSTOMER_FIELD'),
    ]);
    try {
      return await new ErpClient({ ...creds, sectionField, bidNoField, customerField }).test();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  private async need(): Promise<ErpClient> {
    const c = await this.client();
    if (!c) throw new BadRequestException('ERPNext is not switched on. Admin can set it up under Settings.');
    return c;
  }

  async search(q: string) {
    try {
      return await (await this.need()).searchBoms(q);
    } catch (e) {
      throw e instanceof BadRequestException ? e : new BadRequestException((e as Error).message);
    }
  }

  /** BOM lines; the total cost only for Admin (Part D: costs from ERPNext stay with managers/Admin). */
  async bom(name: string, user: AuthUser) {
    try {
      const b = await (await this.need()).bom(name, user.role === 'Admin');
      if (!b.isDeliverables) throw new BadRequestException(`${name} is not a Deliverables BOM`);
      return { ...b, link: this.link(b.name) };
    } catch (e) {
      throw e instanceof BadRequestException ? e : new BadRequestException((e as Error).message);
    }
  }

  /** Writes the tender's bid no. and customer onto the order's BOM. Never throws; the result is saved on the order. */
  async writeBack(orderId: string) {
    try {
      const c = await this.client();
      if (!c || !(await this.settings.flag('ERP_WRITE_BACK'))) return;
      const o = await this.prisma.supplyOrder.findUnique({ where: { id: orderId }, include: { tender: { select: { bidNo: true, customerName: true } } } });
      if (!o?.erpBomName) return;
      await c.writeBidDetails(o.erpBomName, o.tender.bidNo, o.tender.customerName ?? '');
      await this.prisma.supplyOrder.update({ where: { id: orderId }, data: { erpSyncedAt: new Date(), erpError: null } });
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      this.logger.error(`Order ${orderId}: ${msg}`);
      await this.prisma.supplyOrder.update({ where: { id: orderId }, data: { erpError: msg } }).catch(() => {});
    }
  }
}

// ───────────────────────── Routes ─────────────────────────

class SettingsDto {
  @IsObject() values!: Record<string, string>;
}
class TransitDto {
  @PlaceText() place!: string;
  @IsInt() @Min(0) @Max(60) days!: number;
}

@Controller('settings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SettingsController {
  constructor(private settings: SettingsService, private calendar: CalendarSyncService, private erp: ErpService, private prisma: PrismaService) {}

  @Get()
  @RequirePermissions(P.settings.view)
  async all() {
    return {
      settings: await this.settings.all(),
      calendar: await this.calendar.status(),
      erp: await this.erp.status(),
      transit: await this.prisma.transitTime.findMany({ orderBy: { place: 'asc' } }),
    };
  }

  @Patch()
  @RequirePermissions(P.settings.edit)
  update(@Body() dto: SettingsDto) {
    return this.settings.update(dto.values);
  }

  @Post('test/calendar')
  @RequirePermissions(P.settings.edit)
  async testCalendar() {
    return { message: await this.calendar.test() };
  }

  @Post('calendar/retry')
  @RequirePermissions(P.settings.edit)
  retryCalendar() {
    return this.calendar.retryPending();
  }

  @Post('test/erp')
  @RequirePermissions(P.settings.edit)
  async testErp() {
    return { message: await this.erp.test() };
  }

  // Transit days from Surat, one row per city or state (seeded empty; the team fills it in)
  @Post('transit')
  @RequirePermissions(P.settings.edit)
  async addTransit(@Body() dto: TransitDto) {
    const key = placeKey(dto.place);
    return this.prisma.transitTime.upsert({ where: { key }, update: { place: dto.place.trim(), days: dto.days }, create: { key, place: dto.place.trim(), days: dto.days } });
  }

  @Delete('transit/:id')
  @HttpCode(204)
  @RequirePermissions(P.settings.edit)
  async removeTransit(@Param('id') id: string) {
    await this.prisma.transitTime.delete({ where: { id } }).catch((e: unknown) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError) throw new NotFoundException();
      throw e;
    });
  }
}

/** Public, read-only bits every signed-in user needs: the Canva link and whether the calendar sync is on. */
@Controller('integrations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class IntegrationsController {
  constructor(private settings: SettingsService, private calendar: CalendarSyncService, private erp: ErpService, private prisma: PrismaService) {}

  @Get()
  async info() {
    const cal = await this.calendar.status();
    return {
      canvaAcceptanceTemplateUrl: (await this.settings.get('CANVA_ACCEPTANCE_TEMPLATE_URL')) || null,
      calendar: { on: cal.configured && cal.enabled, group: cal.group, sender: cal.sender, pending: cal.pending, lastError: cal.lastError },
      erp: await this.erp.status(),
      // transit days from Surat, so the order pop-up can show dispatch-by before saving
      transit: await this.prisma.transitTime.findMany({ select: { key: true, place: true, days: true }, orderBy: { place: 'asc' } }),
    };
  }

  @Get('erp/boms')
  @RequirePermissions(P.supplyOrders.edit)
  searchBoms(@Query('q') q = '') {
    return this.erp.search(q.slice(0, 80));
  }

  @Get('erp/boms/:name')
  @RequirePermissions(P.supplyOrders.edit)
  bom(@Param('name') name: string, @CurrentUser() u: AuthUser) {
    return this.erp.bom(name, u);
  }
}

@Global()
@Module({
  controllers: [SettingsController, IntegrationsController],
  providers: [SettingsService, CalendarSyncService, ErpService],
  exports: [SettingsService, CalendarSyncService, ErpService],
})
export class IntegrationsModule {}

