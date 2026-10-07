import { Logger, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { notFound } from '../errors.js';
import { LoggingInterceptor } from './logging.interceptor.js';

function contextFor(request: object, statusCode = 200): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode }) }),
  } as unknown as ExecutionContext;
}

describe('LoggingInterceptor', () => {
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  afterEach(() => log.mockClear());

  it('logs the route as written, never the address, which can hold a secret token', async () => {
    const request = {
      method: 'GET',
      originalUrl: '/api/v1/invites/s3cr3t-join-token?x=1',
      route: { path: '/api/v1/invites/:token' },
      auth: undefined,
    };
    const next: CallHandler = { handle: () => of({ kind: 'HOUSEHOLD' }) };
    await lastValueFrom(new LoggingInterceptor().intercept(contextFor(request), next));

    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('GET /api/v1/invites/:token 200');
    expect(line).not.toContain('s3cr3t');
  });

  it('logs the status of a request that failed', async () => {
    const request = {
      method: 'POST',
      originalUrl: '/api/v1/auth/reset/an0ther-t0ken',
      route: { path: '/api/v1/auth/reset/:token' },
    };
    const next: CallHandler = { handle: () => throwError(() => notFound('Link')) };
    await expect(
      lastValueFrom(new LoggingInterceptor().intercept(contextFor(request), next)),
    ).rejects.toThrow();

    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toContain('POST /api/v1/auth/reset/:token 404');
    expect(line).not.toContain('an0ther');
  });
});
