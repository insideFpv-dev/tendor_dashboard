import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Logger, Module, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { addDays } from '../common/dates';
import { fmtIst } from '../common/ist';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';
import { DEFAULT_RULES, offsetsError, RECIPIENT_ROLES, RECIPIENTS, remindTimes, type Recipient, type ReminderEvent } from './reminder-rules';

class RuleDto {
  @IsString() @MaxLength(60) offsets!: string;
  @IsArray() @ArrayMaxSize(5) @IsIn(RECIPIENTS, { each: true }) recipients!: string[];
  @IsBoolean() enabled!: boolean;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(1) @Max(24 * 30) escalateAfterHours?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsIn(RECIPIENTS, { each: true }) escalateTo?: string[];
}

type Rule = { event: string; offsets: string; recipients: string[]; enabled: boolean; escalateAfterHours: number | null; escalateTo: string[] };

@Injectable()
export class RemindersService {
  private readonly logger = new Logger('Reminders');
  private cache: { at: number; rules: Map<string, Rule> } | null = null;
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  /** The rule for an event (Settings → Reminders), falling back to the built-in default. */
  async rule(event: ReminderEvent): Promise<Rule> {
    if (!this.cache || Date.now() - this.cache.at > 60_000) {
      const rows = await this.prisma.reminderRule.findMany();
      this.cache = { at: Date.now(), rules: new Map(rows.map((r) => [r.event, r])) };
    }
    const d = DEFAULT_RULES.find((r) => r.event === event)!;
    return this.cache.rules.get(event) ?? { event, offsets: d.offsets, recipients: d.recipients, enabled: true, escalateAfterHours: d.escalateAfterHours, escalateTo: d.escalateTo };
  }
  clearCache() { this.cache = null; }

  /** Users for recipient groups (ADMIN, MANAGERS, …); DEFAULT means the ids the step passed. */
  async usersFor(groups: string[], defaults: string[] = []): Promise<string[]> {
    const roles = groups.filter((g) => g !== 'DEFAULT').flatMap((g) => RECIPIENT_ROLES[g as Exclude<Recipient, 'DEFAULT'>] ?? []);
    const byRole = roles.length
      ? await this.prisma.user.findMany({ where: { isActive: true, OR: [{ role: { name: { in: roles } } }, { extraRoles: { some: { role: { name: { in: roles } } } } }] }, select: { id: true } })
      : [];
    return [...new Set([...(groups.includes('DEFAULT') ? defaults : []), ...byRole.map((u) => u.id)])];
  }

  /**
   * Creates reminders before `date`. With an `event`, the offsets and recipients come from its rule
   * (Settings → Reminders); otherwise `daysBefore` (0 = on the day). A failure is logged, never
   * failing the step that called it.
   */
  async schedule(opts: { tenderId: string; userIds: string[]; date: Date; daysBefore?: number[]; event?: ReminderEvent; message: string }) {
    try {
      let times: Date[];
      let userIds = opts.userIds;
      if (opts.event) {
        const r = await this.rule(opts.event);
        if (!r.enabled || !r.offsets.trim()) return;
        times = remindTimes(opts.date, r.offsets);
        userIds = await this.usersFor(r.recipients.length ? r.recipients : ['DEFAULT'], opts.userIds);
      } else {
        times = (opts.daysBefore ?? [0]).map((d) => addDays(opts.date, -d)).filter((t) => t > new Date());
      }
      const rows = userIds.flatMap((userId) => times.map((remindAt) => ({ tenderId: opts.tenderId, userId, remindAt, message: opts.message })));
      if (rows.length) await this.prisma.reminder.createMany({ data: rows });
    } catch (e) {
      this.logger.error(`Could not schedule "${opts.message}": ${(e as Error).message}`, (e as Error).stack);
    }
  }

  /** Removes pending reminders, e.g. when an on-hold tender is decided early. */
  cancel(tenderId: string, messageStartsWith: string) {
    return this.prisma.reminder.updateMany({
      where: { tenderId, isDone: false, message: { startsWith: messageStartsWith } },
      data: { isDone: true },
    });
  }

  async daysSetting(key: string, fallback: string): Promise<number[]> {
    return (await this.prisma.getSetting(key, fallback)).split(',').map(Number);
  }

  /** Every 10 minutes: send reminders that are due (in the app and by email). */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async sendDue() {
    const due = await this.prisma.reminder.findMany({ where: { isDone: false, remindAt: { lte: new Date() } } });
    for (const r of due) {
      await this.notifications.notify({
        target: { userIds: [r.userId] },
        actorId: 'system',
        tenderId: r.tenderId,
        type: 'REMINDER',
        message: r.message,
        email: true,
      });
      await this.prisma.reminder.update({ where: { id: r.id }, data: { isDone: true } });
    }
  }

  /**
   * Every hour: escalations (brief v2, Part F 4).
   * - Feasibility or cost price waiting with Tech longer than the rule (48 h) → "Escalated", Admin told once.
   * - A clarification still unanswered close to its due time (12 h) → its owner, the bid owner and Admin told once.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async escalate() {
    try {
      const now = Date.now();
      const tech = await this.rule('TECH_WAITING');
      if (tech.enabled && tech.escalateAfterHours) {
        const open = await this.prisma.tender.findMany({
          where: { state: 'OPEN', onHold: false, currentStep: { in: [2, 3] }, importBatchId: null },
          select: { id: true, bidNo: true, currentStep: true, createdAt: true, stepLogs: { orderBy: { at: 'desc' }, take: 1, select: { at: true } } },
        });
        for (const t of open) {
          const since = t.stepLogs[0]?.at ?? t.createdAt;
          if (now - since.getTime() < tech.escalateAfterHours * 3_600_000) continue;
          const done = await this.prisma.notification.findFirst({ where: { tenderId: t.id, type: 'ESCALATED', createdAt: { gte: since } } });
          if (done) continue;
          const hours = Math.round((now - since.getTime()) / 3_600_000);
          await this.notifications.notify({
            target: { userIds: await this.usersFor(tech.escalateTo) }, actorId: 'system', tenderId: t.id, type: 'ESCALATED', email: true,
            message: `Escalated: ${t.currentStep === 2 ? 'feasibility' : 'cost price'} for ${t.bidNo} has waited ${hours} hours with Tech.`,
          });
        }
      }
      const cq = await this.rule('CLARIFICATION_DUE');
      if (cq.enabled && cq.escalateAfterHours) {
        const soon = new Date(now + cq.escalateAfterHours * 3_600_000);
        const qs = await this.prisma.clarificationQuery.findMany({
          where: { repliedAt: null, escalatedAt: null, replyDue: { lte: soon }, tender: { state: 'OPEN' } },
          include: { tender: { select: { id: true, bidNo: true, ownerId: true, createdById: true } } },
        });
        for (const q of qs) {
          const people = await this.usersFor(cq.escalateTo, []);
          await this.notifications.notify({
            target: { userIds: [...new Set([q.ownerId, q.tender.ownerId ?? q.tender.createdById, ...people].filter((x): x is string => !!x))] },
            actorId: 'system', tenderId: q.tender.id, type: 'ESCALATED', email: true,
            message: `Clarification on ${q.tender.bidNo} is still unanswered; the reply is due ${fmtIst(q.replyDue)}.`,
          });
          await this.prisma.clarificationQuery.update({ where: { id: q.id }, data: { escalatedAt: new Date() } });
        }
      }
    } catch (e) {
      this.logger.error(`Escalation failed: ${(e as Error).message}`);
    }
  }
}

/** Settings → Reminders: the rules, editable by whoever can change settings. */
@Controller('settings/reminders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ReminderRulesController {
  constructor(private prisma: PrismaService, private reminders: RemindersService) {}

  @Get()
  @RequirePermissions(P.settings.view)
  async list() {
    const rows = new Map((await this.prisma.reminderRule.findMany()).map((r) => [r.event, r]));
    return DEFAULT_RULES.map((d) => {
      const r = rows.get(d.event);
      return {
        event: d.event, label: d.label, escalateHint: d.escalateHint ?? null, canEscalate: d.escalateAfterHours !== null, hasOffsets: d.event !== 'TECH_WAITING',
        offsets: r?.offsets ?? d.offsets, recipients: r?.recipients ?? d.recipients, enabled: r?.enabled ?? true,
        escalateAfterHours: r ? r.escalateAfterHours : d.escalateAfterHours, escalateTo: r?.escalateTo ?? d.escalateTo,
      };
    });
  }

  @Put(':event')
  @HttpCode(204)
  @RequirePermissions(P.settings.edit)
  async save(@Param('event') event: string, @Body() dto: RuleDto) {
    const d = DEFAULT_RULES.find((r) => r.event === event);
    if (!d) throw new NotFoundException();
    const err = offsetsError(dto.offsets);
    if (err) throw new BadRequestException(err);
    const data = {
      offsets: dto.offsets.replace(/\s/g, '').toLowerCase(), recipients: dto.recipients, enabled: dto.enabled,
      escalateAfterHours: d.escalateAfterHours === null ? null : dto.escalateAfterHours ?? null, escalateTo: dto.escalateTo ?? [],
    };
    await this.prisma.reminderRule.upsert({ where: { event }, update: data, create: { event, ...data } });
    this.reminders.clearCache(); // new reminders follow at once; ones already scheduled keep their time
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [ReminderRulesController],
  providers: [RemindersService],
  exports: [RemindersService],
})
export class RemindersModule {}
