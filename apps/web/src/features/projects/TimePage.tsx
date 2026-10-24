import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Clock, TriangleAlert } from 'lucide-react';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDate, localeWeekStart } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { SelectField } from '@/components/Field';
import { EmptyState, Loaded, Page, PageHeader } from '@/components/Page';
import { PERIODS, isPeriodKey, periodRange, type PeriodKey } from '@/features/reports/periods';
import { useTimeEntries } from './api';
import { TimeEntryList } from './TimeEntryList';
import { TimeEntrySheet } from './TimeEntrySheet';

const TIME_PERIODS = PERIODS.filter((p) => p.key !== 'custom');

/**
 * The household's timesheet: every entry over a period, by day, with each
 * person's total. Entries the server stopped after a forgotten timer are
 * flagged here to correct.
 */
export function TimePage() {
  const { today } = useSession();
  const lists = useHouseholdLists();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const weekStartsOn = useMemo(() => localeWeekStart(), []);
  const rawPeriod = params.get('period');
  const period: PeriodKey =
    isPeriodKey(rawPeriod) && rawPeriod !== 'custom' ? rawPeriod : 'this-week';
  const { from, to } = periodRange(period, today, weekStartsOn);
  const memberId = params.get('member') ?? undefined;
  const entries = useTimeEntries({ from, to: to > today ? today : to, memberId });

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <Page>
      <PageHeader
        title="Time"
        actions={
          online ? (
            <Button
              variant="primary"
              icon={<Clock aria-hidden size={18} />}
              onClick={() => setAdding(true)}
            >
              Add time
            </Button>
          ) : null
        }
      />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <SelectField
          label="Period"
          className="w-48"
          value={period}
          onChange={(event) =>
            set('period', event.target.value === 'this-week' ? null : event.target.value)
          }
        >
          {TIME_PERIODS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </SelectField>
        <p className="tabular pb-2.5 text-ink-soft">
          {formatDate(from, 'short')} to {formatDate(to, 'short', true)}
        </p>
      </div>
      {lists.activeMembers.length > 1 ? (
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Whose time">
          <Chip selected={!memberId} onToggle={() => set('member', null)}>
            Everyone
          </Chip>
          {lists.activeMembers.map((m) => (
            <Chip key={m.id} selected={memberId === m.id} onToggle={() => set('member', m.id)}>
              {m.displayName}
            </Chip>
          ))}
        </div>
      ) : null}
      <Loaded query={entries}>
        {(data) => {
          if (data.length === 0) {
            return (
              <EmptyState title="No time in this period">
                Start a timer from a project or one of its steps, or add time you already spent.
              </EmptyState>
            );
          }
          const toCheck = data.filter((e) => e.needsReview).length;
          const perMember = lists.members
            .map((m) => ({
              member: m,
              minutes: data.filter((e) => e.memberId === m.id).reduce((s, e) => s + e.minutes, 0),
            }))
            .filter((row) => row.minutes > 0);
          const total = data.reduce((s, e) => s + e.minutes, 0);
          return (
            <>
              {toCheck > 0 ? (
                <p className="mb-4 flex items-start gap-2 rounded-md bg-ochre-wash p-3 text-sm text-ochre">
                  <TriangleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
                  {toCheck === 1
                    ? 'One timer was left running and stopped at 12 hours. Press it to set the real end.'
                    : `${toCheck} timers were left running and stopped at 12 hours. Press each to set the real end.`}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b-2 border-ink pb-2">
                <span className="text-lg font-semibold">
                  <span className="tabular">{formatMinutes(total)}</span>
                </span>
                {perMember.length > 1
                  ? perMember.map(({ member, minutes }) => (
                      <span key={member.id} className="inline-flex items-center gap-1.5 text-sm">
                        <Avatar member={member} members={lists.members} size="sm" />
                        <span className="tabular">{formatMinutes(minutes)}</span>
                      </span>
                    ))
                  : null}
              </div>
              <TimeEntryList entries={data} showProject />
            </>
          );
        }}
      </Loaded>
      {adding ? <TimeEntrySheet onClose={() => setAdding(false)} /> : null}
    </Page>
  );
}
