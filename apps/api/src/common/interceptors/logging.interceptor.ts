import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { type Observable, tap } from 'rxjs';

/** Logs method, path, status, duration, and member for every request. */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const started = Date.now();
    const log = (status: number) => {
      const entry = {
        method: request.method,
        path: request.originalUrl.split('?')[0],
        status,
        ms: Date.now() - started,
        memberId: request.auth?.memberId ?? null,
      };
      // Structured in production, where the host collects JSON. One line otherwise.
      this.logger.log(
        process.env.NODE_ENV === 'production'
          ? entry
          : `${entry.method} ${entry.path} ${entry.status} ${entry.ms}ms`,
      );
    };
    return next.handle().pipe(
      tap({
        next: () => log(http.getResponse<Response>().statusCode),
        error: (error: unknown) =>
          log(
            typeof (error as { getStatus?: unknown }).getStatus === 'function'
              ? (error as { getStatus: () => number }).getStatus()
              : 500,
          ),
      }),
    );
  }
}
