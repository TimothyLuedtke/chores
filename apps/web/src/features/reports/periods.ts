import { isISODate, type ISODate } from '@chores/shared';
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek } from '@/lib/dates';

export const PERIODS = [
  { key: 'this-week', label: 'This week' },
  { key: 'last-week', label: 'Last week' },
  { key: 'this-month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
  { key: 'last-30', label: 'Last 30 days' },
  { key: 'last-90', label: 'Last 90 days' },
  { key: 'this-year', label: 'This year' },
  { key: 'custom', label: 'Choose dates' },
] as const;

export type PeriodKey = (typeof PERIODS)[number]['key'];

export function isPeriodKey(value: string | null): value is PeriodKey {
  return PERIODS.some((period) => period.key === value);
}

/** The dates a named period covers, counted from today in the household's time zone. */
export function periodRange(
  key: PeriodKey,
  today: ISODate,
  weekStartsOn: number,
  custom?: { from: string | null; to: string | null },
): { from: ISODate; to: ISODate } {
  switch (key) {
    case 'this-week': {
      const from = startOfWeek(today, weekStartsOn);
      return { from, to: addDays(from, 6) };
    }
    case 'last-week': {
      const from = addDays(startOfWeek(today, weekStartsOn), -7);
      return { from, to: addDays(from, 6) };
    }
    case 'this-month':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'last-month': {
      const from = addMonths(startOfMonth(today), -1);
      return { from, to: endOfMonth(from) };
    }
    case 'last-30':
      return { from: addDays(today, -29), to: today };
    case 'last-90':
      return { from: addDays(today, -89), to: today };
    case 'this-year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case 'custom': {
      const from = isISODate(custom?.from) ? custom.from : addDays(today, -29);
      const to = isISODate(custom?.to) ? custom.to : today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}
