import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ALLOW_WHILE_MUST_CHANGE, IS_PLATFORM, IS_PUBLIC, PERMISSIONS_KEY } from './decorators';
import { AccessService } from './access/access.service';

// What the token carries. School tokens have schoolId and roles. The application admin's token has platform: true.
// mc: true means the person still has a temporary password and may only call the routes that let them change it.
export interface TokenPayload {
  sub: string;
  name: string;
  schoolId?: string;
  roles?: string[];
  platform?: boolean;
  mc?: boolean;
}

// Verifies the JWT and attaches the user, school and permissions to the request.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const isPlatformRoute = !!this.reflector.getAllAndOverride<boolean>(IS_PLATFORM, targets);
    const allowWhileMustChange = !!this.reflector.getAllAndOverride<boolean>(ALLOW_WHILE_MUST_CHANGE, targets);

    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException('Sign in required');

    let payload: TokenPayload;
    try {
      payload = await this.jwt.verifyAsync<TokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Session expired. Sign in again.');
    }

    if (payload.platform) {
      if (!isPlatformRoute) throw new UnauthorizedException('Sign in required');
      req.platform = { adminId: payload.sub, name: payload.name };
      return true;
    }
    if (isPlatformRoute) throw new ForbiddenException('Only the application admin can do this.');
    if (!payload.schoolId) throw new UnauthorizedException('Sign in again.');
    if (payload.mc && !allowWhileMustChange) {
      throw new ForbiddenException('Choose a new password before you carry on.');
    }

    const roles = payload.roles ?? [];
    req.user = {
      userId: payload.sub,
      schoolId: payload.schoolId,
      roles,
      name: payload.name,
      permissions: await this.access.forRoles(payload.schoolId, roles),
    };
    return true;
  }
}

// Checks every permission named on the route. All must be held.
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!required || required.length === 0) return true;
    const req = ctx.switchToHttp().getRequest();
    const have: string[] = req.user?.permissions ?? [];
    const missing = required.filter((p) => !have.includes(p));
    if (missing.length) throw new ForbiddenException(`Missing permission: ${missing.join(', ')}`);
    return true;
  }
}
