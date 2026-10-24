import { LIMITS } from '@chores/shared';
import type { ProjectNode } from '../projects/project-rules.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** A device clock a little ahead of the server's is not "the future". */
const CLOCK_SLACK_MS = 2 * MINUTE;

/** Minutes between two instants, to a tenth. */
export function minutesBetween(start: Date, end: Date): number {
  return Math.round(((end.getTime() - start.getTime()) / MINUTE) * 10) / 10;
}

/**
 * When a running timer ends. Stopped without a time, it ends now, unless it
 * has run past the limit for a forgotten timer: then it ends at the limit and
 * is marked for the person to correct, rather than counting a night's sleep.
 * A time given by the person is checked by `spanProblem` instead.
 */
export function stopAt(startedAt: Date, now: Date): { endedAt: Date; needsReview: boolean } {
  const cap = new Date(startedAt.getTime() + LIMITS.timerHours * HOUR);
  return now > cap ? { endedAt: cap, needsReview: true } : { endedAt: now, needsReview: false };
}

/** What is wrong with a span of time someone entered, or null if nothing. */
export function spanProblem(
  startedAt: Date,
  endedAt: Date | null,
  now: Date,
): { field: 'startedAt' | 'endedAt'; message: string } | null {
  const latest = now.getTime() + CLOCK_SLACK_MS;
  if (startedAt.getTime() > latest) {
    return { field: 'startedAt', message: 'That start is still to come' };
  }
  if (endedAt === null) return null;
  if (endedAt <= startedAt) return { field: 'endedAt', message: 'The end must be after the start' };
  if (endedAt.getTime() > latest) return { field: 'endedAt', message: 'That end is still to come' };
  if (endedAt.getTime() - startedAt.getTime() > LIMITS.timeEntryHours * HOUR) {
    return {
      field: 'endedAt',
      message: `One entry can be ${LIMITS.timeEntryHours} hours at most. Split it into days`,
    };
  }
  return null;
}

/** Whether two spans share any time. A running entry runs until `now`. */
export function overlaps(
  a: { startedAt: Date; endedAt: Date | null },
  b: { startedAt: Date; endedAt: Date | null },
  now: Date,
): boolean {
  const aEnd = a.endedAt ?? now;
  const bEnd = b.endedAt ?? now;
  return a.startedAt < bEnd && b.startedAt < aEnd;
}

/**
 * Each project's own time plus the time of every project inside it. Time
 * adds up along parents only, so each minute counts once in any one total.
 */
export function rollUp(
  projects: readonly ProjectNode[],
  own: ReadonlyMap<string, number>,
): Map<string, number> {
  const parentOf = new Map(projects.map((p) => [p.id, p.parentProjectId]));
  const total = new Map<string, number>(projects.map((p) => [p.id, 0]));
  for (const [projectId, minutes] of own) {
    const seen = new Set<string>();
    for (
      let cursor: string | null = projectId;
      cursor !== null && !seen.has(cursor);
      cursor = parentOf.get(cursor) ?? null
    ) {
      seen.add(cursor);
      total.set(cursor, (total.get(cursor) ?? 0) + minutes);
    }
  }
  for (const [id, minutes] of total) total.set(id, Math.round(minutes * 10) / 10);
  return total;
}

/** One stretch of time shared between steps: each part's step and its span. */
export interface SplitSpan {
  stepId: string | null;
  startedAt: Date;
  endedAt: Date;
}

/**
 * Shares the span from `startedAt` to `endedAt` between steps, back to back
 * in the order given. Minutes left over stay with `restStepId` (the step the
 * time was on, if any) at the end. The last part ends exactly where the span
 * did, so the seconds a timer ran past a whole minute are kept. Returns why
 * it cannot be done instead, when the parts ask for more time than there is.
 */
export function splitSpan(
  startedAt: Date,
  endedAt: Date,
  parts: readonly { stepId: string | null; minutes: number }[],
  restStepId: string | null,
): SplitSpan[] | string {
  const total = (endedAt.getTime() - startedAt.getTime()) / MINUTE;
  const asked = parts.reduce((sum, part) => sum + part.minutes, 0);
  if (parts.some((part) => !Number.isInteger(part.minutes) || part.minutes < 1)) {
    return 'Give each step whole minutes, at least one';
  }
  if (asked > Math.round(total)) {
    return `That is ${asked} minutes, but there are only ${Math.round(total)} to share`;
  }
  const spans: SplitSpan[] = [];
  let cursor = startedAt.getTime();
  for (const part of parts) {
    const end = cursor + part.minutes * MINUTE;
    spans.push({ stepId: part.stepId, startedAt: new Date(cursor), endedAt: new Date(end) });
    cursor = end;
  }
  // A leftover of a minute or more stays where it was; less joins the last part.
  if (endedAt.getTime() - cursor >= MINUTE || spans.length === 0) {
    spans.push({ stepId: restStepId, startedAt: new Date(cursor), endedAt });
  } else {
    const last = spans[spans.length - 1] as SplitSpan;
    last.endedAt = endedAt;
  }
  return spans;
}
