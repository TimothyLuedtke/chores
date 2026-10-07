import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HistoryReportDto, ISODate, MemberDto, ReportGroup } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { formatMinutes } from '@/lib/describe';
import { TONE_CLASSES, toneFor } from '@/lib/members';
import { qk } from '@/lib/queryKeys';
import { MemberName } from '@/components/Avatar';
import { Segmented } from '@/components/Choice';
import { EmptyState, Loaded, Section } from '@/components/Page';

const GROUP_OPTIONS = [
  { value: 'area', label: 'Area' },
  { value: 'tag', label: 'Tag' },
  { value: 'chore', label: 'Chore' },
] as const;

const GROUP_NOUN: Record<ReportGroup, string> = { area: 'area', tag: 'tag', chore: 'chore' };

interface GroupRow {
  key: string;
  label: string;
  /** Minutes spent by everyone, which orders the rows. */
  total: number;
  /** Minutes spent, by member ID. */
  minutes: Record<string, number>;
  /** Minutes estimated, by member ID. */
  estimated: Record<string, number>;
}

/** Turns "each member's groups" into "each group's members", biggest first. */
export function pivotGroups(report: HistoryReportDto): GroupRow[] {
  const rows = new Map<string, GroupRow>();
  for (const member of report.members) {
    for (const group of member.groups) {
      const key = group.key ?? 'none';
      const row = rows.get(key) ?? {
        key,
        label: group.label,
        total: 0,
        minutes: {},
        estimated: {},
      };
      row.minutes[member.memberId] = (row.minutes[member.memberId] ?? 0) + group.actualMinutes;
      row.estimated[member.memberId] =
        (row.estimated[member.memberId] ?? 0) + group.estimatedMinutes;
      row.total += group.actualMinutes;
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

const CHART_ROWS = 8;

function GroupChart({
  rows,
  members,
  allMembers,
}: {
  rows: GroupRow[];
  members: MemberDto[];
  allMembers: MemberDto[];
}) {
  const data = rows.slice(0, CHART_ROWS).map((row) => ({
    label: row.label,
    ...Object.fromEntries(members.map((m) => [m.id, Math.round(row.minutes[m.id] ?? 0)])),
  }));
  const height = Math.max(160, data.length * (14 * members.length + 22) + 40);
  return (
    // The table under the chart carries the same figures for anyone who cannot see it.
    <div aria-hidden className="mt-4" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          accessibilityLayer={false}
          data={data}
          layout="vertical"
          margin={{ top: 0, right: 16, bottom: 0, left: 0 }}
          barCategoryGap="22%"
          barGap={2}
        >
          <CartesianGrid horizontal={false} stroke="var(--line)" />
          <XAxis
            type="number"
            tick={{ fill: 'var(--ink-soft)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--line-strong)' }}
            tickFormatter={(value: number) => formatMinutes(value)}
            allowDecimals={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={112}
            tick={{ fill: 'var(--ink)', fontSize: 13 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--sunken)' }}
            contentStyle={{
              background: 'var(--surface)',
              border: '1px solid var(--line-strong)',
              borderRadius: 10,
              color: 'var(--ink)',
              fontSize: 13,
            }}
            formatter={(value, name) => [
              formatMinutes(Number(value)),
              members.find((m) => m.id === name)?.displayName ?? String(name),
            ]}
          />
          {members.map((member) => (
            <Bar
              key={member.id}
              dataKey={member.id}
              name={member.id}
              fill={TONE_CLASSES[toneFor(member.id, allMembers)].var}
              radius={[0, 3, 3, 0]}
              maxBarSize={18}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** What each person did in a period: how many chores, and how long they took. */
export function HistoryReport({
  from,
  to,
  groupBy,
  onGroupBy,
  members,
}: {
  from: ISODate;
  to: ISODate;
  groupBy: ReportGroup;
  onGroupBy: (groupBy: ReportGroup) => void;
  members: MemberDto[];
}) {
  const report = useQuery({
    queryKey: qk.reports.history(from, to, groupBy),
    queryFn: () => api.get<HistoryReportDto>('/reports/history', { from, to, groupBy }),
    placeholderData: (previous) => previous,
  });

  return (
    <Loaded query={report}>
      {(data) => {
        const people = data.members
          .map((row) => ({ row, member: members.find((m) => m.id === row.memberId) }))
          .filter((entry): entry is { row: (typeof data.members)[number]; member: MemberDto } =>
            Boolean(entry.member),
          )
          // Someone who has left still shows if they did something in the period.
          .filter(({ row, member }) => member.isActive || row.choresDone > 0);
        const totalDone = people.reduce((sum, { row }) => sum + row.choresDone, 0);
        if (totalDone === 0) {
          return (
            <EmptyState title="Nothing was checked off in this period.">
              Pick a longer period, or check back after a few chores.
            </EmptyState>
          );
        }
        const anyEstimate = people.some(({ row }) => row.usesEstimate);
        const rows = pivotGroups(data);
        const shown = people.map(({ member }) => member);

        return (
          <>
            <Section title="By person">
              <div className="overflow-x-auto">
                <table className="tabular w-full text-left">
                  <caption className="sr-only">Chores done and minutes, by person</caption>
                  <thead>
                    <tr className="border-b border-line text-sm text-ink-soft">
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Person
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-medium sm:px-3">
                        Done
                      </th>
                      <th scope="col" className="px-2 py-2 text-right font-medium sm:px-3">
                        Estimated
                      </th>
                      <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">
                        Spent
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map(({ row, member }) => (
                      <tr key={member.id} className="border-b border-line">
                        <th scope="row" className="py-3 pr-3 font-medium">
                          <MemberName member={member} members={members} />
                        </th>
                        <td className="px-2 py-3 text-right sm:px-3">{row.choresDone}</td>
                        <td className="px-2 py-3 text-right text-ink-soft sm:px-3">
                          {formatMinutes(row.estimatedMinutes)}
                        </td>
                        <td className="py-3 pl-2 text-right font-semibold sm:pl-3">
                          {formatMinutes(row.actualMinutes)}
                          {row.usesEstimate ? (
                            <span className="font-normal text-ink-faint">*</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 max-w-prose text-sm text-ink-soft">
                “Spent” is the minutes entered when each chore was checked off.
                {anyEstimate ? ' * Includes the estimate for chores nobody timed.' : null} A chore
                done together is split evenly.
              </p>
            </Section>

            <Section
              title={`Time spent by ${GROUP_NOUN[groupBy]}`}
              aside={
                <Segmented
                  label="Break down by"
                  size="sm"
                  options={GROUP_OPTIONS}
                  value={groupBy}
                  onChange={onGroupBy}
                />
              }
            >
              <GroupChart rows={rows} members={shown} allMembers={members} />
              <ul aria-hidden className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
                {shown.map((member) => (
                  <li key={member.id} className="flex items-center gap-1.5">
                    <span
                      className={`size-2.5 rounded-sm ${TONE_CLASSES[toneFor(member.id, members)].solid}`}
                    />
                    {member.displayName}
                  </li>
                ))}
              </ul>
              <div className="mt-4 overflow-x-auto">
                <table className="tabular w-full text-left text-sm">
                  <caption className="sr-only">
                    Minutes spent by {GROUP_NOUN[groupBy]} and person
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-ink-soft">
                      <th scope="col" className="py-2 pr-3 font-medium capitalize">
                        {GROUP_NOUN[groupBy]}
                      </th>
                      {shown.map((member) => (
                        <th
                          key={member.id}
                          scope="col"
                          className="px-3 py-2 text-right font-medium last:pr-0"
                        >
                          {member.displayName}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.key} className="border-b border-line">
                        <th scope="row" className="max-w-48 truncate py-2 pr-3 font-medium">
                          {row.label}
                        </th>
                        {shown.map((member) => (
                          <td key={member.id} className="px-3 py-2 text-right align-top last:pr-0">
                            {row.minutes[member.id] ? (
                              formatMinutes(row.minutes[member.id] ?? 0)
                            ) : (
                              <span className="text-ink-faint">0</span>
                            )}
                            {/* The estimate, where it differs from the time spent. */}
                            {Math.round(row.estimated[member.id] ?? 0) !==
                            Math.round(row.minutes[member.id] ?? 0) ? (
                              <span className="block text-xs text-ink-faint">
                                estimated {formatMinutes(row.estimated[member.id] ?? 0)}
                              </span>
                            ) : null}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        );
      }}
    </Loaded>
  );
}
