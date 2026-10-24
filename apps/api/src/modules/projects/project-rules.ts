import type { ISODate, ProjectStatus } from '@chores/shared';
import { isoToDate } from '../../common/dates.js';

/** A project's place in the tree: enough to check a new parent. */
export interface ProjectNode {
  id: string;
  parentProjectId: string | null;
}

/**
 * Why `id` cannot be put inside `parentId`, or null if it can. A project
 * cannot sit inside itself or one of its own parts, and the tree may be at
 * most `maxDepth` levels deep, counting the top. `id` is null for a project
 * not made yet.
 */
export function parentProblem(
  projects: readonly ProjectNode[],
  id: string | null,
  parentId: string,
  maxDepth: number,
): 'loop' | 'too-deep' | null {
  const parentOf = new Map(projects.map((p) => [p.id, p.parentProjectId]));
  // Levels from the top down to the new parent, inclusive.
  let above = 0;
  const seen = new Set<string>();
  for (
    let cursor: string | null = parentId;
    cursor !== null;
    cursor = parentOf.get(cursor) ?? null
  ) {
    if (cursor === id || seen.has(cursor)) return 'loop';
    seen.add(cursor);
    above += 1;
  }
  const below = id === null ? 0 : levelsBelow(projects, id);
  return above + 1 + below > maxDepth ? 'too-deep' : null;
}

/** How many levels of projects sit under `id`: 0 when it has no parts. */
function levelsBelow(projects: readonly ProjectNode[], id: string): number {
  const children = new Map<string, string[]>();
  for (const p of projects) {
    if (p.parentProjectId === null) continue;
    children.set(p.parentProjectId, [...(children.get(p.parentProjectId) ?? []), p.id]);
  }
  let levels = 0;
  let current = children.get(id) ?? [];
  const seen = new Set([id]);
  while (current.length > 0) {
    levels += 1;
    const next: string[] = [];
    for (const child of current) {
      if (seen.has(child)) continue;
      seen.add(child);
      next.push(...(children.get(child) ?? []));
    }
    current = next;
  }
  return levels;
}

export interface ProjectDates {
  startedOn: ISODate | null;
  finishedOn: ISODate | null;
}

/**
 * A project's start and finish dates after a change of status. Going in
 * progress fills in the start, being done fills in the finish, and going back
 * clears what no longer applies. Dates sent with the change always win.
 */
export function datesForStatus(
  previous: ProjectStatus,
  next: ProjectStatus,
  stored: ProjectDates,
  sent: Partial<ProjectDates>,
  today: ISODate,
): ProjectDates {
  let startedOn = sent.startedOn !== undefined ? sent.startedOn : stored.startedOn;
  let finishedOn = sent.finishedOn !== undefined ? sent.finishedOn : stored.finishedOn;
  if (next !== previous) {
    if (next === 'PLANNED') {
      if (sent.startedOn === undefined) startedOn = null;
      if (sent.finishedOn === undefined) finishedOn = null;
    } else if (next === 'IN_PROGRESS') {
      if (sent.startedOn === undefined && startedOn === null) startedOn = today;
      if (sent.finishedOn === undefined) finishedOn = null;
    } else if (sent.finishedOn === undefined && finishedOn === null) {
      finishedOn = today;
    }
  }
  return { startedOn, finishedOn };
}

/** A related pair as stored: lower ID first, compared byte by byte as the database does. */
export function linkPair(a: string, b: string): { projectAId: string; projectBId: string } {
  return a < b ? { projectAId: a, projectBId: b } : { projectAId: b, projectBId: a };
}

/** Steps' estimates added up, or null when none has one. */
export function plannedMinutes(
  steps: readonly { estimatedMinutes: number | null }[],
): number | null {
  const timed = steps.filter((s) => s.estimatedMinutes !== null);
  return timed.length === 0 ? null : timed.reduce((sum, s) => sum + (s.estimatedMinutes ?? 0), 0);
}

/** The step date as Prisma takes it: left alone when not sent, cleared by null. */
export function plannedOnColumn(plannedOn: string | null | undefined) {
  return plannedOn === undefined ? {} : { plannedOn: plannedOn ? isoToDate(plannedOn) : null };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How a copy's days are set. A template keeps the days it is copied with, so
 * the gaps between steps carry over. A project started on a given day moves
 * every day by the same amount, the earliest of them landing on that day.
 * A project copied with no start day has no days at all.
 */
export function dayMover(
  days: (Date | null)[],
  copy: { asTemplate: boolean; startOn: Date | null },
): (day: Date | null) => Date | null {
  if (copy.asTemplate) return (day) => day;
  const { startOn } = copy;
  const known = days.filter((day): day is Date => day !== null);
  if (!startOn || known.length === 0) return () => null;
  const earliest = Math.min(...known.map((day) => day.getTime()));
  const shift = Math.round((startOn.getTime() - earliest) / DAY_MS) * DAY_MS;
  return (day) => (day ? new Date(day.getTime() + shift) : null);
}
