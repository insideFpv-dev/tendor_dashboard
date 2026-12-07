import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException,
  Param, Patch, Post, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthModule, AuthService } from '../auth/auth.module';
import * as bcrypt from 'bcrypt';
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { ALL_PERMISSIONS, MODULES, P, VISIBILITY } from '../auth/permissions';
import { PrismaService } from '../prisma/prisma.module';

class CreateUserDto {
  @IsString() name!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() @MinLength(8) password!: string;
  @IsString() roleId!: string;
}

class TempPasswordDto {
  @IsString() @MinLength(8) password!: string;
}

class UpdateUserDto {
  @IsOptional() @IsString() roleId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class RoleDto {
  @IsString() @MinLength(2) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsArray() permissionKeys!: string[]; // e.g. ["costing.view", "costing.edit"]
}

class UpdateRoleDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() permissionKeys?: string[];
}

/** Keeps only known keys, and adds "<module>.view" wherever "<module>.edit" is given. */
function normalise(keys: string[]): string[] {
  const set = new Set(keys.filter((k) => ALL_PERMISSIONS.includes(k)));
  for (const k of [...set]) if (k.endsWith('.edit')) set.add(k.replace(/\.edit$/, '.view'));
  if (set.has(VISIBILITY.all)) set.delete(VISIBILITY.ownOnly); // "All tenders" wins
  return [...set];
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findActive(id: string) {
    const u = await this.prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true, email: true, name: true } });
    if (!u) throw new NotFoundException();
    return u;
  }

  list() {
    return this.prisma.user.findMany({
      select: { id: true, name: true, email: true, phone: true, isActive: true, role: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateUserDto) {
    const { password, ...rest } = dto;
    return this.prisma.user.create({
      // A password the admin chose: the user must set their own at first sign-in (audit A11)
      data: { ...rest, email: rest.email.toLowerCase().trim(), passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true },
      select: { id: true, name: true, email: true },
    });
  }

  /** Admin sets a temporary password: the user is signed out and must choose their own at next sign-in. */
  async setTempPassword(id: string, dto: TempPasswordDto) {
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash: await bcrypt.hash(dto.password, 12), mustChangePassword: true, tokenVersion: { increment: 1 } },
    });
  }

  update(id: string, dto: UpdateUserDto, actor?: AuthUser) {
    if (actor?.id === id && (dto.isActive === false || dto.roleId)) {
      throw new BadRequestException('You cannot deactivate yourself or change your own role');
    }
    // Deactivating signs the user out everywhere at once
    const data = dto.isActive === false ? { ...dto, tokenVersion: { increment: 1 } } : dto;
    return this.prisma.user.update({ where: { id }, data, select: { id: true, isActive: true, roleId: true } });
  }

  // ── Roles & module permissions ──

  async roles() {
    const roles = await this.prisma.role.findMany({
      include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      locked: r.name === 'Admin', // Admin always has every permission, so nobody gets locked out
      userCount: r._count.users,
      permissionKeys: r.permissions.map((p) => p.permission.key),
    }));
  }

  private async setPermissions(roleId: string, keys: string[]) {
    const perms = await this.prisma.permission.findMany({ where: { key: { in: normalise(keys) } } });
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) }),
    ]);
  }

  async createRole(dto: RoleDto) {
    if (await this.prisma.role.findUnique({ where: { name: dto.name } })) {
      throw new BadRequestException(`A role called "${dto.name}" already exists`);
    }
    const role = await this.prisma.role.create({ data: { name: dto.name, description: dto.description } });
    await this.setPermissions(role.id, dto.permissionKeys);
    return role;
  }

  async updateRole(id: string, dto: UpdateRoleDto) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException();
    if (role.name === 'Admin') throw new BadRequestException('The Admin role always has full access and cannot be changed');
    if (dto.name && role.isSystem && dto.name !== role.name) {
      throw new BadRequestException('Built-in roles cannot be renamed');
    }
    await this.prisma.role.update({ where: { id }, data: { name: dto.name, description: dto.description } });
    if (dto.permissionKeys) await this.setPermissions(id, dto.permissionKeys);
    return { id };
  }

  async deleteRole(id: string) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new BadRequestException('Built-in roles cannot be deleted');
    if (role._count.users > 0) {
      throw new BadRequestException(`Move the ${role._count.users} user(s) in this role to another role first`);
    }
    await this.prisma.role.delete({ where: { id } });
    return { id };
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
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Patch('users/:id')
  @RequirePermissions(P.users.edit)
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.update(id, dto, actor);
  }

  @Post('users/:id/temp-password')
  @RequirePermissions(P.users.edit)
  @HttpCode(204)
  tempPassword(@Param('id') id: string, @Body() dto: TempPasswordDto) {
    return this.users.setTempPassword(id, dto);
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
  createRole(@Body() dto: RoleDto) {
    return this.users.createRole(dto);
  }

  @Patch('roles/:id')
  @RequirePermissions(P.users.edit)
  updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.users.updateRole(id, dto);
  }

  @Delete('roles/:id')
  @RequirePermissions(P.users.edit)
  deleteRole(@Param('id') id: string) {
    return this.users.deleteRole(id);
  }
}

@Module({ imports: [AuthModule], controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
