import type { ISODate } from '@chores/shared';

/**
 * Calendar-date arithmetic on `YYYY-MM-DD` strings. Nothing here knows about
 * time zones or the clock: a date is a count of whole days.
 */

const MS_PER_DAY = 86_400_000;

export interface DateParts {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
}

export function parts(date: ISODate): DateParts {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Builds a date, using the month's last day when `day` is past its end. */
export function makeDate(year: number, month: number, day: number): ISODate {
  // Normalise months outside 1 to 12 into the right year.
  const zeroBased = year * 12 + (month - 1);
  const y = Math.floor(zeroBased / 12);
  const m = (zeroBased % 12) + 1;
  const d = Math.min(day, daysInMonth(y, m));
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Days since 1970-01-01. */
export function dayNumber(date: ISODate): number {
  const { year, month, day } = parts(date);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function fromDayNumber(n: number): ISODate {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromDayNumber(dayNumber(date) + days);
}

/** `a` minus `b`, in days. */
export function diffDays(a: ISODate, b: ISODate): number {
  return dayNumber(a) - dayNumber(b);
}

/**
 * Adds whole months. The day of the month comes from `anchorDay` (by default
 * the date's own day), so a series built from one anchor never drifts:
 * January 31 gives February 28 and then March 31.
 */
export function addMonths(date: ISODate, months: number, anchorDay?: number): ISODate {
  const { year, month, day } = parts(date);
  return makeDate(year, month + months, anchorDay ?? day);
}

/** 1 is Monday, 7 is Sunday. */
export function weekday(date: ISODate): number {
  const jsDay = new Date(dayNumber(date) * MS_PER_DAY).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b;
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b;
}

/**
 * The Nth given weekday of a month. `nth` is 1 to 4, or -1 for the last one.
 */
export function nthWeekdayOfMonth(
  year: number,
  month: number,
  nth: number,
  targetWeekday: number,
): ISODate {
  if (nth === -1) {
    const last = makeDate(year, month, 31);
    const back = (weekday(last) - targetWeekday + 7) % 7;
    return addDays(last, -back);
  }
  const first = makeDate(year, month, 1);
  const forward = (targetWeekday - weekday(first) + 7) % 7;
  return addDays(first, forward + (nth - 1) * 7);
}
