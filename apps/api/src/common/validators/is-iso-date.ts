import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isISODate } from '@chores/shared';

/** A real calendar date written as `YYYY-MM-DD`. */
export function IsISODate(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isISODate',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be a date written as YYYY-MM-DD`, ...options },
      validator: { validate: (value: unknown) => isISODate(value) },
    });
  };
}
