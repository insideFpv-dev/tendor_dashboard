import { BadRequestException, Body, Controller, Get, Injectable, Module, Param, Patch, Post, UseGuards } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { PERMISSIONS } from '../auth/permissions';
import { PrismaService } from '../prisma/prisma.module';

class CreateUserDto {
  @IsString() name!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() @MinLength(8) password!: string;
  @IsString() roleId!: string;
}

class UpdateUserDto {
  @IsOptional() @IsString() roleId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class CreateRoleDto {
  @IsString() name!: string;
  @IsArray() permissionKeys!: string[];
}

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  list() {
    return this.prisma.user.findMany({
      select: { id: true, name: true, email: true, phone: true, isActive: true, role: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateUserDto) {
    const { password, ...rest } = dto;
    return this.prisma.user.create({
      data: { ...rest, passwordHash: await bcrypt.hash(password, 10) },
      select: { id: true, name: true, email: true },
    });
  }

  update(id: string, dto: UpdateUserDto, actor?: AuthUser) {
    if (actor?.id === id && (dto.isActive === false || dto.roleId)) {
      throw new BadRequestException('You cannot deactivate yourself or change your own role');
    }
    return this.prisma.user.update({ where: { id }, data: dto, select: { id: true, isActive: true, roleId: true } });
  }

  roles() {
    return this.prisma.role.findMany({ include: { permissions: { include: { permission: true } } } });
  }

  // Later phase: Admin creates custom roles from the permission list.
  async createRole(dto: CreateRoleDto) {
    const perms = await this.prisma.permission.findMany({ where: { key: { in: dto.permissionKeys } } });
    return this.prisma.role.create({
      data: { name: dto.name, permissions: { create: perms.map((p) => ({ permissionId: p.id })) } },
    });
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private users: UsersService) {}

  // Any logged-in user: needed for the employee dropdowns (pre-bid attendees, team)
  @Get('employees')
  employees() {
    return this.users.list();
  }

  @Post('users')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }

  @Patch('users/:id')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthUser) {
    return this.users.update(id, dto, actor);
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  roles() {
    return this.users.roles();
  }

  @Post('roles')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  createRole(@Body() dto: CreateRoleDto) {
    return this.users.createRole(dto);
  }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
