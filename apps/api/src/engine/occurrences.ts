import type { ISODate, IntervalUnit } from '@chores/shared';
import {
  addDays,
  addMonths,
  dayNumber,
  fromDayNumber,
  makeDate,
  maxDate,
  nthWeekdayOfMonth,
  parts,
  weekday,
} from './dates.js';
import type { EngineChore, SettledEvent } from './types.js';

/**
 * When a chore is due.
 *
 * An occurrence is one due date. It is "settled" when it has been completed
 * or skipped. Every rule here answers one question: given the occurrence that
 * was just settled, what is the next one?
 *
 * No rule piles up missed dates. Each looks for the next date after the day
 * an occurrence was settled, so a chore that sat overdue for three weeks
 * produces one next occurrence, not three.
 */

// A safety bound on loops that walk forward month by month or day by day.
const MAX_STEPS = 800;

function monthAllowed(chore: EngineChore, date: ISODate): boolean {
  return chore.months.length === 0 || chore.months.includes(parts(date).month);
}

/** The first day of the next listed month, on or after `date`'s month. */
function firstDayOfNextListedMonth(chore: EngineChore, date: ISODate): ISODate {
  const { year, month } = parts(date);
  for (let offset = 0; offset <= 12; offset++) {
    const candidate = makeDate(year, month + offset, 1);
    if (monthAllowed(chore, candidate) && candidate >= date) return candidate;
  }
  return date;
}

/**
 * Interval chores limited to specific months: a date that lands outside them
 * moves to the first day of the next listed month.
 */
function intoListedMonth(chore: EngineChore, date: ISODate): ISODate {
  return monthAllowed(chore, date) ? date : firstDayOfNextListedMonth(chore, date);
}

/** `anchor` plus `k` intervals. Month and year steps keep the anchor's day. */
function addIntervals(anchor: ISODate, k: number, count: number, unit: IntervalUnit): ISODate {
  switch (unit) {
    case 'DAY':
      return addDays(anchor, k * count);
    case 'WEEK':
      return addDays(anchor, k * count * 7);
    case 'MONTH':
      return addMonths(anchor, k * count);
    case 'YEAR':
      return addMonths(anchor, k * count * 12);
  }
}

/**
 * The first date in the series `anchor + 1, 2, 3... intervals` that falls
 * strictly after `threshold`.
 */
function firstInSeriesAfter(
  anchor: ISODate,
  threshold: ISODate,
  count: number,
  unit: IntervalUnit,
): ISODate {
  let k = 1;
  if (unit === 'DAY' || unit === 'WEEK') {
    const step = count * (unit === 'WEEK' ? 7 : 1);
    const gap = dayNumber(threshold) - dayNumber(anchor);
    k = Math.max(1, Math.floor(gap / step) + 1);
    return fromDayNumber(dayNumber(anchor) + k * step);
  }
  // Months vary in length, so start from a safe underestimate and walk up.
  const stepMonths = count * (unit === 'YEAR' ? 12 : 1);
  const a = parts(anchor);
  const t = parts(threshold);
  const monthsApart = (t.year - a.year) * 12 + (t.month - a.month);
  k = Math.max(1, Math.floor(monthsApart / stepMonths) - 1);
  for (let i = 0; i < MAX_STEPS; i++, k++) {
    const candidate = addIntervals(anchor, k, count, unit);
    if (candidate > threshold) return candidate;
  }
  return addIntervals(anchor, k, count, unit);
}

/** Whether `date` is one of a fixed-schedule chore's days, ignoring months. */
function matchesFixedPattern(chore: EngineChore, date: ISODate): boolean {
  const { year, month } = parts(date);
  switch (chore.repeatKind) {
    case 'WEEKDAYS':
      return chore.weekdays.includes(weekday(date));
    case 'DAY_OF_MONTH':
      return date === makeDate(year, month, chore.dayOfMonth ?? 1);
    case 'NTH_WEEKDAY':
      return date === nthWeekdayOfMonth(year, month, chore.nthWeek ?? 1, chore.nthWeekday ?? 1);
    default:
      return false;
  }
}

/** The fixed-schedule date in a given month, for the two monthly patterns. */
function monthlyCandidate(chore: EngineChore, year: number, month: number): ISODate {
  return chore.repeatKind === 'DAY_OF_MONTH'
    ? makeDate(year, month, chore.dayOfMonth ?? 1)
    : nthWeekdayOfMonth(year, month, chore.nthWeek ?? 1, chore.nthWeekday ?? 1);
}

/**
 * The first date strictly after `threshold` that a fixed-schedule chore falls
 * on, honouring its listed months.
 */
function firstFixedAfter(chore: EngineChore, threshold: ISODate): ISODate | null {
  if (chore.repeatKind === 'WEEKDAYS') {
    if (chore.weekdays.length === 0) return null;
    let date = addDays(threshold, 1);
    for (let i = 0; i < MAX_STEPS; i++) {
      if (!monthAllowed(chore, date)) {
        date = firstDayOfNextListedMonth(chore, date);
        continue;
      }
      if (chore.weekdays.includes(weekday(date))) return date;
      date = addDays(date, 1);
    }
    return null;
  }

  const start = parts(threshold);
  for (let offset = 0; offset < 60; offset++) {
    const probe = makeDate(start.year, start.month + offset, 1);
    const { year, month } = parts(probe);
    const candidate = monthlyCandidate(chore, year, month);
    if (candidate > threshold && monthAllowed(chore, candidate)) return candidate;
  }
  return null;
}

/** The last fixed-schedule date strictly before `date`, ignoring months. */
export function previousFixedBefore(chore: EngineChore, date: ISODate): ISODate | null {
  if (chore.repeatKind === 'WEEKDAYS') {
    for (let back = 1; back <= 7; back++) {
      const candidate = addDays(date, -back);
      if (matchesFixedPattern(chore, candidate)) return candidate;
    }
    return null;
  }
  const start = parts(date);
  for (let offset = 0; offset <= 2; offset++) {
    const probe = makeDate(start.year, start.month - offset, 1);
    const { year, month } = parts(probe);
    const candidate = monthlyCandidate(chore, year, month);
    if (candidate < date) return candidate;
  }
  return null;
}

function hasInterval(
  chore: EngineChore,
): chore is EngineChore & { intervalCount: number; intervalUnit: IntervalUnit } {
  return Boolean(chore.intervalCount && chore.intervalCount > 0 && chore.intervalUnit);
}

/** One interval before `date`: the start of a first occurrence's period. */
export function oneIntervalBefore(chore: EngineChore, date: ISODate): ISODate | null {
  if (!hasInterval(chore)) return null;
  return addIntervals(date, -1, chore.intervalCount, chore.intervalUnit);
}

/**
 * A chore's first due date: its start date, or for a fixed schedule the first
 * matching date on or after the start date.
 */
export function firstOccurrence(chore: EngineChore): ISODate | null {
  switch (chore.repeatKind) {
    case 'AS_NEEDED':
      return null;
    case 'ONE_TIME':
      return chore.startDate;
    case 'INTERVAL':
      return hasInterval(chore) ? intoListedMonth(chore, chore.startDate) : null;
    case 'WEEKDAYS':
    case 'DAY_OF_MONTH':
    case 'NTH_WEEKDAY':
      return firstFixedAfter(chore, addDays(chore.startDate, -1));
  }
}

/**
 * The occurrence that follows a settled one.
 *
 * - Interval, counted from completion: the day it was done plus the interval.
 *   A skip counts from the skipped due date instead.
 * - Interval, counted from the due date: the first date in the series built
 *   from the start date that falls after both the due date and the day it was
 *   settled. Doing it early does not pull the next one forward.
 * - Fixed schedule: the next matching date after both of those.
 * - One time and as needed: none.
 */
export function nextOccurrence(
  chore: EngineChore,
  settled: { kind: SettledEvent['kind']; dueOn: ISODate; settledOn: ISODate },
): ISODate | null {
  const threshold = maxDate(settled.dueOn, settled.settledOn);
  switch (chore.repeatKind) {
    case 'AS_NEEDED':
    case 'ONE_TIME':
      return null;
    case 'INTERVAL': {
      if (!hasInterval(chore)) return null;
      const { intervalCount: count, intervalUnit: unit } = chore;
      let next: ISODate;
      if (chore.recurrenceBasis === 'DUE_DATE') {
        next = firstInSeriesAfter(chore.startDate, threshold, count, unit);
      } else if (settled.kind === 'SKIP') {
        next = firstInSeriesAfter(settled.dueOn, settled.settledOn, count, unit);
      } else {
        next = addIntervals(settled.settledOn, 1, count, unit);
      }
      return intoListedMonth(chore, next);
    }
    case 'WEEKDAYS':
    case 'DAY_OF_MONTH':
    case 'NTH_WEEKDAY':
      return firstFixedAfter(chore, threshold);
  }
}

/**
 * The due date of the current occurrence: the first one not yet settled.
 * Returns `finished: true` for a one-time task that has been done.
 *
 * A start date later than everything in the history restarts the schedule
 * from that date, which is how editing the start date takes effect.
 */
export function currentOccurrence(
  chore: EngineChore,
  lastSettled: SettledEvent | null,
): { dueOn: ISODate | null; finished: boolean; periodStart: ISODate | null } {
  if (chore.repeatKind === 'AS_NEEDED') {
    return { dueOn: null, finished: false, periodStart: null };
  }

  if (lastSettled) {
    const dueOn = lastSettled.occurrenceDueOn ?? lastSettled.settledOn;
    const threshold = maxDate(dueOn, lastSettled.settledOn);
    const restarted = chore.startDate > threshold;
    if (!restarted) {
      if (chore.repeatKind === 'ONE_TIME') {
        return { dueOn: null, finished: true, periodStart: null };
      }
      const next = nextOccurrence(chore, {
        kind: lastSettled.kind,
        dueOn,
        settledOn: lastSettled.settledOn,
      });
      return { dueOn: next, finished: false, periodStart: lastSettled.settledOn };
    }
  }

  const first = firstOccurrence(chore);
  if (first === null) return { dueOn: null, finished: false, periodStart: null };

  let periodStart: ISODate | null;
  switch (chore.repeatKind) {
    case 'INTERVAL':
      periodStart = oneIntervalBefore(chore, first);
      break;
    case 'ONE_TIME':
      periodStart = chore.createdOn;
      break;
    default:
      periodStart = previousFixedBefore(chore, first);
  }
  return { dueOn: first, finished: false, periodStart };
}
