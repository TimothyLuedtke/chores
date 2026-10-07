import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthContext } from '../auth-context.js';
import { notSignedIn } from '../errors.js';

/**
 * The signed-in member and their household. The only source of a
 * `householdId` in the API: no request body or path carries one.
 */
export const CurrentMember = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const request = ctx.switchToHttp().getRequest<Request>();
    if (!request.auth) throw notSignedIn();
    return request.auth;
  },
);
