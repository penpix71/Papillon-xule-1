import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC, PERMISSIONS_KEY } from './decorators';
import { AccessService } from './access/access.service';

// Verifies the JWT and attaches the user, school and permissions to the request.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException('Sign in required');

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        schoolId: string;
        roles: string[];
        name: string;
      }>(token);
      req.user = {
        userId: payload.sub,
        schoolId: payload.schoolId,
        roles: payload.roles,
        name: payload.name,
        permissions: await this.access.forRoles(payload.schoolId, payload.roles),
      };
      return true;
    } catch {
      throw new UnauthorizedException('Session expired. Sign in again.');
    }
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
