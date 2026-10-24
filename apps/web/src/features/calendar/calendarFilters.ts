import {
  CALENDAR_TIMEFRAMES,
  DEFAULT_CALENDAR_FILTERS,
  FREQUENCY_CLASSES,
  REPORT_SOURCES,
  isISODate,
  type CalendarFilters,
  type CalendarTimeframe,
  type FrequencyClass,
  type ISODate,
  type ReportSource,
} from '@chores/shared';
import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek } from '@/lib/dates';

/*
 * The calendar's filters live in the address bar, so a view can be
 * bookmarked, and are also saved per person so the calendar opens the way
 * they left it. Only values that differ from the defaults are written.
 */

export const CALENDAR_VIEWS = ['month', 'week', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

const FILTER_PARAMS = [
  'src',
  'whose',
  'done',
  'proj',
  'hide',
  'when',
  'areas',
  'tags',
  'projects',
  'min',
] as const;

const list = (value: string | null): string[] => (value ? value.split(',').filter(Boolean) : []);

export function hasFilterParams(params: URLSearchParams): boolean {
  return FILTER_PARAMS.some((name) => params.has(name)) || params.get('f') === 'default';
}

export function parseFilters(params: URLSearchParams): CalendarFilters {
  const when = params.get('when');
  const min = Number(params.get('min'));
  const src = params.get('src');
  return {
    source: (REPORT_SOURCES as readonly string[]).includes(src ?? '')
      ? (src as ReportSource)
      : DEFAULT_CALENDAR_FILTERS.source,
    whose: params.get('whose') || DEFAULT_CALENDAR_FILTERS.whose,
    showCompleted: params.get('done') === '1',
    showProjected: params.get('proj') === '1',
    hideFrequencies: list(params.get('hide')).filter((f): f is FrequencyClass =>
      (FREQUENCY_CLASSES as readonly string[]).includes(f),
    ),
    timeframe: (CALENDAR_TIMEFRAMES as readonly string[]).includes(when ?? '')
      ? (when as CalendarTimeframe)
      : 'ALL',
    areaIds: list(params.get('areas')),
    tagIds: list(params.get('tags')),
    projectIds: list(params.get('projects')),
    minMinutes: params.has('min') && Number.isInteger(min) && min > 0 ? min : null,
  };
}

/** Writes the filters into the params, replacing any that were there. */
export function writeFilters(params: URLSearchParams, filters: CalendarFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const name of FILTER_PARAMS) next.delete(name);
  next.delete('f');
  if (filters.source !== DEFAULT_CALENDAR_FILTERS.source) next.set('src', filters.source);
  if (filters.whose !== DEFAULT_CALENDAR_FILTERS.whose) next.set('whose', filters.whose);
  if (filters.showCompleted) next.set('done', '1');
  if (filters.showProjected) next.set('proj', '1');
  if (filters.hideFrequencies.length) next.set('hide', filters.hideFrequencies.join(','));
  if (filters.timeframe !== 'ALL') next.set('when', filters.timeframe);
  if (filters.areaIds.length) next.set('areas', filters.areaIds.join(','));
  if (filters.tagIds.length) next.set('tags', filters.tagIds.join(','));
  if (filters.projectIds.length) next.set('projects', filters.projectIds.join(','));
  if (filters.minMinutes !== null) next.set('min', String(filters.minMinutes));
  // With every filter at its default there is nothing to write, so a marker
  // says "the defaults, on purpose" and the saved filters do not take over.
  if (!FILTER_PARAMS.some((name) => next.has(name))) next.set('f', 'default');
  return next;
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function sameFilters(a: CalendarFilters, b: CalendarFilters): boolean {
  return (
    a.source === b.source &&
    a.whose === b.whose &&
    a.showCompleted === b.showCompleted &&
    a.showProjected === b.showProjected &&
    a.timeframe === b.timeframe &&
    a.minMinutes === b.minMinutes &&
    sameSet(a.hideFrequencies, b.hideFrequencies) &&
    sameSet(a.areaIds, b.areaIds) &&
    sameSet(a.tagIds, b.tagIds) &&
    sameSet(a.projectIds, b.projectIds)
  );
}

/** How many filters are narrowing the calendar. The two "show" switches add things, so they do not count. */
export function activeFilterCount(filters: CalendarFilters): number {
  return (
    (filters.whose !== 'everyone' ? 1 : 0) +
    (filters.timeframe !== 'ALL' ? 1 : 0) +
    (filters.hideFrequencies.length > 0 ? 1 : 0) +
    (filters.areaIds.length > 0 ? 1 : 0) +
    (filters.tagIds.length > 0 ? 1 : 0) +
    (filters.projectIds.length > 0 ? 1 : 0) +
    (filters.minMinutes !== null ? 1 : 0)
  );
}

export interface CalendarPreset {
  key: string;
  label: string;
  filters: CalendarFilters;
  view: CalendarView;
}

export const CALENDAR_PRESETS: CalendarPreset[] = [
  {
    key: 'my-week',
    label: 'My week',
    view: 'week',
    filters: { ...DEFAULT_CALENDAR_FILTERS, whose: 'me' },
  },
  {
    key: 'big-jobs',
    label: 'Big jobs',
    view: 'month',
    filters: {
      ...DEFAULT_CALENDAR_FILTERS,
      minMinutes: 30,
      showProjected: true,
      hideFrequencies: ['DAILY'],
    },
  },
  {
    key: 'everything',
    label: 'Everything',
    view: 'month',
    filters: { ...DEFAULT_CALENDAR_FILTERS, showCompleted: true, showProjected: true },
  },
];

export function parseView(params: URLSearchParams, fallback: CalendarView): CalendarView {
  const view = params.get('view');
  return (CALENDAR_VIEWS as readonly string[]).includes(view ?? '')
    ? (view as CalendarView)
    : fallback;
}

export function parseAnchor(params: URLSearchParams, today: ISODate): ISODate {
  const date = params.get('date');
  return isISODate(date) ? date : today;
}

export const AGENDA_DAYS = 28;

/** The dates a view shows around its anchor date. A month view shows whole weeks. */
export function rangeFor(
  view: CalendarView,
  anchor: ISODate,
  weekStartsOn: number,
): { from: ISODate; to: ISODate } {
  if (view === 'week') {
    const from = startOfWeek(anchor, weekStartsOn);
    return { from, to: addDays(from, 6) };
  }
  if (view === 'agenda') return { from: anchor, to: addDays(anchor, AGENDA_DAYS - 1) };
  const from = startOfWeek(startOfMonth(anchor), weekStartsOn);
  const to = addDays(startOfWeek(endOfMonth(anchor), weekStartsOn), 6);
  return { from, to };
}

/** The anchor date one step earlier or later in a view. */
export function stepAnchor(view: CalendarView, anchor: ISODate, direction: 1 | -1): ISODate {
  if (view === 'week') return addDays(anchor, 7 * direction);
  if (view === 'agenda') return addDays(anchor, AGENDA_DAYS * direction);
  return addMonths(startOfMonth(anchor), direction);
}
