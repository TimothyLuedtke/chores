import type {
  HistoryReportMember,
  ISODate,
  ReportFilters,
  ReportGroup,
  ReportGroupRow,
  ReportTotals,
  SplitReportMember,
} from '@chores/shared';

/**
 * One piece of work, reduced to what the reports add up: a chore check-off,
 * or a stretch of time tracked on a project. The two are different records,
 * so adding figures up never counts the same minutes twice.
 */
export interface WorkFigures {
  source: 'chore' | 'project';
  /** The household-local date it was done, or the timer started. */
  date: ISODate;
  /** What was done: a chore, or a project's step, or the project as a whole. */
  itemKey: string;
  itemLabel: string;
  /** For project time, the step's own area if it has one, else the project's. */
  areaId: string | null;
  /** For project time, the step's own tags if it has any, else the project's. */
  tagIds: string[];
  /** The project it counts under: the one timed, or the chore's project. */
  projectId: string | null;
  /** A chore's estimate when it was done. None for project time. */
  estimatedMinutes: number | null;
  /** Entered at check-off, or tracked. Null for a chore nobody timed. */
  actualMinutes: number | null;
  participantIds: string[];
}

export interface ProjectLabel {
  name: string;
  parentProjectId: string | null;
}

export interface ReportLabels {
  areas: Map<string, string>;
  tags: Map<string, string>;
  projects: Map<string, ProjectLabel>;
}

export interface GroupOptions {
  groupBy: ReportGroup;
  labels: ReportLabels;
  /** Grouping by project shows the parts of this one, when a single project is chosen. */
  projectRoot: string | null;
  /** For weeks: 1 Monday to 7 Sunday. */
  weekStart: number;
}

interface Running {
  choresDone: number;
  timeEntries: number;
  estimated: number;
  chores: number;
  projects: number;
  usesEstimate: boolean;
}

const emptyRunning = (): Running => ({
  choresDone: 0,
  timeEntries: 0,
  estimated: 0,
  chores: 0,
  projects: 0,
  usesEstimate: false,
});
const round1 = (value: number) => Math.round(value * 10) / 10;
const totals = (r: Running): ReportTotals => ({
  choresDone: r.choresDone,
  timeEntries: r.timeEntries,
  estimatedMinutes: round1(r.estimated),
  actualMinutes: round1(r.chores + r.projects),
  choreMinutes: round1(r.chores),
  projectMinutes: round1(r.projects),
  usesEstimate: r.usesEstimate,
});

/**
 * Each participant's share of one piece of work. Minutes are split evenly
 * among those who did it. Where a chore has no actual time, its estimate
 * stands in and the figure is marked as estimated.
 */
export function shareOf(figure: WorkFigures): {
  estimated: number;
  actual: number;
  usesEstimate: boolean;
} {
  const people = Math.max(1, figure.participantIds.length);
  const estimated = figure.estimatedMinutes ?? 0;
  return {
    estimated: estimated / people,
    actual: (figure.actualMinutes ?? estimated) / people,
    usesEstimate: figure.actualMinutes === null,
  };
}

/** A project's ancestors, top first, ending with the project itself. */
function pathOf(projects: Map<string, ProjectLabel>, projectId: string): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  for (
    let cursor: string | null = projectId;
    cursor !== null && !seen.has(cursor) && projects.has(cursor);
    cursor = projects.get(cursor)?.parentProjectId ?? null
  ) {
    seen.add(cursor);
    path.unshift(cursor);
  }
  return path;
}

/** The chosen projects with every project inside them. */
export function withParts(projects: Map<string, ProjectLabel>, chosen: string[]): Set<string> {
  const out = new Set<string>();
  for (const id of projects.keys()) {
    if (pathOf(projects, id).some((ancestor) => chosen.includes(ancestor))) out.add(id);
  }
  return out;
}

/**
 * Narrows the figures to what the filters ask for: chores, projects, or both;
 * certain people, areas, tags, or projects (with the projects inside them).
 */
export function filterFigures(
  figures: WorkFigures[],
  filters: ReportFilters,
  projects: Map<string, ProjectLabel>,
): WorkFigures[] {
  const members = new Set(filters.memberIds);
  const areas = new Set(filters.areaIds);
  const tags = new Set(filters.tagIds);
  const inProjects = filters.projectIds.length > 0 ? withParts(projects, filters.projectIds) : null;
  return figures.filter(
    (f) =>
      (filters.source === 'all' || (filters.source === 'chores') === (f.source === 'chore')) &&
      (members.size === 0 || f.participantIds.some((id) => members.has(id))) &&
      (areas.size === 0 || (f.areaId !== null && areas.has(f.areaId))) &&
      (tags.size === 0 || f.tagIds.some((id) => tags.has(id))) &&
      (inProjects === null || (f.projectId !== null && inProjects.has(f.projectId))),
  );
}

/**
 * The project group a figure falls in. Each figure counts under one project
 * only, so the groups add up to the total: the project at the top of its
 * tree, or, when one project is chosen, the part of it the figure is in
 * (or the chosen project itself, for its own time).
 */
export function projectGroupOf(
  projectId: string | null,
  projects: Map<string, ProjectLabel>,
  root: string | null,
): { key: string | null; label: string } {
  if (!projectId) return { key: null, label: 'No project' };
  const path = pathOf(projects, projectId);
  const at = root ? path.indexOf(root) : -1;
  const key = at >= 0 ? (path[at + 1] ?? path[at]) : path[0];
  if (!key) return { key: projectId, label: 'A project' };
  return { key, label: projects.get(key)?.name ?? 'A project' };
}

function weekdayOf(iso: ISODate): number {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDays(iso: ISODate, days: number): ISODate {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The first day of the day, week, or month a date falls in. */
export function bucketOf(
  date: ISODate,
  groupBy: 'day' | 'week' | 'month',
  weekStart: number,
): ISODate {
  if (groupBy === 'day') return date;
  if (groupBy === 'month') return `${date.slice(0, 7)}-01`;
  return addDays(date, -((weekdayOf(date) - weekStart + 7) % 7));
}

/** The groups a figure falls into. Work with several tags counts under each. */
function groupsFor(
  figure: WorkFigures,
  options: GroupOptions,
): { key: string | null; label: string }[] {
  const { groupBy, labels } = options;
  switch (groupBy) {
    case 'chore':
      return [{ key: figure.itemKey, label: figure.itemLabel }];
    case 'area': {
      const name = figure.areaId ? labels.areas.get(figure.areaId) : undefined;
      return [name ? { key: figure.areaId, label: name } : { key: null, label: 'No area' }];
    }
    case 'tag': {
      const tagged = figure.tagIds
        .map((id) => ({ key: id, label: labels.tags.get(id) }))
        .filter((t): t is { key: string; label: string } => t.label !== undefined);
      return tagged.length > 0 ? tagged : [{ key: null, label: 'No tag' }];
    }
    case 'project':
      return [projectGroupOf(figure.projectId, labels.projects, options.projectRoot)];
    default: {
      const bucket = bucketOf(figure.date, groupBy, options.weekStart);
      return [{ key: bucket, label: bucket }];
    }
  }
}

function add(running: Running, figure: WorkFigures, share: ReturnType<typeof shareOf>): void {
  if (figure.source === 'chore') {
    running.choresDone += 1;
    running.chores += share.actual;
  } else {
    running.timeEntries += 1;
    running.projects += share.actual;
  }
  running.estimated += share.estimated;
  running.usesEstimate ||= share.usesEstimate;
}

/**
 * What each member did over a period, with a breakdown by area, tag, what
 * was done, project, or day, week, or month. When `credited` is given, only
 * those people's shares count. The total adds each share once, however many
 * groups it falls in.
 */
export function buildHistory(
  figures: WorkFigures[],
  memberIds: string[],
  options: GroupOptions,
  credited: ReadonlySet<string> | null = null,
): { members: HistoryReportMember[]; total: ReportTotals; overlapping: boolean } {
  const counts = (memberId: string) => !credited || credited.has(memberId);
  const perMember = new Map<
    string,
    { total: Running; groups: Map<string, { row: Running; key: string | null; label: string }> }
  >();
  const ensure = (memberId: string) => {
    let entry = perMember.get(memberId);
    if (!entry) {
      entry = { total: emptyRunning(), groups: new Map() };
      perMember.set(memberId, entry);
    }
    return entry;
  };
  for (const memberId of memberIds) if (counts(memberId)) ensure(memberId);

  const total = emptyRunning();
  let overlapping = false;
  for (const figure of figures) {
    const share = shareOf(figure);
    const groups = groupsFor(figure, options);
    if (groups.length > 1) overlapping = true;
    const people = figure.participantIds.filter(counts);
    for (const memberId of people) {
      const entry = ensure(memberId);
      add(entry.total, figure, share);
      for (const group of groups) {
        const mapKey = group.key ?? '';
        let groupEntry = entry.groups.get(mapKey);
        if (!groupEntry) {
          groupEntry = { row: emptyRunning(), key: group.key, label: group.label };
          entry.groups.set(mapKey, groupEntry);
        }
        add(groupEntry.row, figure, share);
      }
    }
    // The household's total counts a chore done together once, with all its minutes.
    if (people.length > 0) {
      add(total, figure, {
        estimated: share.estimated * people.length,
        actual: share.actual * people.length,
        usesEstimate: share.usesEstimate,
      });
    }
  }

  const overTime =
    options.groupBy === 'day' || options.groupBy === 'week' || options.groupBy === 'month';
  return {
    members: [...perMember.entries()].map(([memberId, entry]) => ({
      memberId,
      ...totals(entry.total),
      groups: [...entry.groups.values()]
        .map((g): ReportGroupRow => ({ key: g.key, label: g.label, ...totals(g.row) }))
        .sort((a, b) =>
          overTime
            ? a.label.localeCompare(b.label)
            : b.actualMinutes - a.actualMinutes || a.label.localeCompare(b.label),
        ),
    })),
    total: totals(total),
    overlapping,
  };
}

/** Each member's share of the household's minutes, beside their target. */
export function buildSplit(
  figures: WorkFigures[],
  members: { id: string; targetSharePct: number | null }[],
): { totalMinutes: number; members: SplitReportMember[] } {
  const minutes = new Map<string, number>(members.map((m) => [m.id, 0]));
  for (const figure of figures) {
    const share = shareOf(figure);
    for (const memberId of figure.participantIds) {
      minutes.set(memberId, (minutes.get(memberId) ?? 0) + share.actual);
    }
  }
  const total = [...minutes.values()].reduce((sum, value) => sum + value, 0);
  const targets = new Map(members.map((m) => [m.id, m.targetSharePct]));
  return {
    totalMinutes: round1(total),
    members: [...minutes.entries()].map(([memberId, value]) => ({
      memberId,
      minutes: round1(value),
      sharePct: total > 0 ? round1((value / total) * 100) : 0,
      targetSharePct: targets.get(memberId) ?? null,
    })),
  };
}
