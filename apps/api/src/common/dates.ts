import type { ISODate } from '@chores/shared';

/**
 * Schedule dates are calendar dates with no time of day. In the database they
 * are `DATE` columns, which Prisma reads as a `Date` at UTC midnight. These
 * helpers convert between that and the `YYYY-MM-DD` strings used everywhere
 * else.
 */
export function dateToISO(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

export function dateToISOOrNull(date: Date | null | undefined): ISODate | null {
  return date ? dateToISO(date) : null;
}

export function isoToDate(iso: ISODate): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** Today's calendar date in an IANA time zone. */
export function todayInZone(timezone: string, now: Date): ISODate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

/** The hour of the day, 0 to 23, in an IANA time zone. */
export function hourInZone(timezone: string, now: Date): number {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return Number(hour);
}

export function isValidTimezone(timezone: string): boolean {
  try {
    // Constructing a formatter is how the runtime is asked whether it knows a zone.
    return (
      new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone.length > 0
    );
  } catch {
    return false;
  }
}
