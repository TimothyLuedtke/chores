import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { ReportSource } from '@chores/shared';
import { useApp } from '@/app/appHead';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDate, localeWeekStart } from '@/lib/dates';
import { Segmented } from '@/components/Choice';
import { SelectField, TextField } from '@/components/Field';
import { Page, PageHeader } from '@/components/Page';
import { readFilters, writeFilters } from './filters';
import { HistoryReport, isBreakdown, type Breakdown } from './HistoryReport';
import { PERIODS, isPeriodKey, periodRange, type PeriodKey } from './periods';
import { ReportFilterBar } from './ReportFilterBar';
import { SplitReport } from './SplitReport';
import { WorkloadReport } from './WorkloadReport';

const TABS = [
  { value: 'done', label: 'Time' },
  { value: 'split', label: 'Fair share' },
  { value: 'ahead', label: 'Coming up' },
] as const;

const SHARE_OPTIONS = [
  { value: 'chores', label: 'Chores' },
  { value: 'all', label: 'Chores and projects' },
] as const;

type Tab = (typeof TABS)[number]['value'];

const WINDOW_OPTIONS = [
  { value: '7', label: 'Next 7 days' },
  { value: '30', label: 'Next 30 days' },
] as const;

/**
 * Reports for both apps. In Chores it has three tabs and counts everything
 * by default; in Projects it is the Time report, counting projects.
 */
export function ReportsPage() {
  const app = useApp();
  const defaultSource: ReportSource = app === 'Projects' ? 'projects' : 'all';
  const { today } = useSession();
  const { members } = useHouseholdLists();
  const [searchParams, setSearchParams] = useSearchParams();
  const weekStartsOn = useMemo(() => localeWeekStart(), []);

  const rawTab = searchParams.get('tab');
  const tab: Tab =
    app === 'Chores' && TABS.some((t) => t.value === rawTab) ? (rawTab as Tab) : 'done';
  const rawPeriod = searchParams.get('period');
  const period: PeriodKey = isPeriodKey(rawPeriod) ? rawPeriod : 'this-month';
  const { from, to } = periodRange(period, today, weekStartsOn, {
    from: searchParams.get('from'),
    to: searchParams.get('to'),
  });
  const rawBreakdown = searchParams.get('by');
  const defaultBreakdown: Breakdown = app === 'Projects' ? 'project' : 'area';
  const breakdown: Breakdown = isBreakdown(rawBreakdown) ? rawBreakdown : defaultBreakdown;
  const filters = readFilters(searchParams, defaultSource);
  const shareSource: ReportSource = searchParams.get('share') === 'all' ? 'all' : 'chores';
  const days = searchParams.get('days') === '30' ? 30 : 7;

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <Page wide={tab === 'done'}>
      <PageHeader title="Reports" />
      {app === 'Chores' ? (
        <Segmented
          label="Report"
          options={TABS}
          value={tab}
          onChange={(value) => set({ tab: value === 'done' ? null : value })}
          className="w-full sm:w-auto sm:min-w-96"
        />
      ) : null}

      {tab === 'ahead' ? (
        <div className="mt-5 mb-7">
          <Segmented
            label="How far ahead"
            size="sm"
            options={WINDOW_OPTIONS}
            value={String(days) as '7' | '30'}
            onChange={(value) => set({ days: value === '7' ? null : value })}
          />
        </div>
      ) : (
        <div className="mt-5 mb-7 flex flex-wrap items-end gap-3">
          <SelectField
            label="Period"
            className="w-48"
            value={period}
            onChange={(event) =>
              set(
                event.target.value === 'custom'
                  ? { period: 'custom', from, to }
                  : {
                      period: event.target.value === 'this-month' ? null : event.target.value,
                      from: null,
                      to: null,
                    },
              )
            }
          >
            {PERIODS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </SelectField>
          {period === 'custom' ? (
            <>
              <TextField
                label="From"
                type="date"
                max={to}
                value={from}
                onChange={(event) => set({ from: event.target.value })}
              />
              <TextField
                label="To"
                type="date"
                min={from}
                value={to}
                onChange={(event) => set({ to: event.target.value })}
              />
            </>
          ) : (
            <p className="tabular pb-2.5 text-ink-soft">
              {formatDate(from, 'short')} to {formatDate(to, 'short', true)}
            </p>
          )}
        </div>
      )}

      {tab === 'done' ? (
        <>
          <ReportFilterBar
            filters={filters}
            onChange={(next) =>
              setSearchParams(writeFilters(searchParams, next, defaultSource), {
                replace: true,
                preventScrollReset: true,
              })
            }
          />
          <HistoryReport
            from={from}
            to={to}
            breakdown={breakdown}
            onBreakdown={(value) => set({ by: value === defaultBreakdown ? null : value })}
            filters={filters}
            members={members}
            weekStartsOn={weekStartsOn}
          />
        </>
      ) : null}
      {tab === 'split' ? (
        <>
          <Segmented
            label="Count"
            size="sm"
            options={SHARE_OPTIONS}
            value={shareSource}
            onChange={(value) => set({ share: value === 'chores' ? null : value })}
            className="mb-6 w-full sm:w-auto sm:min-w-80"
          />
          <SplitReport from={from} to={to} source={shareSource} members={members} />
        </>
      ) : null}
      {tab === 'ahead' ? <WorkloadReport days={days} members={members} /> : null}
    </Page>
  );
}
