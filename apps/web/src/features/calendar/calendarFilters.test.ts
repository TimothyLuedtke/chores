import { DEFAULT_CALENDAR_FILTERS, type CalendarFilters } from '@chores/shared';
import {
  CALENDAR_PRESETS,
  activeFilterCount,
  hasFilterParams,
  parseAnchor,
  parseFilters,
  parseView,
  rangeFor,
  sameFilters,
  stepAnchor,
  writeFilters,
} from './calendarFilters';

const params = (query = '') => new URLSearchParams(query);

describe('calendar filters in the address bar', () => {
  it('reads the defaults from an empty address', () => {
    expect(parseFilters(params())).toEqual(DEFAULT_CALENDAR_FILTERS);
    expect(hasFilterParams(params())).toBe(false);
    expect(hasFilterParams(params('view=week&date=2026-10-07'))).toBe(false);
  });

  it('writes only what differs from the defaults', () => {
    const filters: CalendarFilters = {
      ...DEFAULT_CALENDAR_FILTERS,
      whose: 'me',
      showProjected: true,
      hideFrequencies: ['DAILY', 'WEEKLY'],
      minMinutes: 30,
    };
    expect(writeFilters(params(), filters).toString()).toBe(
      'whose=me&proj=1&hide=DAILY%2CWEEKLY&min=30',
    );
  });

  it('round-trips every filter', () => {
    const filters: CalendarFilters = {
      source: 'projects',
      whose: 'member-123',
      showCompleted: true,
      showProjected: true,
      hideFrequencies: ['ONE_TIME'],
      timeframe: 'NEXT_30',
      areaIds: ['a1', 'a2'],
      tagIds: ['t1'],
      projectIds: ['p1'],
      minMinutes: 60,
    };
    const written = writeFilters(params(), filters);
    expect(hasFilterParams(written)).toBe(true);
    expect(parseFilters(written)).toEqual(filters);
  });

  it('keeps the view and date when the filters change, and drops filters that were cleared', () => {
    const start = params('view=week&date=2026-10-12&whose=me&areas=a1');
    const next = writeFilters(start, { ...DEFAULT_CALENDAR_FILTERS, showCompleted: true });
    expect(next.get('view')).toBe('week');
    expect(next.get('date')).toBe('2026-10-12');
    expect(next.has('whose')).toBe(false);
    expect(next.has('areas')).toBe(false);
    expect(next.get('done')).toBe('1');
  });

  it('marks "the defaults, on purpose" so saved filters do not take over', () => {
    const cleared = writeFilters(params('whose=me'), DEFAULT_CALENDAR_FILTERS);
    expect(cleared.toString()).toBe('f=default');
    expect(hasFilterParams(cleared)).toBe(true);
    expect(parseFilters(cleared)).toEqual(DEFAULT_CALENDAR_FILTERS);
    // The marker goes once a real filter is set.
    expect(writeFilters(cleared, { ...DEFAULT_CALENDAR_FILTERS, whose: 'me' }).toString()).toBe(
      'whose=me',
    );
  });

  it('ignores values it does not understand', () => {
    const filters = parseFilters(params('when=SOMEDAY&hide=DAILY,HOURLY&min=abc'));
    expect(filters.timeframe).toBe('ALL');
    expect(filters.hideFrequencies).toEqual(['DAILY']);
    expect(filters.minMinutes).toBeNull();
    expect(parseFilters(params('min=0')).minMinutes).toBeNull();
  });
});

describe('comparing and counting filters', () => {
  it('treats lists in a different order as the same', () => {
    const a = {
      ...DEFAULT_CALENDAR_FILTERS,
      areaIds: ['a', 'b'],
      hideFrequencies: ['DAILY', 'WEEKLY'] as const,
    };
    const b = {
      ...DEFAULT_CALENDAR_FILTERS,
      areaIds: ['b', 'a'],
      hideFrequencies: ['WEEKLY', 'DAILY'] as const,
    };
    expect(
      sameFilters(
        { ...a, hideFrequencies: [...a.hideFrequencies] },
        { ...b, hideFrequencies: [...b.hideFrequencies] },
      ),
    ).toBe(true);
    expect(
      sameFilters(DEFAULT_CALENDAR_FILTERS, { ...DEFAULT_CALENDAR_FILTERS, minMinutes: 15 }),
    ).toBe(false);
  });

  it('counts the filters that narrow the calendar, not the ones that add to it', () => {
    expect(activeFilterCount(DEFAULT_CALENDAR_FILTERS)).toBe(0);
    expect(
      activeFilterCount({ ...DEFAULT_CALENDAR_FILTERS, showCompleted: true, showProjected: true }),
    ).toBe(0);
    expect(
      activeFilterCount({
        ...DEFAULT_CALENDAR_FILTERS,
        whose: 'me',
        timeframe: 'OVERDUE',
        areaIds: ['a', 'b'],
        minMinutes: 30,
      }),
    ).toBe(4);
  });

  it('gives each preset its own distinct filters', () => {
    const [myWeek, bigJobs, everything] = CALENDAR_PRESETS;
    expect(myWeek?.filters.whose).toBe('me');
    expect(bigJobs?.filters.minMinutes).toBe(30);
    expect(everything?.filters).toMatchObject({ showCompleted: true, showProjected: true });
    for (const a of CALENDAR_PRESETS) {
      for (const b of CALENDAR_PRESETS) {
        expect(sameFilters(a.filters, b.filters)).toBe(a === b);
      }
      expect(sameFilters(a.filters, DEFAULT_CALENDAR_FILTERS)).toBe(false);
    }
  });
});

describe('what a view shows', () => {
  it('reads the view and date, falling back when they are missing or wrong', () => {
    expect(parseView(params('view=week'), 'month')).toBe('week');
    expect(parseView(params('view=year'), 'month')).toBe('month');
    expect(parseView(params(), 'agenda')).toBe('agenda');
    expect(parseAnchor(params('date=2026-11-03'), '2026-10-07')).toBe('2026-11-03');
    expect(parseAnchor(params('date=2026-02-30'), '2026-10-07')).toBe('2026-10-07');
    expect(parseAnchor(params(), '2026-10-07')).toBe('2026-10-07');
  });

  it('shows whole weeks around a month', () => {
    // October 2026 starts on a Thursday and ends on a Saturday.
    expect(rangeFor('month', '2026-10-07', 7)).toEqual({ from: '2026-09-27', to: '2026-10-31' });
    expect(rangeFor('month', '2026-10-07', 1)).toEqual({ from: '2026-09-28', to: '2026-11-01' });
    // February 2026 starts on a Sunday and fills exactly four weeks.
    expect(rangeFor('month', '2026-02-14', 7)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('shows the week around a date, and four weeks from a date in the list', () => {
    expect(rangeFor('week', '2026-10-07', 7)).toEqual({ from: '2026-10-04', to: '2026-10-10' });
    expect(rangeFor('week', '2026-10-07', 1)).toEqual({ from: '2026-10-05', to: '2026-10-11' });
    expect(rangeFor('agenda', '2026-10-07', 7)).toEqual({ from: '2026-10-07', to: '2026-11-03' });
  });

  it('steps one screen earlier or later', () => {
    expect(stepAnchor('month', '2026-10-31', 1)).toBe('2026-11-01');
    expect(stepAnchor('month', '2026-01-15', -1)).toBe('2025-12-01');
    expect(stepAnchor('week', '2026-10-07', 1)).toBe('2026-10-14');
    expect(stepAnchor('agenda', '2026-10-07', -1)).toBe('2026-09-09');
  });
});
