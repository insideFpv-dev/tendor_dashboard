import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException,
  Param, Patch, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthModule, AuthService } from '../auth/auth.module';
import * as bcrypt from 'bcrypt';
import { IsArray, IsBoolean, IsDateString, IsEmail, IsInt, IsOptional, IsString, Max, Min, MinLength, ValidateIf } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { ALL_PERMISSIONS, MODULES, P, VISIBILITY } from '../auth/permissions';
import { PrismaService } from '../prisma/prisma.module';

/** Setting holding the names of built-in roles Admin deleted, so the seed does not create them again. */
export const DELETED_ROLES_KEY = 'DELETED_ROLES';

class CreateUserDto {
  @IsString() name!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() @MinLength(8) password!: string;
  @IsString() roleId!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) extraRoleIds?: string[];
  @IsOptional() @IsDateString() accessUntil?: string;
}

class TempPasswordDto {
  @IsString() @MinLength(8) password!: string;
}

class UpdateUserDto {
  @IsOptional() @IsString() roleId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Additional roles: the widest permission of all roles applies */
  @IsOptional() @IsArray() @IsString({ each: true }) extraRoleIds?: string[];
  /** Temporary access (e.g. Auditor); null removes the end date */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() accessUntil?: string | null;
}

class RoleDto {
  @IsString() @MinLength(2) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsArray() permissionKeys!: string[]; // e.g. ["costing.view", "costing.edit"]
  @IsOptional() @IsBoolean() twoFactor?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(24 * 30) sessionHours?: number;
}

class UpdateRoleDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() permissionKeys?: string[];
  @IsOptional() @IsBoolean() twoFactor?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(24 * 30) sessionHours?: number;
}

/** Keeps only known keys, and adds "<module>.view" wherever "<module>.edit" is given. */
function normalise(keys: string[]): string[] {
  const set = new Set(keys.filter((k) => ALL_PERMISSIONS.includes(k)));
  for (const k of [...set]) if (k.endsWith('.edit')) set.add(k.replace(/\.edit$/, '.view'));
  // One record scope: All tenders wins, then "assigned", then "own only"
  if (set.has(VISIBILITY.all)) { set.delete(VISIBILITY.ownOnly); set.delete(VISIBILITY.assigned); }
  if (set.has(VISIBILITY.assigned)) set.delete(VISIBILITY.ownOnly);
  return [...set];
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  /** Read-only log of every role and access change (brief v2, Part D) */
  private plog(actor: AuthUser, action: string, x: { roleId?: string; roleName?: string; userId?: string; userName?: string; before?: unknown; after?: unknown }) {
    return this.prisma.permissionLog.create({
      data: { actorId: actor.id, action, roleId: x.roleId, roleName: x.roleName, userId: x.userId, userName: x.userName,
        before: (x.before ?? undefined) as Prisma.InputJsonValue | undefined, after: (x.after ?? undefined) as Prisma.InputJsonValue | undefined },
    });
  }

  /** Giving someone Admin, or changing an Admin, is for Admin only (HR edits users too). */
  private async guardAdmin(actor: AuthUser, roleIds: string[], targetUserId?: string) {
    if (actor.realRole === 'Admin') return;
    const admin = await this.prisma.role.findUnique({ where: { name: 'Admin' }, select: { id: true } });
    if (admin && roleIds.includes(admin.id)) throw new ForbiddenException('Only Admin can give the Admin role');
    if (targetUserId) {
      const t = await this.prisma.user.findUnique({ where: { id: targetUserId }, select: { role: { select: { name: true } }, extraRoles: { select: { role: { select: { name: true } } } } } });
      if (t && (t.role.name === 'Admin' || t.extraRoles.some((e) => e.role.name === 'Admin'))) throw new ForbiddenException('Only Admin can change an Admin user');
    }
  }

  async findActive(id: string) {
    const u = await this.prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true, email: true, name: true } });
    if (!u) throw new NotFoundException();
    return u;
  }

  async list() {
    const rows = await this.prisma.user.findMany({
      select: {
        id: true, name: true, email: true, phone: true, isActive: true, accessUntil: true, createdAt: true,
        role: { select: { id: true, name: true } }, extraRoles: { select: { role: { select: { id: true, name: true } } } },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map(({ extraRoles, ...u }) => ({ ...u, extraRoles: extraRoles.map((e) => e.role) }));
  }

  async create(dto: CreateUserDto, actor: AuthUser) {
    const { password, extraRoleIds, accessUntil, ...rest } = dto;
    await this.guardAdmin(actor, [dto.roleId, ...(extraRoleIds ?? [])]);
    const u = await this.prisma.user.create({
      // A password the admin chose: the user must set their own at first sign-in (audit A11)
      data: {
        ...rest, email: rest.email.toLowerCase().trim(), passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true,
        accessUntil: accessUntil ? new Date(accessUntil) : null,
        extraRoles: { create: [...new Set(extraRoleIds ?? [])].filter((r) => r !== dto.roleId).map((roleId) => ({ roleId })) },
      },
      select: { id: true, name: true, email: true, role: { select: { name: true } } },
    });
    await this.plog(actor, 'USER_CREATED', { userId: u.id, userName: u.name, after: { role: u.role.name, extraRoleIds, accessUntil } });
    return { id: u.id, name: u.name, email: u.email };
  }

  /** Admin sets a temporary password: the user is signed out and must choose their own at next sign-in. */
  async setTempPassword(id: string, dto: TempPasswordDto, actor: AuthUser) {
    await this.guardAdmin(actor, [], id);
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash: await bcrypt.hash(dto.password, 12), mustChangePassword: true, tokenVersion: { increment: 1 } },
    });
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    if (actor.id === id && (dto.isActive === false || dto.roleId || dto.extraRoleIds || dto.accessUntil !== undefined)) {
      throw new BadRequestException('You cannot deactivate yourself or change your own roles or access');
    }
    const before = await this.prisma.user.findUnique({ where: { id }, include: { role: true, extraRoles: { include: { role: true } } } });
    if (!before) throw new NotFoundException();
    await this.guardAdmin(actor, [...(dto.roleId ? [dto.roleId] : []), ...(dto.extraRoleIds ?? [])], id);
    const mainRole = dto.roleId ?? before.roleId;
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id },
        data: {
          ...(dto.roleId ? { roleId: dto.roleId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.accessUntil !== undefined ? { accessUntil: dto.accessUntil ? new Date(dto.accessUntil) : null } : {}),
          // Deactivating signs the user out everywhere at once
          ...(dto.isActive === false ? { tokenVersion: { increment: 1 } } : {}),
        },
      }),
      ...(dto.extraRoleIds ? [
        this.prisma.userExtraRole.deleteMany({ where: { userId: id } }),
        this.prisma.userExtraRole.createMany({ data: [...new Set(dto.extraRoleIds)].filter((r) => r !== mainRole).map((roleId) => ({ userId: id, roleId })) }),
      ] : []),
    ]);
    const after = await this.prisma.user.findUniqueOrThrow({ where: { id }, include: { role: true, extraRoles: { include: { role: true } } } });
    const view = (u: NonNullable<typeof before>) => ({ role: u.role.name, extraRoles: u.extraRoles.map((e) => e.role.name), isActive: u.isActive, accessUntil: u.accessUntil });
    if (JSON.stringify(view(before)) !== JSON.stringify(view(after))) {
      const action = dto.isActive !== undefined && before.isActive !== after.isActive ? 'USER_ACTIVE' : dto.accessUntil !== undefined && !dto.roleId && !dto.extraRoleIds ? 'USER_ACCESS_UNTIL' : 'USER_ROLES';
      await this.plog(actor, action, { userId: id, userName: after.name, before: view(before), after: view(after) });
    }
    return { id, isActive: after.isActive, roleId: after.roleId };
  }

  // ── Roles & module permissions ──

  async roles() {
    const roles = await this.prisma.role.findMany({
      include: {
        permissions: { include: { permission: true } },
        users: { where: { isActive: true }, select: { id: true, name: true, createdAt: true } },
        extraUsers: { where: { user: { isActive: true } }, select: { user: { select: { id: true, name: true, createdAt: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return roles.map((r) => {
      const users = [...r.users, ...r.extraUsers.map((e) => e.user)];
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        locked: r.name === 'Admin', // Admin always has every permission, so nobody gets locked out
        twoFactor: r.twoFactor,
        sessionHours: r.sessionHours,
        userCount: users.length,
        users,
        permissionKeys: r.permissions.map((p) => p.permission.key),
      };
    });
  }

  private async setPermissions(roleId: string, keys: string[]) {
    const perms = await this.prisma.permission.findMany({ where: { key: { in: normalise(keys) } } });
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) }),
    ]);
  }

  private keysOf(roleId: string) {
    return this.prisma.rolePermission.findMany({ where: { roleId }, select: { permission: { select: { key: true } } } }).then((r) => r.map((x) => x.permission.key).sort());
  }

  private onlyAdmin(actor: AuthUser) {
    if (actor.realRole !== 'Admin') throw new ForbiddenException('Only Admin can create or change roles');
  }

  async createRole(dto: RoleDto, actor: AuthUser) {
    this.onlyAdmin(actor);
    if (await this.prisma.role.findUnique({ where: { name: dto.name } })) {
      throw new BadRequestException(`A role called "${dto.name}" already exists`);
    }
    // Re-creating a deleted built-in role by name: the seed may manage it again
    const del = await this.prisma.setting.findUnique({ where: { key: DELETED_ROLES_KEY } });
    if (del) await this.prisma.setting.update({ where: { key: DELETED_ROLES_KEY }, data: { value: JSON.stringify((JSON.parse(del.value) as string[]).filter((n) => n !== dto.name)) } });
    const role = await this.prisma.role.create({ data: { name: dto.name, description: dto.description, twoFactor: dto.twoFactor ?? false, sessionHours: dto.sessionHours ?? 8 } });
    await this.setPermissions(role.id, dto.permissionKeys);
    await this.plog(actor, 'ROLE_CREATED', { roleId: role.id, roleName: role.name, after: { permissions: await this.keysOf(role.id), twoFactor: role.twoFactor, sessionHours: role.sessionHours } });
    return role;
  }

  async updateRole(id: string, dto: UpdateRoleDto, actor: AuthUser) {
    this.onlyAdmin(actor);
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException();
    if (role.name === 'Admin' && (dto.permissionKeys || dto.name)) throw new BadRequestException('The Admin role always has full access and cannot be changed');
    if (dto.name && role.isSystem && dto.name !== role.name) {
      throw new BadRequestException('Built-in roles cannot be renamed');
    }
    const before = { name: role.name, description: role.description, twoFactor: role.twoFactor, sessionHours: role.sessionHours, permissions: await this.keysOf(id) };
    await this.prisma.role.update({ where: { id }, data: { name: dto.name, description: dto.description, twoFactor: dto.twoFactor, sessionHours: dto.sessionHours } });
    if (dto.permissionKeys) await this.setPermissions(id, dto.permissionKeys);
    const r = await this.prisma.role.findUniqueOrThrow({ where: { id } });
    const after = { name: r.name, description: r.description, twoFactor: r.twoFactor, sessionHours: r.sessionHours, permissions: await this.keysOf(id) };
    // Log only what changed, with before and after
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (changed.length) {
      const pick = (o: typeof after) => Object.fromEntries(changed.map((k) => [k, k === 'permissions' ? undefined : o[k]]));
      const added = after.permissions.filter((k) => !before.permissions.includes(k));
      const removed = before.permissions.filter((k) => !after.permissions.includes(k));
      await this.plog(actor, 'ROLE_UPDATED', {
        roleId: id, roleName: r.name,
        before: { ...pick(before), ...(removed.length ? { removed } : {}) },
        after: { ...pick(after), ...(added.length ? { added } : {}) },
      });
    }
    return { id };
  }

  async deleteRole(id: string, actor: AuthUser) {
    this.onlyAdmin(actor);
    const role = await this.prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true, extraUsers: true } } } });
    if (!role) throw new NotFoundException();
    if (role.name === 'Admin') throw new BadRequestException('The Admin role cannot be deleted');
    if (role._count.users > 0) {
      throw new BadRequestException(`${role._count.users} user${role._count.users === 1 ? ' has' : 's have'} this as their main role. Give them another role on Users first.`);
    }
    const before = { permissions: await this.keysOf(id) };
    await this.prisma.role.delete({ where: { id } }); // extra-role links cascade
    // A deleted built-in role must not come back on the next deploy (the seed creates missing built-in roles)
    if (role.isSystem) {
      const row = await this.prisma.setting.findUnique({ where: { key: DELETED_ROLES_KEY } });
      const names = new Set<string>(row ? (JSON.parse(row.value) as string[]) : []);
      names.add(role.name);
      await this.prisma.setting.upsert({ where: { key: DELETED_ROLES_KEY }, update: { value: JSON.stringify([...names]) }, create: { key: DELETED_ROLES_KEY, value: JSON.stringify([...names]) } });
    }
    await this.plog(actor, 'ROLE_DELETED', { roleId: id, roleName: role.name, before });
    return { id };
  }

  async permissionLog(roleId?: string) {
    const rows = await this.prisma.permissionLog.findMany({ where: roleId ? { roleId } : {}, orderBy: { at: 'desc' }, take: 300 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map((r) => ({ ...r, actor: names.get(r.actorId) ?? '—' }));
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private users: UsersService, private auth: AuthService) {}

  // Any logged-in user: needed for the employee dropdowns (pre-bid attendees, team, TEC)
  @Get('employees')
  employees() {
    return this.users.list();
  }

  @Post('users')
  @RequirePermissions(P.users.edit)
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.create(dto, actor);
  }

  @Patch('users/:id')
  @RequirePermissions(P.users.edit)
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.update(id, dto, actor);
  }

  @Post('users/:id/temp-password')
  @RequirePermissions(P.users.edit)
  @HttpCode(204)
  tempPassword(@Param('id') id: string, @Body() dto: TempPasswordDto, @CurrentUser() actor: AuthUser) {
    return this.users.setTempPassword(id, dto, actor);
  }

  /** Emails the user a one-time link to choose a new password (needs SMTP set up). */
  @Post('users/:id/send-reset')
  @RequirePermissions(P.users.edit)
  async sendReset(@Param('id') id: string, @Req() req: Request) {
    const user = await this.users.findActive(id);
    return this.auth.sendResetLink(user, req.headers.origin);
  }

  /** The module list the Roles page shows (labels and what View / Edit allow). */
  @Get('modules')
  @RequirePermissions(P.users.view)
  modules() {
    return MODULES;
  }

  @Get('roles')
  @RequirePermissions(P.users.view)
  roles() {
    return this.users.roles();
  }

  @Post('roles')
  @RequirePermissions(P.users.edit)
  createRole(@Body() dto: RoleDto, @CurrentUser() actor: AuthUser) {
    return this.users.createRole(dto, actor);
  }

  @Patch('roles/:id')
  @RequirePermissions(P.users.edit)
  updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto, @CurrentUser() actor: AuthUser) {
    return this.users.updateRole(id, dto, actor);
  }

  @Delete('roles/:id')
  @RequirePermissions(P.users.edit)
  deleteRole(@Param('id') id: string, @CurrentUser() actor: AuthUser) {
    return this.users.deleteRole(id, actor);
  }

  /** Who changed which role or user, with before and after (read-only) */
  @Get('permission-log')
  @RequirePermissions(P.activityLog.view)
  permissionLog(@Query('roleId') roleId?: string) {
    return this.users.permissionLog(roleId);
  }
}

@Module({ imports: [AuthModule], controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
