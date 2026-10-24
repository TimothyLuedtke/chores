import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ISODate, MemberDto, ReportSource, SplitReportDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useIsAdmin } from '@/lib/data';
import { formatMinutes } from '@/lib/describe';
import { TONE_CLASSES, toneFor } from '@/lib/members';
import { qk } from '@/lib/queryKeys';
import { MemberName } from '@/components/Avatar';
import { EmptyState, Loaded, Section } from '@/components/Page';

/** How a share compares with its target, in words. Within two points counts as on target. */
export function splitVerdict(sharePct: number, targetPct: number): { text: string; off: boolean } {
  const gap = Math.round(sharePct - targetPct);
  if (Math.abs(gap) <= 2) return { text: 'On target', off: false };
  return { text: `${Math.abs(gap)} points ${gap > 0 ? 'over' : 'under'}`, off: true };
}

/** Each person's share of the household's time, beside the share they aim for. */
export function SplitReport({
  from,
  to,
  source,
  members,
}: {
  from: ISODate;
  to: ISODate;
  /** Chores alone, or with project time too. */
  source: ReportSource;
  members: MemberDto[];
}) {
  const isAdmin = useIsAdmin();
  const query = { from, to, source };
  const report = useQuery({
    queryKey: qk.reports.split(query),
    queryFn: () => api.get<SplitReportDto>('/reports/split', query),
    placeholderData: (previous) => previous,
  });

  return (
    <Loaded query={report}>
      {(data) => {
        const rows = data.members
          .map((row) => ({ row, member: members.find((m) => m.id === row.memberId) }))
          .filter((entry): entry is { row: (typeof data.members)[number]; member: MemberDto } =>
            Boolean(entry.member),
          )
          .filter(({ row, member }) => member.isActive || row.minutes > 0);
        const hasTargets = rows.some(({ row }) => row.targetSharePct !== null);

        if (data.totalMinutes === 0) {
          return (
            <EmptyState title="No time was logged in this period.">
              Pick a longer period, or check back after a few chores.
            </EmptyState>
          );
        }

        return (
          <Section
            title="Share of the time"
            aside={<span className="tabular">{formatMinutes(data.totalMinutes)} in all</span>}
          >
            <ul>
              {rows.map(({ row, member }) => {
                const tone = TONE_CLASSES[toneFor(member.id, members)];
                const verdict =
                  row.targetSharePct !== null
                    ? splitVerdict(row.sharePct, row.targetSharePct)
                    : null;
                return (
                  <li key={member.id} className="border-b border-line py-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <MemberName member={member} members={members} className="font-medium" />
                      <p className="tabular text-right">
                        <span className="text-xl [font-stretch:88%] font-[650]">
                          {Math.round(row.sharePct)}%
                        </span>
                        <span className="ml-3 text-sm text-ink-soft">
                          {formatMinutes(row.minutes)}
                        </span>
                      </p>
                    </div>
                    <div
                      role="img"
                      aria-label={`${member.displayName}: ${Math.round(row.sharePct)} percent of the time${
                        row.targetSharePct !== null ? `, target ${row.targetSharePct} percent` : ''
                      }`}
                      className="relative mt-2 h-4 rounded-full bg-sunken"
                    >
                      <div
                        className={cn('h-full rounded-full', tone.solid)}
                        style={{ width: `${Math.min(row.sharePct, 100)}%` }}
                      />
                      {row.targetSharePct !== null ? (
                        <div
                          className="absolute -top-1 -bottom-1 w-0.5 rounded bg-ink"
                          style={{ left: `calc(${Math.min(row.targetSharePct, 100)}% - 1px)` }}
                        />
                      ) : null}
                    </div>
                    {verdict ? (
                      <p className="tabular mt-1.5 flex justify-between text-sm">
                        <span className="text-ink-soft">Target {row.targetSharePct}%</span>
                        <span
                          className={
                            verdict.off ? 'font-medium text-ochre' : 'font-medium text-celadon'
                          }
                        >
                          {verdict.text}
                        </span>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 max-w-prose text-sm text-ink-soft">
              {hasTargets ? 'The dark line on each bar marks that person’s target. ' : null}
              Counts the minutes entered for each chore, and the estimate where none were
              {source === 'all' ? ', plus time tracked on projects' : ''}. A chore done together is
              split evenly.
              {!hasTargets ? (
                <>
                  {' '}
                  {isAdmin ? (
                    <Link
                      to="/household#split"
                      className="font-semibold text-cobalt underline underline-offset-4"
                    >
                      Set a target split
                    </Link>
                  ) : (
                    'An admin can set a target split under Household'
                  )}{' '}
                  to see how the real split compares.
                </>
              ) : null}
            </p>
          </Section>
        );
      }}
    </Loaded>
  );
}
