import type { HistoryReportDto } from '@chores/shared';
import { overTimeUnit, readFilters, timeBuckets, writeFilters } from './filters';
import { pivotGroups, timeRows } from './HistoryReport';
import { isPeriodKey, periodRange } from './periods';
import { splitVerdict } from './SplitReport';

describe('report periods', () => {
  // October 7, 2026 is a Wednesday.
  const today = '2026-10-07';

  it('covers the named period', () => {
    expect(periodRange('this-week', today, 7)).toEqual({ from: '2026-10-04', to: '2026-10-10' });
    expect(periodRange('this-week', today, 1)).toEqual({ from: '2026-10-05', to: '2026-10-11' });
    expect(periodRange('last-week', today, 1)).toEqual({ from: '2026-09-28', to: '2026-10-04' });
    expect(periodRange('this-month', today, 7)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(periodRange('last-month', today, 7)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(periodRange('last-30', today, 7)).toEqual({ from: '2026-09-08', to: '2026-10-07' });
    expect(periodRange('last-90', today, 7)).toEqual({ from: '2026-07-10', to: '2026-10-07' });
    expect(periodRange('this-year', today, 7)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('handles last month across a year end', () => {
    expect(periodRange('last-month', '2027-01-15', 7)).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('uses chosen dates, puts them in order, and falls back when they are missing', () => {
    expect(periodRange('custom', today, 7, { from: '2026-08-01', to: '2026-08-31' })).toEqual({
      from: '2026-08-01',
      to: '2026-08-31',
    });
    expect(periodRange('custom', today, 7, { from: '2026-09-10', to: '2026-09-01' })).toEqual({
      from: '2026-09-01',
      to: '2026-09-10',
    });
    expect(periodRange('custom', today, 7, { from: null, to: 'nonsense' })).toEqual({
      from: '2026-09-08',
      to: today,
    });
  });

  it('recognises its own keys', () => {
    expect(isPeriodKey('last-30')).toBe(true);
    expect(isPeriodKey('last-31')).toBe(false);
    expect(isPeriodKey(null)).toBe(false);
  });
});

describe('pivotGroups', () => {
  const totals = (actualMinutes: number, projectMinutes = 0) => ({
    choresDone: 1,
    timeEntries: projectMinutes > 0 ? 1 : 0,
    estimatedMinutes: actualMinutes - projectMinutes,
    actualMinutes,
    choreMinutes: actualMinutes - projectMinutes,
    projectMinutes,
    usesEstimate: false,
  });
  const report: HistoryReportDto = {
    from: '2026-10-01',
    to: '2026-10-31',
    groupBy: 'area',
    filters: { source: 'all', memberIds: [], areaIds: [], tagIds: [], projectIds: [] },
    total: totals(115),
    overlapping: false,
    members: [
      {
        memberId: 'tim',
        ...totals(60),
        groups: [
          { key: 'kitchen', label: 'Kitchen', ...totals(20) },
          { key: 'bathroom', label: 'Bathroom', ...totals(40) },
        ],
      },
      {
        memberId: 'timberly',
        ...totals(55),
        groups: [
          { key: 'kitchen', label: 'Kitchen', ...totals(50, 30) },
          { key: null, label: 'No area', ...totals(5) },
        ],
      },
    ],
  };

  it('lists each group once with every member’s minutes, biggest first', () => {
    expect(pivotGroups(report)).toEqual([
      {
        key: 'kitchen',
        label: 'Kitchen',
        total: 70,
        minutes: { tim: 20, timberly: 50 },
        estimated: { tim: 20, timberly: 20 },
        chores: { tim: 20, timberly: 20 },
        projects: { tim: 0, timberly: 30 },
      },
      {
        key: 'bathroom',
        label: 'Bathroom',
        total: 40,
        minutes: { tim: 40 },
        estimated: { tim: 40 },
        chores: { tim: 40 },
        projects: { tim: 0 },
      },
      {
        key: 'none',
        label: 'No area',
        total: 5,
        minutes: { timberly: 5 },
        estimated: { timberly: 5 },
        chores: { timberly: 5 },
        projects: { timberly: 0 },
      },
    ]);
  });

  it('keeps the estimate beside the time spent when they differ', () => {
    const timed: HistoryReportDto = {
      ...report,
      members: [
        {
          memberId: 'tim',
          ...totals(35),
          estimatedMinutes: 20,
          groups: [{ key: 'kitchen', label: 'Kitchen', ...totals(35), estimatedMinutes: 20 }],
        },
      ],
    };
    expect(pivotGroups(timed)).toEqual([
      {
        key: 'kitchen',
        label: 'Kitchen',
        total: 35,
        minutes: { tim: 35 },
        estimated: { tim: 20 },
        chores: { tim: 35 },
        projects: { tim: 0 },
      },
    ]);
  });

  it('gives nothing for an empty report', () => {
    expect(pivotGroups({ ...report, members: [] })).toEqual([]);
  });

  it('lists every day, week, or month of the period over time, quiet ones too', () => {
    const byWeek: HistoryReportDto = {
      ...report,
      from: '2026-10-01',
      to: '2026-10-20',
      groupBy: 'week',
      members: [
        {
          memberId: 'tim',
          ...totals(30),
          groups: [{ key: '2026-10-12', label: '2026-10-12', ...totals(30) }],
        },
      ],
    };
    expect(timeRows(byWeek, 'week', 1).map((row) => [row.key, row.total])).toEqual([
      ['2026-09-28', 0],
      ['2026-10-05', 0],
      ['2026-10-12', 30],
      ['2026-10-19', 0],
    ]);
  });
});

describe('report filters', () => {
  it('reads and writes filters in the address, leaving defaults out', () => {
    const params = new URLSearchParams('period=last-30&source=chores&members=a,b&tags=t');
    const filters = readFilters(params, 'all');
    expect(filters).toEqual({
      source: 'chores',
      members: ['a', 'b'],
      areas: [],
      tags: ['t'],
      projects: [],
    });
    const written = writeFilters(params, { ...filters, source: 'all', tags: [] }, 'all');
    expect(written.toString()).toBe('period=last-30&members=a%2Cb');
    expect(readFilters(new URLSearchParams('source=nonsense'), 'projects').source).toBe('projects');
  });

  it('shows days for a month, weeks for a season, and months beyond', () => {
    expect(overTimeUnit('2026-10-01', '2026-10-31')).toBe('day');
    expect(overTimeUnit('2026-07-10', '2026-10-07')).toBe('week');
    expect(overTimeUnit('2026-01-01', '2026-12-31')).toBe('month');
  });

  it('counts out the months of a period across a year end', () => {
    expect(timeBuckets('2026-11-15', '2027-02-03', 'month', 1)).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
      '2027-02-01',
    ]);
  });
});

describe('splitVerdict', () => {
  it('calls a share within two points on target', () => {
    expect(splitVerdict(50, 50)).toEqual({ text: 'On target', off: false });
    expect(splitVerdict(51.6, 50)).toEqual({ text: 'On target', off: false });
    expect(splitVerdict(48.2, 50)).toEqual({ text: 'On target', off: false });
  });

  it('says how far over or under a share is', () => {
    expect(splitVerdict(64.3, 50)).toEqual({ text: '14 points over', off: true });
    expect(splitVerdict(35.7, 50)).toEqual({ text: '14 points under', off: true });
  });
});
