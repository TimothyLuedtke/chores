import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { validationFailed } from '../errors.js';

/** True when any string in the value, however deeply nested, holds a NUL character. */
function hasNul(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  return Object.values(value as Record<string, unknown>).some((item) => hasNul(item, depth + 1));
}

/**
 * Global. Refuses input containing a NUL character. PostgreSQL cannot store
 * one in text, so without this check such a request would fail deep in a
 * query and come back as a server error.
 */
@Injectable()
export class CleanInputGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (hasNul(request.body) || hasNul(request.query) || hasNul(request.params)) {
      throw validationFailed('That text contains a character that cannot be saved.');
    }
    return true;
  }
}
