import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { MemberRole } from '@chores/shared';
import { APP_OWNER, ROLES } from '../decorators/roles.decorator.js';
import { forbidden } from '../errors.js';

/** Global. Enforces `@Roles()` and `@AppOwner()` where a route declares them. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<MemberRole[] | undefined>(ROLES, targets);
    const appOwnerOnly = this.reflector.getAllAndOverride<boolean | undefined>(APP_OWNER, targets);
    if (!roles?.length && !appOwnerOnly) return true;

    const auth = context.switchToHttp().getRequest<Request>().auth;
    if (!auth) throw forbidden();
    if (appOwnerOnly && !auth.isAppOwner) throw forbidden();
    if (roles?.length && !roles.includes(auth.role)) throw forbidden();
    return true;
  }
}
