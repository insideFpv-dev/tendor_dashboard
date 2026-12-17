/**
 * Daily summary email (brief v2, Part F 5): every working day at 8:00 am IST to managers and Admin.
 * Counts at the top, then bids closing in 3 days, items stuck with Tech, this week's TECs, ATPs and
 * ePBGs, and money. Empty sections are left out and an all-empty email isn't sent. Each reader only
 * gets what their role and record scope allow (built per person from their permissions).
 */
import { Controller, HttpCode, Injectable, Logger, Module, Post, UseGuards } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuthModule, AuthService } from '../auth/auth.module';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { fmtIst, fmtIstDate, fmtIstRange, istParts } from '../common/ist';
import { MailService } from '../mail/mail.module';
import { PrismaService } from '../prisma/prisma.module';
import { STEPS } from '../flow/steps';
import { hasEntryPassId } from '../records/doc-rules';
import { RemindersModule, RemindersService } from '../reminders/reminders.module';
import { visibilityWhere } from '../tenders/visibility';
import { summaryText, type SummaryData, type SummaryLine } from './summary-text';

const DAY = 86_400_000;

@Injectable()
export class DailySummaryService {
  private readonly logger = new Logger('DailySummary');
  constructor(private prisma: PrismaService, private auth: AuthService, private mail: MailService, private reminders: RemindersService) {}

  private setting(key: string, def: string) {
    return this.prisma.getSetting(key, def);
  }

  /** What one person gets, from their permissions and record scope. */
  async build(user: AuthUser, now = new Date()): Promise<SummaryData> {
    const can = (p: string) => user.permissions.includes(p);
    const vis = visibilityWhere(user);
    const in3 = new Date(now.getTime() + 3 * DAY);
    const in7 = new Date(now.getTime() + 7 * DAY);
    const sections = (await this.setting('DAILY_SUMMARY_SECTIONS', 'closing,tech,week,money')).split(',').map((s) => s.trim());
    const out: SummaryData = { counts: [], sections: [] };
    const label = (t: { customerName: string | null; itemCategory: string | null; bidNo: string }) => `${t.customerName ?? t.itemCategory ?? ''} · ${t.bidNo}`;
    const live = { AND: [vis, { importBatchId: null }] };

    // Bids closing in 3 days
    if (sections.includes('closing') && (can(P.bidUpload.view) || can(P.techReview.view))) {
      const rows = await this.prisma.tender.findMany({
        where: { AND: [live, { state: 'OPEN', currentStep: { lte: 4 }, bidEndDate: { gte: now, lte: in3 } }] },
        orderBy: { bidEndDate: 'asc' }, select: { id: true, bidNo: true, customerName: true, itemCategory: true, bidEndDate: true, currentStep: true },
      });
      out.counts.push({ label: 'closing in 3 days', n: rows.length });
      out.sections.push({ title: 'Bids closing in 3 days', lines: rows.map((t) => ({ text: `${label(t)}: closes ${fmtIst(t.bidEndDate)} (${STEPS[t.currentStep - 1]?.title ?? ''})`, href: `/tenders/${t.id}` })) });
    }

    // Items stuck with Tech
    if (sections.includes('tech') && (can(P.techReview.view) || can(P.costing.view) || can(P.bidUpload.view))) {
      const rule = await this.reminders.rule('TECH_WAITING');
      const hours = rule.escalateAfterHours ?? 48;
      const rows = await this.prisma.tender.findMany({
        where: { AND: [live, { state: 'OPEN', onHold: false, currentStep: { in: [2, 3] } }] },
        select: { id: true, bidNo: true, customerName: true, itemCategory: true, currentStep: true, createdAt: true, stepLogs: { orderBy: { at: 'desc' }, take: 1, select: { at: true } } },
      });
      const stuck = rows
        .map((t) => ({ t, h: Math.round((now.getTime() - (t.stepLogs[0]?.at ?? t.createdAt).getTime()) / 3_600_000) }))
        .filter((x) => x.h >= hours).sort((a, b) => b.h - a.h);
      out.counts.push({ label: `with Tech over ${hours} h`, n: stuck.length });
      out.sections.push({ title: `Waiting with Tech over ${hours} hours`, lines: stuck.map(({ t, h }) => ({ text: `${label(t)}: ${t.currentStep === 2 ? 'feasibility' : 'cost price'}, ${h} h`, href: `/tenders/${t.id}` })) });
    }

    // This week: TECs (with missing gate-pass IDs), ATPs, ePBGs
    if (sections.includes('week')) {
      const lines: SummaryLine[] = [];
      let idsMissing = 0;
      if (can(P.tecTeam.view) || can(P.tecTech.view)) {
        const tecs = await this.prisma.tender.findMany({
          where: { AND: [live, { state: 'OPEN', tecDateTime: { gte: now, lte: in7 } }] }, orderBy: { tecDateTime: 'asc' },
          select: { id: true, bidNo: true, customerName: true, itemCategory: true, tecDateTime: true, tecDateTo: true, tecVenue: true, tecAttendees: { select: { userId: true } } },
        });
        const ids = tecs.flatMap((t) => t.tecAttendees.map((a) => a.userId));
        const docs = ids.length ? await this.prisma.employeeDocument.findMany({ where: { userId: { in: ids } }, select: { userId: true, type: true, validUntil: true } }) : [];
        for (const t of tecs) {
          const missing = t.tecAttendees.filter((a) => !hasEntryPassId(docs.filter((d) => d.userId === a.userId), now)).length;
          idsMissing += missing;
          lines.push({ text: `TEC ${fmtIstRange(t.tecDateTime, t.tecDateTo)}${t.tecVenue ? ` at ${t.tecVenue}` : ''}: ${label(t)}${missing ? ` (${missing} ID${missing > 1 ? 's' : ''} missing for the gate pass)` : ''}`, href: `/tenders/${t.id}?tab=tec` });
        }
      }
      if (can(P.atp.view)) {
        const atps = await this.prisma.supplyOrder.findMany({
          where: { stage: 'ATP', atp: { at: { gte: now, lte: in7 } }, tender: live }, orderBy: { atp: { at: 'asc' } },
          select: { id: true, orderNo: true, atp: { select: { at: true, location: true } }, tender: { select: { bidNo: true, customerName: true, itemCategory: true } } },
        });
        for (const o of atps) lines.push({ text: `ATP ${fmtIst(o.atp!.at)}${o.atp!.location ? ` at ${o.atp!.location}` : ''}: ${label(o.tender)} (${o.orderNo})`, href: `/orders/${o.id}?tab=atp` });
      }
      if (can(P.epbg.view)) {
        const due = await this.prisma.supplyOrder.findMany({
          where: { stage: { in: ['DELIVERY', 'ATP', 'COMPLETED', 'INVOICED'] }, epbg: null, tender: live },
          select: { id: true, orderNo: true, tender: { select: { bidNo: true, customerName: true, itemCategory: true } } },
        });
        for (const o of due) lines.push({ text: `ePBG to submit: ${label(o.tender)} (${o.orderNo})`, href: `/orders/${o.id}?tab=epbg` });
        const expiring = await this.prisma.supplyOrder.findMany({
          where: { epbg: { validUntil: { gte: now, lte: in7 } }, tender: live },
          select: { id: true, orderNo: true, epbg: { select: { validUntil: true } }, tender: { select: { bidNo: true, customerName: true, itemCategory: true } } },
        });
        for (const o of expiring) lines.push({ text: `ePBG expires ${fmtIstDate(o.epbg!.validUntil)}: ${label(o.tender)} (${o.orderNo})`, href: `/orders/${o.id}?tab=epbg` });
      }
      if (can(P.entryPass.view) || can(P.employeeDocs.view)) out.counts.push({ label: 'IDs missing for TECs', n: idsMissing });
      out.sections.push({ title: 'This week', lines });
    }

    // Money: CRAC awaited, invoices, overdue payments
    if (sections.includes('money') && can(P.payment.view)) {
      const lines: SummaryLine[] = [];
      const crac = await this.prisma.supplyOrder.findMany({
        where: { stage: 'COMPLETED', tender: live }, select: { id: true, orderNo: true, atp: { select: { completedAt: true } }, tender: { select: { bidNo: true, customerName: true, itemCategory: true } } },
      });
      for (const o of crac) {
        const dueOn = o.atp?.completedAt ? new Date(o.atp.completedAt.getTime() + 60 * DAY) : null;
        lines.push({ text: `CRAC and invoice pending: ${label(o.tender)} (${o.orderNo})${dueOn ? `, CRAC expected by ${fmtIstDate(dueOn)}` : ''}`, href: `/orders/${o.id}?tab=payment` });
      }
      const invoiced = await this.prisma.supplyOrder.findMany({
        where: { stage: 'INVOICED', tender: live }, select: { id: true, orderNo: true, invoice: { select: { invoiceNo: true, expectedPaymentOn: true } }, tender: { select: { bidNo: true, customerName: true, itemCategory: true } } },
      });
      let overdue = 0;
      for (const o of invoiced) {
        const exp = o.invoice?.expectedPaymentOn;
        const late = !!exp && exp < now;
        if (late) overdue++;
        if (late || (exp && exp <= in7)) lines.push({ text: `${late ? 'Payment overdue' : 'Payment expected'} ${fmtIstDate(exp)}: ${label(o.tender)}, invoice ${o.invoice?.invoiceNo ?? ''}`, href: `/orders/${o.id}?tab=payment` });
      }
      out.counts.push({ label: 'payments overdue', n: overdue });
      out.sections.push({ title: 'Money', lines });
    }
    return out;
  }

  /** Sends one person's summary now. */
  async sendTo(userId: string): Promise<{ sent: boolean; empty: boolean }> {
    const user = await this.auth.loadAuthUser(userId);
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const appUrl = (await this.setting('APP_URL', 'http://localhost:3010')).replace(/\/$/, '');
    const now = new Date();
    const text = summaryText(user.name, fmtIstDate(now), await this.build(user, now), appUrl);
    if (!text) return { sent: false, empty: true };
    return { sent: await this.mail.send(u.email, `Tender summary · ${fmtIstDate(now)}`, text), empty: false };
  }

  /** Every 15 minutes: at the set time on the set days, once a day, to the set roles. */
  @Cron('*/15 * * * *')
  async tick() {
    try {
      if ((await this.setting('DAILY_SUMMARY_ENABLED', 'true')) !== 'true') return;
      const now = new Date();
      const p = istParts(now);
      const weekday = ((new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay() + 6) % 7) + 1; // 1 = Monday
      const days = (await this.setting('DAILY_SUMMARY_DAYS', '1,2,3,4,5,6')).split(',').map(Number);
      if (!days.includes(weekday)) return;
      const [hh, mm] = (await this.setting('DAILY_SUMMARY_TIME', '08:00')).split(':').map(Number);
      if (p.h * 60 + p.min < hh! * 60 + mm!) return;
      const today = `${p.y}-${p.m + 1}-${p.d}`;
      if ((await this.setting('DAILY_SUMMARY_LAST', '')) === today) return;
      await this.prisma.setting.upsert({ where: { key: 'DAILY_SUMMARY_LAST' }, update: { value: today }, create: { key: 'DAILY_SUMMARY_LAST', value: today } });
      const roles = (await this.setting('DAILY_SUMMARY_ROLES', 'Admin,Management,Sales Manager,Tech Manager')).split(',').map((r) => r.trim()).filter(Boolean);
      const people = await this.prisma.user.findMany({
        where: { isActive: true, mustChangePassword: false, OR: [{ role: { name: { in: roles } } }, { extraRoles: { some: { role: { name: { in: roles } } } } }] },
        select: { id: true },
      });
      let sent = 0;
      for (const u of people) {
        try {
          if ((await this.sendTo(u.id)).sent) sent++;
        } catch (e) {
          this.logger.error(`Summary for ${u.id} failed: ${(e as Error).message}`);
        }
      }
      this.logger.log(`Daily summary sent to ${sent} of ${people.length} people`);
    } catch (e) {
      this.logger.error(`Daily summary failed: ${(e as Error).message}`);
    }
  }
}

@Controller('settings/daily-summary')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DailySummaryController {
  constructor(private summary: DailySummaryService) {}

  /** "Send me a test": today's summary to the person pressing the button. */
  @Post('test')
  @HttpCode(200)
  @RequirePermissions(P.settings.view)
  test(@CurrentUser() u: AuthUser) {
    return this.summary.sendTo(u.id);
  }
}

@Module({
  imports: [AuthModule, RemindersModule],
  controllers: [DailySummaryController],
  providers: [DailySummaryService],
})
export class DailySummaryModule {}
