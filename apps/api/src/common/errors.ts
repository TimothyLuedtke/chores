import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@chores/shared';

/**
 * An error the API reports to the client in the one shared error shape:
 * `{ statusCode, code, message, details? }`.
 */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: ApiErrorBody['details'],
  ) {
    super({ statusCode: status, code, message, ...(details ? { details } : {}) }, status);
  }
}

export function validationFailed(message: string, field?: string): AppError {
  return new AppError(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_FAILED',
    message,
    field ? [{ field, message }] : undefined,
  );
}

export function notSignedIn(message = 'Sign in to continue.'): AppError {
  return new AppError(HttpStatus.UNAUTHORIZED, 'NOT_SIGNED_IN', message);
}

export function forbidden(message = 'You do not have permission to do that.'): AppError {
  return new AppError(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);
}

/**
 * Also used for records that exist in another household, so the API never
 * reveals that they exist.
 */
export function notFound(what = 'Record'): AppError {
  return new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found.`);
}

export function conflict(message: string): AppError {
  return new AppError(HttpStatus.CONFLICT, 'CONFLICT', message);
}
