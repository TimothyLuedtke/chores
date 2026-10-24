import { registerDecorator, type ValidationOptions } from 'class-validator';

// A full date and time with its offset, such as 2026-10-24T18:30:00.000Z or
// 2026-10-24T13:30:00-05:00. Without the offset the moment would depend on
// whichever time zone read it.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const EARLIEST = Date.parse('2000-01-01T00:00:00Z');
const LATEST = Date.parse('2199-12-31T00:00:00Z');

/** A moment in time, written in ISO 8601 with a time zone offset. */
export function IsInstant(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isInstant',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be a date and time with its offset, such as 2026-10-24T18:30:00Z`,
        ...options,
      },
      validator: {
        validate: (value: unknown) => {
          if (typeof value !== 'string' || !INSTANT.test(value)) return false;
          const time = Date.parse(value);
          return Number.isFinite(time) && time >= EARLIEST && time <= LATEST;
        },
      },
    });
  };
}
