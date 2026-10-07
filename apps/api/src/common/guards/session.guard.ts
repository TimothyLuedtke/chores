import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppConfig } from '../../config/app-config.service.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { IS_PUBLIC } from '../decorators/public.decorator.js';
import { notSignedIn } from '../errors.js';

/**
 * Global. Reads the session cookie, loads the member behind it, and attaches
 * them to the request. Routes marked `@Public()` skip it.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[this.config.sessionCookieName];
    const auth = await this.sessions.resolve(token);
    if (!auth) throw notSignedIn();
    request.auth = auth;
    return true;
  }
}
