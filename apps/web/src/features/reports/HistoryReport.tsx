import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HistoryReportDto, ISODate, MemberDto, ReportGroup } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { formatDate } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { TONE_CLASSES, toneFor } from '@/lib/members';
import { qk } from '@/lib/queryKeys';
import { MemberName } from '@/components/Avatar';
import { Segmented } from '@/components/Choice';
import { EmptyState, Loaded, Section } from '@/components/Page';
import { overTimeUnit, timeBuckets, type ReportFilterState } from './filters';

/** How the Time report breaks time down. "time" is over the period, by day, week, or month. */
export type Breakdown = Exclude<ReportGroup, 'day' | 'week' | 'month'> | 'time';

export const BREAKDOWNS: { value: Breakdown; label: string }[] = [
  { value: 'area', label: 'Area' },
  { value: 'tag', label: 'Tag' },
  { value: 'chore', label: 'What' },
  { value: 'project', label: 'Project' },
  { value: 'time', label: 'Over time' },
];

const BREAKDOWN_NOUN: Record<Breakdown, string> = {
  area: 'area',
  tag: 'tag',
  chore: 'what was done',
  project: 'project',
  time: 'date',
};

export function isBreakdown(value: string | null): value is Breakdown {
  return BREAKDOWNS.some((option) => option.value === value);
}

interface GroupRow {
  key: string;
  label: string;
  /** Minutes spent by everyone, which orders the rows. */
  total: number;
  /** Minutes spent, by member ID. */
  minutes: Record<string, number>;
  /** Chore minutes estimated, by member ID. */
  estimated: Record<string, number>;
  /** The parts of `minutes` from chores and from projects, by member ID. */
  chores: Record<string, number>;
  projects: Record<string, number>;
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
        chores: {},
        projects: {},
      };
      const id = member.memberId;
      row.minutes[id] = (row.minutes[id] ?? 0) + group.actualMinutes;
      row.estimated[id] = (row.estimated[id] ?? 0) + group.estimatedMinutes;
      row.chores[id] = (row.chores[id] ?? 0) + group.choreMinutes;
      row.projects[id] = (row.projects[id] ?? 0) + group.projectMinutes;
      row.total += group.actualMinutes;
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

/** How a day, week, or month reads on the chart and in the table. */
export function bucketLabel(key: ISODate, unit: 'day' | 'week' | 'month'): string {
  if (unit === 'day') return formatDate(key, 'short');
  if (unit === 'week') return `Week of ${formatDate(key, 'short')}`;
  return formatDate(key, 'monthYear');
}

/**
 * The rows for time over the period, one for every day, week, or month in
 * it, empty ones included, in date order.
 */
export function timeRows(
  report: HistoryReportDto,
  unit: 'day' | 'week' | 'month',
  weekStartsOn: number,
): GroupRow[] {
  const byKey = new Map(pivotGroups(report).map((row) => [row.key, row]));
  return timeBuckets(report.from, report.to, unit, weekStartsOn).map(
    (key) =>
      byKey.get(key) ?? {
        key,
        label: key,
        total: 0,
        minutes: {},
        estimated: {},
        chores: {},
        projects: {},
      },
  );
}

const CHART_ROWS = 8;

/** A short axis label: "45m", "2.5h". The table gives the exact figures. */
export function axisMinutes(minutes: number): string {
  return minutes < 60 ? `${Math.round(minutes)}m` : `${Math.round(minutes / 6) / 10}h`;
}

const tooltipStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 10,
  color: 'var(--ink)',
  fontSize: 13,
};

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
            tickFormatter={axisMinutes}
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
            contentStyle={tooltipStyle}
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

/**
 * Time over the period: a bar per person for each day, week, or month. When
 * both are counted, each bar is chores below and projects above, in a paler
 * shade of the person's colour.
 */
function TimeChart({
  rows,
  members,
  allMembers,
  both,
}: {
  rows: GroupRow[];
  members: MemberDto[];
  allMembers: MemberDto[];
  both: boolean;
}) {
  const data = rows.map((row) => ({
    label: row.label,
    ...Object.fromEntries(
      members.flatMap((m) =>
        both
          ? [
              [`${m.id}:chores`, Math.round(row.chores[m.id] ?? 0)],
              [`${m.id}:projects`, Math.round(row.projects[m.id] ?? 0)],
            ]
          : [[m.id, Math.round(row.minutes[m.id] ?? 0)]],
      ),
    ),
  }));
  const nameOf = (key: string) => {
    const [id, part] = key.split(':');
    const member = members.find((m) => m.id === id)?.displayName ?? 'Someone';
    return part ? `${member}, ${part}` : member;
  };
  return (
    <div aria-hidden className="mt-4 h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          accessibilityLayer={false}
          data={data}
          margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
          barCategoryGap="18%"
          barGap={1}
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--ink-soft)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--line-strong)' }}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            width={44}
            tick={{ fill: 'var(--ink-soft)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={axisMinutes}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--sunken)' }}
            contentStyle={tooltipStyle}
            formatter={(value, name) => [formatMinutes(Number(value)), nameOf(String(name))]}
          />
          {members.flatMap((member) => {
            const fill = TONE_CLASSES[toneFor(member.id, allMembers)].var;
            return both
              ? [
                  <Bar
                    key={`${member.id}:chores`}
                    dataKey={`${member.id}:chores`}
                    stackId={member.id}
                    fill={fill}
                    isAnimationActive={false}
                  />,
                  <Bar
                    key={`${member.id}:projects`}
                    dataKey={`${member.id}:projects`}
                    stackId={member.id}
                    fill={fill}
                    fillOpacity={0.45}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />,
                ]
              : [
                  <Bar
                    key={member.id}
                    dataKey={member.id}
                    fill={fill}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />,
                ];
          })}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * What each person did in a period, from checked-off chores, tracked project
 * time, or both, narrowed by the filters and broken down as chosen.
 */
export function HistoryReport({
  from,
  to,
  breakdown,
  onBreakdown,
  filters,
  members,
  weekStartsOn,
}: {
  from: ISODate;
  to: ISODate;
  breakdown: Breakdown;
  onBreakdown: (breakdown: Breakdown) => void;
  filters: ReportFilterState;
  members: MemberDto[];
  weekStartsOn: number;
}) {
  const unit = overTimeUnit(from, to);
  const groupBy: ReportGroup = breakdown === 'time' ? unit : breakdown;
  const query = {
    from,
    to,
    groupBy,
    weekStart: weekStartsOn,
    source: filters.source,
    members: filters.members,
    areas: filters.areas,
    tags: filters.tags,
    projects: filters.projects,
  };
  const report = useQuery({
    queryKey: qk.reports.history(query),
    queryFn: () => api.get<HistoryReportDto>('/reports/history', query),
    placeholderData: (previous) => previous,
  });
  const showChores = filters.source !== 'projects';
  const showProjects = filters.source !== 'chores';
  const noun = BREAKDOWN_NOUN[breakdown];

  return (
    <Loaded query={report}>
      {(data) => {
        const people = data.members
          .map((row) => ({ row, member: members.find((m) => m.id === row.memberId) }))
          .filter((entry): entry is { row: (typeof data.members)[number]; member: MemberDto } =>
            Boolean(entry.member),
          )
          // Someone who has left still shows if they did something in the period.
          .filter(({ row, member }) => member.isActive || row.actualMinutes > 0);
        if (data.total.choresDone + data.total.timeEntries === 0) {
          return (
            <EmptyState title="Nothing to show for this period.">
              {filters.source === 'projects'
                ? 'No project time was tracked. Pick a longer period, or loosen the filters.'
                : 'Pick a longer period, or loosen the filters.'}
            </EmptyState>
          );
        }
        const anyEstimate = people.some(({ row }) => row.usesEstimate);
        const rows =
          breakdown === 'time'
            ? timeRows(data, unit, weekStartsOn).map((row) => ({
                ...row,
                label: bucketLabel(row.key, unit),
              }))
            : pivotGroups(data);
        const shown = people.map(({ member }) => member);
        const cell = 'px-2 py-3 text-right sm:px-3';

        return (
          <>
            <Section
              title="By person"
              aside={
                <span className="tabular">{formatMinutes(data.total.actualMinutes)} in all</span>
              }
            >
              <div className="overflow-x-auto">
                <table className="tabular w-full text-left">
                  <caption className="sr-only">Time by person</caption>
                  <thead>
                    <tr className="border-b border-line text-sm text-ink-soft">
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Person
                      </th>
                      {showChores ? (
                        <>
                          <th scope="col" className={`${cell} py-2 font-medium`}>
                            Chores done
                          </th>
                          <th scope="col" className={`${cell} py-2 font-medium`}>
                            On chores
                          </th>
                        </>
                      ) : null}
                      {showProjects ? (
                        <th scope="col" className={`${cell} py-2 font-medium`}>
                          On projects
                        </th>
                      ) : null}
                      {showChores && showProjects ? (
                        <th scope="col" className="py-2 pl-2 text-right font-medium sm:pl-3">
                          In all
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {people.map(({ row, member }) => (
                      <tr key={member.id} className="border-b border-line">
                        <th scope="row" className="py-3 pr-3 font-medium">
                          <MemberName member={member} members={members} />
                        </th>
                        {showChores ? (
                          <>
                            <td className={cell}>{row.choresDone}</td>
                            <td className={`${cell} ${showProjects ? '' : 'font-semibold'}`}>
                              {formatMinutes(row.choreMinutes)}
                              {row.usesEstimate ? (
                                <span className="font-normal text-ink-faint">*</span>
                              ) : null}
                            </td>
                          </>
                        ) : null}
                        {showProjects ? (
                          <td className={`${cell} ${showChores ? '' : 'font-semibold'}`}>
                            {formatMinutes(row.projectMinutes)}
                          </td>
                        ) : null}
                        {showChores && showProjects ? (
                          <td className="py-3 pl-2 text-right font-semibold sm:pl-3">
                            {formatMinutes(row.actualMinutes)}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 max-w-prose text-sm text-ink-soft">
                {showChores
                  ? 'Chore time is the minutes entered when each chore was checked off.'
                  : null}
                {showChores && anyEstimate
                  ? ' * Includes the estimate for chores nobody timed.'
                  : null}
                {showChores ? ' A chore done together is split evenly.' : null}
                {showProjects ? ' Project time is what timers and entries tracked.' : null}
              </p>
            </Section>

            <Section
              title={breakdown === 'time' ? 'Over time' : `Time by ${noun}`}
              aside={
                <Segmented
                  label="Break down by"
                  size="sm"
                  options={BREAKDOWNS}
                  value={breakdown}
                  onChange={onBreakdown}
                  className="sm:min-w-[27rem]"
                />
              }
            >
              {breakdown === 'time' ? (
                <TimeChart
                  rows={rows}
                  members={shown}
                  allMembers={members}
                  both={showChores && showProjects}
                />
              ) : (
                <GroupChart rows={rows} members={shown} allMembers={members} />
              )}
              <ul aria-hidden className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
                {shown.map((member) => (
                  <li key={member.id} className="flex items-center gap-1.5">
                    <span
                      className={`size-2.5 rounded-sm ${TONE_CLASSES[toneFor(member.id, members)].solid}`}
                    />
                    {member.displayName}
                  </li>
                ))}
                {breakdown === 'time' && showChores && showProjects ? (
                  <li>Paler: projects</li>
                ) : null}
              </ul>
              {data.overlapping ? (
                <p className="mt-3 max-w-prose text-sm text-ink-soft">
                  Something with several tags counts under each, so the rows add up to more than the
                  total.
                </p>
              ) : null}
              {breakdown === 'project' && filters.projects.length === 1 ? (
                <p className="mt-3 max-w-prose text-sm text-ink-soft">
                  Each project inside the one chosen gets a row; the chosen project’s own time is
                  under its name.
                </p>
              ) : null}
              <div className="mt-4 overflow-x-auto">
                <table className="tabular w-full text-left text-sm">
                  <caption className="sr-only">Minutes spent by {noun} and person</caption>
                  <thead>
                    <tr className="border-b border-line text-ink-soft">
                      <th scope="col" className="py-2 pr-3 font-medium first-letter:uppercase">
                        {noun}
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
                    {rows
                      .filter((row) => breakdown !== 'time' || row.total > 0)
                      .map((row) => (
                        <tr key={row.key} className="border-b border-line">
                          <th scope="row" className="max-w-48 truncate py-2 pr-3 font-medium">
                            {row.label}
                          </th>
                          {shown.map((member) => (
                            <td
                              key={member.id}
                              className="px-3 py-2 text-right align-top last:pr-0"
                            >
                              {row.minutes[member.id] ? (
                                formatMinutes(row.minutes[member.id] ?? 0)
                              ) : (
                                <span className="text-ink-faint">0</span>
                              )}
                              {/* A chore estimate, where it differs from the chore time spent. */}
                              {showChores &&
                              (row.estimated[member.id] ?? 0) > 0 &&
                              Math.round(row.estimated[member.id] ?? 0) !==
                                Math.round(row.chores[member.id] ?? 0) ? (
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
