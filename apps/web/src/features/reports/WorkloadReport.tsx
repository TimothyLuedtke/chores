import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ISODate, MemberDto, WorkloadItem, WorkloadReportDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { dueLabel } from '@/lib/dates';
import { formatMinutes, plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { MemberName } from '@/components/Avatar';
import { Loaded, Section } from '@/components/Page';

function Items({ items, today }: { items: WorkloadItem[]; today: ISODate }) {
  if (items.length === 0) return <p className="py-3 text-ink-soft">Nothing coming up.</p>;
  return (
    <ul>
      {items.map((item) => (
        <li
          key={`${item.choreId}:${item.date}`}
          className="flex items-baseline gap-3 border-b border-line py-2.5"
        >
          <span
            className={
              item.overdue
                ? 'tabular w-28 shrink-0 text-sm font-semibold text-iron'
                : 'tabular w-28 shrink-0 text-sm text-ink-soft'
            }
          >
            {dueLabel(item.date, today)}
          </span>
          <Link
            to={`/chores/${item.choreId}`}
            className="min-w-0 flex-1 truncate font-medium hover:underline hover:underline-offset-4"
          >
            {item.choreName}
          </Link>
          {item.estimatedMinutes ? (
            <span className="tabular shrink-0 text-sm text-ink-faint">
              {formatMinutes(item.estimatedMinutes)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Tally({ count, minutes }: { count: number; minutes: number }) {
  return (
    <span className="tabular">
      {plural(count, 'chore')}
      {minutes > 0 ? <span className="ml-3">about {formatMinutes(minutes)}</span> : null}
    </span>
  );
}

/** What is coming up for each person, counting every repeat that falls in the window. */
export function WorkloadReport({ days, members }: { days: 7 | 30; members: MemberDto[] }) {
  const report = useQuery({
    queryKey: qk.reports.workload(days),
    queryFn: () => api.get<WorkloadReportDto>('/reports/workload', { days }),
    placeholderData: (previous) => previous,
  });

  return (
    <Loaded query={report}>
      {(data) => (
        <>
          {data.members.map((row) => {
            const member = members.find((m) => m.id === row.memberId);
            if (!member || (!member.isActive && row.count === 0)) return null;
            return (
              <section key={row.memberId} className="mt-8 first:mt-0">
                <div className="flex items-baseline justify-between gap-3 border-b-2 border-ink pb-1.5">
                  <h2 className="text-lg">
                    <MemberName member={member} members={members} />
                  </h2>
                  <p className="shrink-0 text-sm text-ink-soft">
                    <Tally count={row.count} minutes={row.totalMinutes} />
                  </p>
                </div>
                <Items items={row.items} today={data.from} />
              </section>
            );
          })}
          {data.anyone.count > 0 ? (
            <Section
              title="For anyone"
              aside={<Tally count={data.anyone.count} minutes={data.anyone.totalMinutes} />}
            >
              <Items items={data.anyone.items} today={data.from} />
            </Section>
          ) : null}
        </>
      )}
    </Loaded>
  );
}
