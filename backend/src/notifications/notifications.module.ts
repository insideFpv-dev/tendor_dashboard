import { Controller, Get, Injectable, Module, Param, Patch, UseGuards } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../auth/guards';
import { PrismaService } from '../prisma/prisma.module';

/** Pushes live popups. Each user joins a room named after their user id. */
@WebSocketGateway({ cors: { origin: process.env.FRONTEND_URL } })
export class NotificationsGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  constructor(private jwt: JwtService) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token as string;
      const { sub } = await this.jwt.verifyAsync(token, { secret: process.env.JWT_SECRET });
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

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService, private gateway: NotificationsGateway) {}

  async notify(opts: {
    target: NotifyTarget;
    actorId: string;
    tenderId: string;
    type: string;
    message: string;
    email?: boolean; // key outcomes also go by email
  }) {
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
      this.gateway.push(userId, n);
    }
    if (opts.email) {
      // TODO: send email (Resend / SES) to the same users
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
}

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.forUser(user.id);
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
