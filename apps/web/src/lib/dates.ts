import type { ISODate } from '@chores/shared';

/*
 * Schedule dates are calendar dates with no time of day. They are held as
 * `YYYY-MM-DD` strings and, for arithmetic, as Dates at midnight UTC, so a
 * daylight-saving change can never move a chore to the wrong day.
 */

const DAY_MS = 86_400_000;

/** The reader's language, which decides how dates are written. */
const LOCALE = typeof navigator === 'undefined' ? undefined : navigator.language;

export function parseISO(iso: ISODate): Date {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

export function toISO(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: ISODate, days: number): ISODate {
  return toISO(new Date(parseISO(iso).getTime() + days * DAY_MS));
}

export function addMonths(iso: ISODate, months: number): ISODate {
  const date = parseISO(iso);
  const day = date.getUTCDate();
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return toISO(target);
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((parseISO(to).getTime() - parseISO(from).getTime()) / DAY_MS);
}

/** 1 is Monday, 7 is Sunday. */
export function isoWeekday(iso: ISODate): number {
  return parseISO(iso).getUTCDay() || 7;
}

export function startOfMonth(iso: ISODate): ISODate {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: ISODate): ISODate {
  const date = parseISO(iso);
  return toISO(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
}

/** The first day of the week the date falls in. `weekStartsOn`: 1 Monday to 7 Sunday. */
export function startOfWeek(iso: ISODate, weekStartsOn: number): ISODate {
  const back = (isoWeekday(iso) - weekStartsOn + 7) % 7;
  return addDays(iso, -back);
}

/** Every date from `from` to `to`, inclusive. */
export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const days: ISODate[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The day the week starts on where the reader lives: 1 Monday to 7 Sunday. */
export function localeWeekStart(locale?: string): number {
  try {
    const resolved = new Intl.Locale(locale ?? LOCALE ?? 'en-US') as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = resolved.getWeekInfo?.() ?? resolved.weekInfo;
    if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay;
  } catch {
    // Fall through to the default.
  }
  return 7;
}

type Style =
  'weekday' | 'short' | 'long' | 'full' | 'month' | 'monthYear' | 'dayNumber' | 'weekdayShort';

const FORMATS: Record<Style, Intl.DateTimeFormatOptions> = {
  weekday: { weekday: 'long' },
  weekdayShort: { weekday: 'short' },
  short: { month: 'short', day: 'numeric' },
  long: { weekday: 'short', month: 'short', day: 'numeric' },
  full: { weekday: 'long', month: 'long', day: 'numeric' },
  month: { month: 'long' },
  monthYear: { month: 'long', year: 'numeric' },
  dayNumber: { day: 'numeric' },
};

const formatters = new Map<string, Intl.DateTimeFormat>();

export function formatDate(iso: ISODate, style: Style = 'short', withYear = false): string {
  const key = `${style}:${withYear}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, {
      ...FORMATS[style],
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
    formatters.set(key, formatter);
  }
  return formatter.format(parseISO(iso));
}

/** A date for a list: no year when it is this year. */
export function formatDay(iso: ISODate, today: ISODate): string {
  return formatDate(iso, 'short', iso.slice(0, 4) !== today.slice(0, 4));
}

/**
 * How a due date reads beside a chore: "Today", "Tomorrow", "2 days late",
 * a weekday within the coming week, otherwise the date.
 */
export function dueLabel(dueOn: ISODate, today: ISODate): string {
  const days = diffDays(today, dueOn);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return '1 day late';
  if (days < 0) return `${-days} days late`;
  if (days < 7) return formatDate(dueOn, 'weekday');
  return formatDay(dueOn, today);
}

/** How a past date reads: "Today", "Yesterday", "3 days ago", otherwise the date. */
export function agoLabel(date: ISODate, today: ISODate): string {
  const days = diffDays(date, today);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return `${days} days ago`;
  return formatDay(date, today);
}

/** A past date in running text: "today", "yesterday", "3 days ago", or "on Sep 20". */
export function agoPhrase(date: ISODate, today: ISODate): string {
  const days = diffDays(date, today);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days > 1 && days < 7) return `${days} days ago`;
  return `on ${formatDay(date, today)}`;
}

const timestampFormat = new Intl.DateTimeFormat(LOCALE, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** A moment in time, such as a last sync, in the reader's own time zone. */
export function formatTimestamp(iso: string): string {
  return timestampFormat.format(new Date(iso));
}

export const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat(LOCALE, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, i, 1)),
  ),
);
export const MONTH_SHORT = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, i, 1)),
  ),
);
/** Index 0 is Monday. January 1, 2024 was a Monday. */
export const WEEKDAY_NAMES = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1 + i)),
  ),
);
export const WEEKDAY_SHORT = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1 + i)),
  ),
);
