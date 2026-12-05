import { Injectable, Logger, Module } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { addDays } from '../common/dates';
import { NotificationsModule, NotificationsService } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class RemindersService {
  private readonly logger = new Logger('Reminders');
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  /**
   * Creates one reminder per user, `daysBefore` days before `date` (0 = on the day).
   * Called after a step is saved, so a failure is logged rather than failing the step.
   */
  async schedule(opts: { tenderId: string; userIds: string[]; date: Date; daysBefore: number[]; message: string }) {
    try {
      await this.create(opts);
    } catch (e) {
      this.logger.error(`Could not schedule "${opts.message}": ${(e as Error).message}`, (e as Error).stack);
    }
  }

  private async create(opts: { tenderId: string; userIds: string[]; date: Date; daysBefore: number[]; message: string }) {
    const rows = opts.userIds.flatMap((userId) =>
      opts.daysBefore
        .map((d) => addDays(opts.date, -d))
        .filter((remindAt) => remindAt > new Date())
        .map((remindAt) => ({ tenderId: opts.tenderId, userId, remindAt, message: opts.message })),
    );
    if (rows.length) await this.prisma.reminder.createMany({ data: rows });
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

  /** Every 10 minutes: send reminders that are due. */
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
}

@Module({
  imports: [NotificationsModule],
  providers: [RemindersService],
  exports: [RemindersService],
})
export class RemindersModule {}
