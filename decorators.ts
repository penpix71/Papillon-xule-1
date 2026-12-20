import { createParamDecorator, ExecutionContext, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { PermissionName } from './permissions';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const PERMISSIONS_KEY = 'permissions';
export const RequirePermissions = (...perms: PermissionName[]) => SetMetadata(PERMISSIONS_KEY, perms);

// Who is making the request. Services take this so every write can be audited.
export interface Actor {
  userId: string;
  schoolId: string;
  name: string;
  roles: string[];
  permissions: string[];
  ip: string | null;
}

export const CurrentActor = createParamDecorator((_data: unknown, ctx: ExecutionContext): Actor => {
  const req = ctx.switchToHttp().getRequest();
  if (!req.user) throw new UnauthorizedException('Sign in required');
  return {
    userId: req.user.userId,
    schoolId: req.user.schoolId,
    name: req.user.name,
    roles: req.user.roles,
    permissions: req.user.permissions,
    ip: req.ip ?? null,
  };
});
