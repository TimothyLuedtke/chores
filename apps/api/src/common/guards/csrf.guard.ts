import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { forbidden } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global. Every request that changes data must carry the `X-Requested-With`
 * header. A cross-site form post cannot set it, and with CORS off a
 * cross-site script cannot either.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;
    if (!request.get('x-requested-with')) {
      throw forbidden('Missing the X-Requested-With header.');
    }
    return true;
  }
}
