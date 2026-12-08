import { Controller, Delete, Get, Injectable, Logger, Module, Param, Patch, UseGuards } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../auth/guards';
import { parseCookies, SESSION_COOKIE } from '../auth/auth-rules';
import { MailService } from '../mail/mail.module';
import { allowedOrigins } from '../common/origins';
import { PrismaService } from '../prisma/prisma.module';

/** Pushes live popups. Each user joins a room named after their user id. */
@WebSocketGateway({ cors: { origin: allowedOrigins(), credentials: true } })
export class NotificationsGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  constructor(private jwt: JwtService) {}

  async handleConnection(client: Socket) {
    try {
      // Same httpOnly session cookie as the API (sent by the browser with the connection)
      const token = parseCookies(client.handshake.headers.cookie)[SESSION_COOKIE];
      const { sub } = await this.jwt.verifyAsync(token ?? '', { secret: process.env.JWT_SECRET });
      client.join(sub);
    } catch {
      client.disconnect();
    }
  }

  push(userId: string, payload: unknown) {
    this.server.to(userId).emit('notification', payload);
  }
}

/**
 * Who to notify. Roles resolve to every active user with that role.
 * Admin is included at every stage by the tenders service.
 * The actor (person who made the change) is ALWAYS removed.
 */
export interface NotifyTarget {
  roles?: string[];       // e.g. ['Admin']
  permissions?: string[]; // everyone whose role has any of these, e.g. ['costing.edit'] (works for custom roles)
  userIds?: string[];     // e.g. pre-bid attendees, project team
}

export interface NotifyOptions {
  target: NotifyTarget;
  actorId: string;
  tenderId?: string; // absent for notices not about a tender (e.g. a company document expiring)
  type: string;
  message: string;
  email?: boolean; // key outcomes also go by email
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');
  constructor(private prisma: PrismaService, private gateway: NotificationsGateway, private mail: MailService) {}

  /**
   * Sends after the step is saved. If sending fails, the step still counts: the error is
   * logged instead of being returned to the user (who would otherwise click again).
   */
  async notify(opts: NotifyOptions) {
    try {
      await this.send(opts);
    } catch (e) {
      this.logger.error(`Could not send "${opts.type}" for tender ${opts.tenderId}: ${(e as Error).message}`, (e as Error).stack);
    }
  }

  private async send(opts: NotifyOptions) {
    const byRole = opts.target.roles?.length
      ? await this.prisma.user.findMany({
          where: { isActive: true, role: { name: { in: opts.target.roles } } },
          select: { id: true },
        })
      : [];
    const byPermission = opts.target.permissions?.length
      ? await this.prisma.user.findMany({
          where: {
            isActive: true,
            role: { permissions: { some: { permission: { key: { in: opts.target.permissions } } } } },
          },
          select: { id: true },
        })
      : [];
    const ids = new Set([...byRole.map((u) => u.id), ...byPermission.map((u) => u.id), ...(opts.target.userIds ?? [])]);
    ids.delete(opts.actorId);

    for (const userId of ids) {
      const n = await this.prisma.notification.create({
        data: { userId, tenderId: opts.tenderId, type: opts.type, message: opts.message },
      });
      try {
        this.gateway.push(userId, n); // live popup; the bell still shows it if this fails
      } catch (e) {
        this.logger.warn(`Live popup failed: ${(e as Error).message}`);
      }
    }
    if (opts.email && ids.size) {
      // Key outcomes also go by email (through MailService; only logged if SMTP isn't set up)
      const users = await this.prisma.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { email: true } });
      for (const u of users) await this.mail.send(u.email, `Tender Dashboard: ${opts.message.slice(0, 80)}`, `${opts.message}\n`);
    }
  }

  forUser(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  markRead(userId: string, id: string) {
    return this.prisma.notification.updateMany({ where: { id, userId }, data: { readAt: new Date() } });
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { count };
  }

  /** Clears the user's own list (other people's notifications are untouched). */
  async clearAll(userId: string) {
    const { count } = await this.prisma.notification.deleteMany({ where: { userId } });
    return { count };
  }
}

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.forUser(user.id);
  }

  @Patch('read-all')
  readAll(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user.id);
  }

  @Delete()
  clear(@CurrentUser() user: AuthUser) {
    return this.notifications.clearAll(user.id);
  }

  @Patch(':id/read')
  read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notifications.markRead(user.id, id);
  }
}

@Module({
  imports: [JwtModule.register({ secret: process.env.JWT_SECRET })],
  providers: [NotificationsService, NotificationsGateway],
  controllers: [NotificationsController],
  exports: [NotificationsService],
})
export class NotificationsModule {}
