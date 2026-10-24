import { REPORT_SOURCES, type ISODate, type ReportSource } from '@chores/shared';
import { addDays, diffDays, startOfWeek } from '@/lib/dates';

/** What the Time report is narrowed to, as kept in the address. Empty lists mean everyone and everything. */
export interface ReportFilterState {
  source: ReportSource;
  members: string[];
  areas: string[];
  tags: string[];
  projects: string[];
}

export const LIST_FILTERS = ['members', 'areas', 'tags', 'projects'] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];

const listOf = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

export function readFilters(
  params: URLSearchParams,
  defaultSource: ReportSource,
): ReportFilterState {
  const raw = params.get('source');
  return {
    source: (REPORT_SOURCES as readonly string[]).includes(raw ?? '')
      ? (raw as ReportSource)
      : defaultSource,
    members: listOf(params.get('members')),
    areas: listOf(params.get('areas')),
    tags: listOf(params.get('tags')),
    projects: listOf(params.get('projects')),
  };
}

/** The address's parameters with the filters changed; defaults and empty lists are left out. */
export function writeFilters(
  params: URLSearchParams,
  filters: ReportFilterState,
  defaultSource: ReportSource,
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (filters.source === defaultSource) next.delete('source');
  else next.set('source', filters.source);
  for (const key of LIST_FILTERS) {
    if (filters[key].length === 0) next.delete(key);
    else next.set(key, filters[key].join(','));
  }
  return next;
}

export function countFilters(filters: ReportFilterState): number {
  return LIST_FILTERS.reduce((sum, key) => sum + filters[key].length, 0);
}

/** Days for a month or less, weeks up to about half a year, months beyond. */
export function overTimeUnit(from: ISODate, to: ISODate): 'day' | 'week' | 'month' {
  const days = diffDays(from, to) + 1;
  if (days <= 31) return 'day';
  if (days <= 190) return 'week';
  return 'month';
}

/** Every day, week, or month in the period, so a chart shows the quiet ones too. */
export function timeBuckets(
  from: ISODate,
  to: ISODate,
  unit: 'day' | 'week' | 'month',
  weekStartsOn: number,
): ISODate[] {
  const out: ISODate[] = [];
  let cursor =
    unit === 'day'
      ? from
      : unit === 'week'
        ? startOfWeek(from, weekStartsOn)
        : `${from.slice(0, 7)}-01`;
  while (cursor <= to) {
    out.push(cursor);
    if (unit === 'day') cursor = addDays(cursor, 1);
    else if (unit === 'week') cursor = addDays(cursor, 7);
    else {
      const [year, month] = cursor.split('-').map(Number) as [number, number];
      cursor =
        month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
    }
  }
  return out;
}
