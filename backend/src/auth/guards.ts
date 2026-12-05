import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { PermissionKey } from './permissions';

export interface AuthUser {
  id: string;
  name: string;
  role: string;
  permissions: PermissionKey[];
}

export const JwtAuthGuard = AuthGuard('jwt');

const PERMS_KEY = 'permissions';
/** @RequirePermissions('tender.costing') on a route: user needs ALL listed permissions. */
export const RequirePermissions = (...perms: PermissionKey[]) => SetMetadata(PERMS_KEY, perms);

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionKey[]>(PERMS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required?.length) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    const ok = !!user && required.every((p) => user.permissions.includes(p));
    if (!ok) throw new ForbiddenException('You do not have permission for this action');
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
