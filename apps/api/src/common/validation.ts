import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import type { ApiErrorBody } from '@chores/shared';
import { AppError } from './errors.js';

function flatten(errors: ValidationError[], parent = ''): NonNullable<ApiErrorBody['details']> {
  const details: NonNullable<ApiErrorBody['details']> = [];
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    for (const message of Object.values(error.constraints ?? {})) {
      details.push({ field, message });
    }
    if (error.children?.length) details.push(...flatten(error.children, field));
  }
  return details;
}

/**
 * Global. Rejects unknown fields, converts types, and reports every problem
 * with the field it belongs to.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    stopAtFirstError: false,
    exceptionFactory: (errors) => {
      const details = flatten(errors);
      return new AppError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        details[0]?.message ?? 'The request is not valid.',
        details,
      );
    },
  });
}
