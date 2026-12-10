import {
  Body, Controller, Get, HttpCode, HttpException, HttpStatus, Injectable, Logger, Module, Post, Req, Res,
  ServiceUnavailableException, UnauthorizedException, UseGuards, BadRequestException,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule, PassportStrategy } from '@nestjs/passport';
import * as bcrypt from 'bcrypt';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import { createHash, randomBytes, randomInt } from 'crypto';
import type { Request, Response } from 'express';
import { Strategy } from 'passport-jwt';
import { allowedOrigins } from '../common/origins';
import { MailService } from '../mail/mail.module';
import { PrismaService } from '../prisma/prisma.module';
import { AttemptLimiter, mergeRoles, parseCookies, passwordProblem, SESSION_COOKIE, VIEW_AS_COOKIE } from './auth-rules';
import { AuthUser, CurrentUser, JwtAuthGuard } from './guards';
import { PermissionKey } from './permissions';

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MaxLength(200) password!: string;
}
class ChangePasswordDto {
  @IsString() @MaxLength(200) currentPassword!: string;
  @IsString() @MaxLength(200) newPassword!: string;
}
class ForgotDto {
  @IsEmail() email!: string;
}
class VerifyCodeDto {
  @IsString() @MaxLength(200) ticket!: string;
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' }) code!: string;
}
class ViewAsDto {
  @IsString() @MaxLength(100) roleId!: string;
}
class ResetDto {
  @IsString() @MaxLength(200) token!: string;
  @IsString() @MaxLength(200) newPassword!: string;
}

const DEFAULT_SESSION_HOURS = Number(process.env.SESSION_HOURS ?? 8);
const CODE_MINUTES = 10;
/**
 * Two-step login is switched off (10 Dec 2026): password only. The code is kept; to bring it back,
 * set TWO_FACTOR=on in backend/.env and the roles' setting applies again.
 */
const twoFactorOn = () => process.env.TWO_FACTOR === 'on';
const ROLE_INCLUDE = { permissions: { include: { permission: true } } } as const;
const RESET_MINUTES = 30;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');
  // 10 wrong passwords per email per 15 minutes, 3 reset emails per email per hour
  private loginLimiter = new AttemptLimiter(10, 15 * 60_000);
  private codeLimiter = new AttemptLimiter(10, 15 * 60_000);
  private resetLimiter = new AttemptLimiter(3, 60 * 60_000);

  constructor(private prisma: PrismaService, private jwt: JwtService, private mail: MailService) {}

  /** Signs the user in by setting the httpOnly session cookie. The token never reaches page scripts. */
  async login(dto: LoginDto, res: Response) {
    const email = dto.email.toLowerCase().trim();
    if (!this.loginLimiter.hit(email)) {
      throw new HttpException('Too many attempts. Wait 15 minutes and try again, or reset your password.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (!user || !user.isActive || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Wrong email or password');
    }
    this.loginLimiter.clear(email);
    if (user.accessUntil && user.accessUntil < new Date()) throw new UnauthorizedException('Your access has ended. Ask Admin to extend it.');
    const policy = await this.policyOf(user.id);
    if (policy.twoFactor && twoFactorOn()) {
      // Two-step login (Admin, Accounts, HR by default): a 6-digit code by email, valid 10 minutes
      const ticket = randomBytes(32).toString('base64url');
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      await this.prisma.loginCode.create({
        data: { userId: user.id, ticketHash: hashToken(ticket), codeHash: hashToken(`${ticket}:${code}`), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
      });
      const sent = await this.mail.send(user.email, `Your sign-in code: ${code}`,
        `Hello ${user.name},\n\nYour Tender Dashboard sign-in code is ${code}. It expires in ${CODE_MINUTES} minutes.\n\nIf you didn't just sign in, change your password: someone knows it.\n`);
      // Not set up: the code is written to the backend log. Set up but failing: say so (TWO_FACTOR=off is the way out)
      if (!sent && this.mail.configured) throw new ServiceUnavailableException('The sign-in code could not be emailed. Try again in a minute, or ask the server admin.');
      const [name, domain] = user.email.split('@');
      return { twoFactor: true, ticket, sentTo: `${name!.slice(0, 2)}…@${domain}` };
    }
    await this.setSession(res, user.id, user.tokenVersion, policy.sessionHours);
    return { mustChangePassword: user.mustChangePassword };
  }

  /** Second step: the emailed code. Five wrong codes and the ticket is spent. */
  async verifyCode(dto: VerifyCodeDto, res: Response) {
    const row = await this.prisma.loginCode.findUnique({ where: { ticketHash: hashToken(dto.ticket) }, include: { user: true } });
    if (!row || row.usedAt || row.expiresAt < new Date() || row.attempts >= 5 || !row.user.isActive) {
      throw new UnauthorizedException('This code has expired. Sign in again to get a new one.');
    }
    if (!this.codeLimiter.hit(row.userId)) throw new HttpException('Too many attempts. Wait 15 minutes and try again.', HttpStatus.TOO_MANY_REQUESTS);
    if (hashToken(`${dto.ticket}:${dto.code}`) !== row.codeHash) {
      await this.prisma.loginCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new UnauthorizedException('Wrong code');
    }
    await this.prisma.loginCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    this.codeLimiter.clear(row.userId);
    const policy = await this.policyOf(row.userId);
    await this.setSession(res, row.userId, row.user.tokenVersion, policy.sessionHours);
    return { mustChangePassword: row.user.mustChangePassword };
  }

  /** Session hours and two-step login from all of the user's roles. */
  private async policyOf(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId }, include: { role: { include: ROLE_INCLUDE }, extraRoles: { include: { role: { include: ROLE_INCLUDE } } } },
    });
    return mergeRoles([u.role, ...u.extraRoles.map((e) => e.role)].map((r) => ({ permissions: [], sessionHours: r.sessionHours, twoFactor: r.twoFactor })));
  }

  /** Admin previews the app as a role sees it (read-only). */
  async viewAs(user: AuthUser, roleId: string, res: Response) {
    if (user.realRole !== 'Admin') throw new UnauthorizedException('Only Admin can view as a role');
    const role = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) throw new BadRequestException('Role not found');
    res.cookie(VIEW_AS_COOKIE, role.id, { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/', maxAge: 2 * 3_600_000 });
    return { role: role.name };
  }

  stopViewAs(res: Response) {
    res.clearCookie(VIEW_AS_COOKIE, { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/' });
  }

  /** Signs out everywhere: bumping tokenVersion makes every earlier session token invalid. */
  async logout(userId: string, res: Response) {
    await this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
    this.clearSession(res);
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto, res: Response) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await bcrypt.compare(dto.currentPassword, u.passwordHash))) throw new BadRequestException('Your current password is wrong');
    if (dto.newPassword === dto.currentPassword) throw new BadRequestException('Choose a password different from the current one');
    await this.setPassword(u.id, u.email, dto.newPassword);
    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    await this.setSession(res, fresh.id, fresh.tokenVersion, (await this.policyOf(fresh.id)).sessionHours); // other devices are signed out, this one stays in
  }

  /**
   * Emails a one-time reset link (valid 30 minutes). Always answers the same way, so nobody
   * can use this form to find out which emails have accounts.
   */
  async forgot(dto: ForgotDto, origin: string | undefined) {
    const email = dto.email.toLowerCase().trim();
    const answer = { message: 'If that email has an account, a reset link has been sent to it.' };
    if (!this.resetLimiter.hit(email)) return answer;
    const user = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, isActive: true } });
    if (!user) return answer;
    await this.sendResetLink(user, origin);
    return answer;
  }

  /** Also used by Admin on the Users page ("Send password reset link"). */
  async sendResetLink(user: { id: string; email: string; name: string }, origin: string | undefined) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordReset.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) },
    });
    const base = origin && allowedOrigins().includes(origin) ? origin : allowedOrigins()[0];
    const link = `${base}/reset-password?token=${token}`;
    const sent = await this.mail.send(
      user.email,
      'Reset your Tender Dashboard password',
      `Hello ${user.name},\n\nUse this link to choose a new password for the insideFPV Tender Dashboard. It works once and expires in ${RESET_MINUTES} minutes:\n\n${link}\n\nIf you didn't ask for this, ignore this email; your password stays the same.\n`,
    );
    return { sent };
  }

  async reset(dto: ResetDto) {
    const row = await this.prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(dto.token) }, include: { user: true } });
    if (!row || row.usedAt || row.expiresAt < new Date() || !row.user.isActive) {
      throw new BadRequestException('This reset link is invalid or has expired. Ask for a new one.');
    }
    await this.setPassword(row.userId, row.user.email, dto.newPassword);
    await this.prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  }

  /** Sets a password the user chose: checks the rule, clears "must change", signs out other sessions. */
  private async setPassword(userId: string, email: string, password: string) {
    const problem = passwordProblem(password, email);
    if (problem) throw new BadRequestException(problem);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(password, 12), mustChangePassword: false, tokenVersion: { increment: 1 } },
    });
  }

  private async setSession(res: Response, userId: string, tokenVersion: number, hours = DEFAULT_SESSION_HOURS) {
    const token = await this.jwt.signAsync({ sub: userId, v: tokenVersion }, { expiresIn: `${hours}h` });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, // page scripts can't read it, so an injected script can't steal the login
      sameSite: 'lax', // not sent by other websites' forms or requests
      secure: process.env.COOKIE_SECURE === 'true', // turn on once the site runs on HTTPS
      maxAge: hours * 3_600_000,
      path: '/',
    });
  }

  private clearSession(res: Response) {
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/' });
    this.stopViewAs(res);
  }

  /**
   * Loads the user with the permissions of all their roles fresh on every request, so role changes
   * apply at once. With Admin's "View as role" cookie, the permissions are that role's (read-only).
   */
  async loadAuthUser(userId: string, tokenVersion?: number, viewAsRoleId?: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: { include: ROLE_INCLUDE }, extraRoles: { include: { role: { include: ROLE_INCLUDE } } } },
    });
    if (!user || !user.isActive) throw new UnauthorizedException();
    if (tokenVersion !== undefined && tokenVersion !== user.tokenVersion) throw new UnauthorizedException('Signed out. Please sign in again.');
    if (user.accessUntil && user.accessUntil < new Date()) throw new UnauthorizedException('Your access has ended. Ask Admin to extend it.');
    const keysOf = (r: { permissions: { permission: { key: string } }[] }) => r.permissions.map((rp) => rp.permission.key);
    const roles = [user.role, ...user.extraRoles.map((e) => e.role)];
    const merged = mergeRoles(roles.map((r) => ({ permissions: keysOf(r), sessionHours: r.sessionHours, twoFactor: r.twoFactor })));
    const base: AuthUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role.name,
      realRole: user.role.name,
      roles: roles.map((r) => r.name),
      mustChangePassword: user.mustChangePassword,
      accessUntil: user.accessUntil,
      permissions: merged.permissions as PermissionKey[],
      viewAs: null,
    };
    if (viewAsRoleId && user.role.name === 'Admin') {
      const r = await this.prisma.role.findUnique({ where: { id: viewAsRoleId }, include: ROLE_INCLUDE });
      if (r) return { ...base, role: r.name, roles: [r.name], permissions: keysOf(r) as PermissionKey[], viewAs: { roleId: r.id, role: r.name } };
    }
    return base;
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private auth: AuthService) {
    super({
      // The login comes only from the httpOnly cookie, never from page scripts
      jwtFromRequest: (req: Request) => parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? null,
      secretOrKey: process.env.JWT_SECRET,
      passReqToCallback: true,
    });
  }
  validate(req: Request, payload: { sub: string; v?: number }) {
    return this.auth.loadAuthUser(payload.sub, payload.v ?? 0, parseCookies(req.headers.cookie)[VIEW_AS_COOKIE]);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(dto, res);
  }

  @Post('login/verify')
  @HttpCode(200)
  verify(@Body() dto: VerifyCodeDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.verifyCode(dto, res);
  }

  @Post('view-as')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  viewAs(@CurrentUser() user: AuthUser, @Body() dto: ViewAsDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.viewAs(user, dto.roleId, res);
  }

  @Post('view-as/stop')
  @HttpCode(204)
  stopViewAs(@Res({ passthrough: true }) res: Response) {
    this.auth.stopViewAs(res);
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(user.id, res);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Post('change-password')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Res({ passthrough: true }) res: Response) {
    return this.auth.changePassword(user, dto, res);
  }

  @Post('forgot-password')
  @HttpCode(200)
  forgot(@Body() dto: ForgotDto, @Req() req: Request) {
    return this.auth.forgot(dto, req.headers.origin);
  }

  @Post('reset-password')
  @HttpCode(204)
  reset(@Body() dto: ResetDto) {
    return this.auth.reset(dto);
  }
}

@Module({
  imports: [
    PassportModule,
    JwtModule.register({ secret: process.env.JWT_SECRET }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService],
})
export class AuthModule {}

