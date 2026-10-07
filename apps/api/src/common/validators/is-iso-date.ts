import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isISODate } from '@chores/shared';

const EARLIEST = '1970-01-01';
const LATEST = '2199-12-31';

/** A real calendar date written as `YYYY-MM-DD`, in a range a household could mean. */
export function IsISODate(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isISODate',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be a date written as YYYY-MM-DD`, ...options },
      validator: {
        validate: (value: unknown) => isISODate(value) && value >= EARLIEST && value <= LATEST,
      },
    });
  };
}
