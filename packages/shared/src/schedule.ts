import type { FrequencyClass, IntervalUnit, RepeatKind } from './enums.js';
import type { CalendarFilters, ChoreSchedule } from './types.js';

const UNIT_DAYS: Record<IntervalUnit, number> = {
  DAY: 1,
  WEEK: 7,
  MONTH: 30.4375,
  YEAR: 365.25,
};

/** An interval expressed in days. Months and years use their average length. */
export function intervalInDays(count: number, unit: IntervalUnit): number {
  return count * UNIT_DAYS[unit];
}

type RepeatFields = Pick<
  ChoreSchedule,
  'repeatKind' | 'intervalCount' | 'intervalUnit' | 'weekdays' | 'months'
>;

/**
 * Roughly how many days pass between two occurrences of a chore. Null for
 * chores that do not repeat on a schedule.
 */
export function approxDaysBetween(schedule: RepeatFields): number | null {
  const monthFactor = schedule.months.length > 0 ? 12 / schedule.months.length : 1;
  switch (schedule.repeatKind) {
    case 'INTERVAL':
      if (!schedule.intervalCount || !schedule.intervalUnit) return null;
      return intervalInDays(schedule.intervalCount, schedule.intervalUnit);
    case 'WEEKDAYS':
      return schedule.weekdays.length > 0 ? 7 / schedule.weekdays.length : null;
    case 'DAY_OF_MONTH':
    case 'NTH_WEEKDAY':
      return UNIT_DAYS.MONTH * monthFactor;
    case 'AS_NEEDED':
    case 'ONE_TIME':
      return null;
  }
}

/** The frequency bucket used by the calendar's frequency filter. */
export function frequencyClass(schedule: RepeatFields): FrequencyClass | null {
  if (schedule.repeatKind === 'ONE_TIME') return 'ONE_TIME';
  const days = approxDaysBetween(schedule);
  if (days === null) return null;
  if (days < 3.5) return 'DAILY';
  if (days < 21) return 'WEEKLY';
  if (days < 80) return 'MONTHLY';
  return 'RARELY';
}

/**
 * Whether a chore gets its own Google Calendar event by default: yes for
 * chores that repeat monthly or less often, and for one-time tasks.
 */
export function defaultOnCalendar(schedule: RepeatFields): boolean {
  if (schedule.repeatKind === 'ONE_TIME') return true;
  const days = approxDaysBetween(schedule);
  return days !== null && days >= 28;
}

/** Which schedule fields each repeat kind uses. */
export const REPEAT_KIND_FIELDS: Record<RepeatKind, readonly (keyof ChoreSchedule)[]> = {
  INTERVAL: ['intervalCount', 'intervalUnit', 'recurrenceBasis', 'months'],
  WEEKDAYS: ['weekdays', 'months'],
  DAY_OF_MONTH: ['dayOfMonth', 'months'],
  NTH_WEEKDAY: ['nthWeek', 'nthWeekday', 'months'],
  AS_NEEDED: [],
  ONE_TIME: [],
};

export const DEFAULT_CALENDAR_FILTERS: CalendarFilters = {
  source: 'all',
  whose: 'everyone',
  showCompleted: false,
  showProjected: false,
  hideFrequencies: [],
  timeframe: 'ALL',
  areaIds: [],
  tagIds: [],
  projectIds: [],
  minMinutes: null,
};

/** The interval presets every new household starts with. */
export const DEFAULT_CADENCE_PRESETS: readonly {
  name: string;
  intervalCount: number;
  intervalUnit: IntervalUnit;
}[] = [
  { name: 'Daily', intervalCount: 1, intervalUnit: 'DAY' },
  { name: 'Every other day', intervalCount: 2, intervalUnit: 'DAY' },
  { name: 'Weekly', intervalCount: 1, intervalUnit: 'WEEK' },
  { name: 'Every 2 weeks', intervalCount: 2, intervalUnit: 'WEEK' },
  { name: 'Monthly', intervalCount: 1, intervalUnit: 'MONTH' },
  { name: 'Every 2 months', intervalCount: 2, intervalUnit: 'MONTH' },
  { name: 'Quarterly', intervalCount: 3, intervalUnit: 'MONTH' },
  { name: 'Twice a year', intervalCount: 6, intervalUnit: 'MONTH' },
  { name: 'Yearly', intervalCount: 1, intervalUnit: 'YEAR' },
];

/** The areas every new household starts with. */
export const DEFAULT_AREAS: readonly string[] = [
  'Kitchen',
  'Bathroom',
  'Bedroom',
  'Living room',
  'Laundry',
  'Whole home',
];

/** The tags every new household starts with. */
export const DEFAULT_TAGS: readonly string[] = ['vacuum', 'dust', 'machine wash'];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
