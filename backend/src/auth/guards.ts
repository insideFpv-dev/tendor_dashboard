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
import { ALLOWED_BEFORE_PASSWORD_SET } from './auth-rules';
import { PermissionKey } from './permissions';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: string;
  /** The user's own main role, even while Admin views as another role */
  realRole?: string;
  roles?: string[];
  mustChangePassword?: boolean;
  accessUntil?: Date | null;
  permissions: PermissionKey[];
  /** Admin is previewing the app as this role: read-only */
  viewAs?: { roleId: string; role: string } | null;
}

/**
 * Checks the session cookie. A user an admin created (or reset) must choose their own
 * password before anything else works (audit A11).
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const ok = (await super.canActivate(ctx)) as boolean;
    const req = ctx.switchToHttp().getRequest();
    const user = req.user as AuthUser | undefined;
    const path: string = req.path ?? req.url ?? '';
    if (user?.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_SET.some((p) => path.endsWith(p))) {
      throw new ForbiddenException('Set your own password first');
    }
    // "View as role" is a preview: nothing can be changed until Admin stops it
    if (user?.viewAs && req.method !== 'GET' && !['/auth/view-as', '/auth/view-as/stop', '/auth/logout'].some((p) => path.endsWith(p))) {
      throw new ForbiddenException(`You are viewing as ${user.viewAs.role}: read-only. Stop "View as" to make changes.`);
    }
    return ok;
  }
}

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
