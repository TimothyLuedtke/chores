import type {
  CalendarEntryDto,
  CalendarFilters,
  CalendarStepDto,
  ChoreDto,
  ISODate,
} from '@chores/shared';
import { addDays } from '../../engine/index.js';

/**
 * Applies the calendar's filters to a list of entries. Pure, so the same
 * rules serve the API and its tests.
 */
export function filterCalendarEntries(
  entries: CalendarEntryDto[],
  filters: CalendarFilters,
  context: { today: ISODate; callerMemberId: string },
): CalendarEntryDto[] {
  const whose =
    filters.whose === 'me'
      ? context.callerMemberId
      : filters.whose === 'everyone'
        ? null
        : filters.whose;
  const hidden = new Set(filters.hideFrequencies);
  const areas = new Set(filters.areaIds);
  const tags = new Set(filters.tagIds);
  const projects = new Set(filters.projectIds);
  const horizon =
    filters.timeframe === 'NEXT_7'
      ? addDays(context.today, 7)
      : filters.timeframe === 'NEXT_30'
        ? addDays(context.today, 30)
        : null;

  return entries.filter((entry) => {
    if (entry.kind === 'COMPLETED' && !filters.showCompleted) return false;
    if (entry.kind === 'PROJECTED' && !filters.showProjected) return false;

    // An "anyone" chore that nobody has taken shows for everyone.
    if (whose && entry.memberIds.length > 0 && !entry.memberIds.includes(whose)) return false;

    if (entry.frequency && hidden.has(entry.frequency)) return false;
    if (areas.size > 0 && !(entry.areaId && areas.has(entry.areaId))) return false;
    if (projects.size > 0 && !(entry.projectId && projects.has(entry.projectId))) return false;
    if (tags.size > 0 && !entry.tagIds.some((id) => tags.has(id))) return false;
    if (filters.minMinutes !== null && (entry.estimatedMinutes ?? 0) < filters.minMinutes) {
      return false;
    }

    if (filters.timeframe === 'OVERDUE') {
      return entry.kind === 'DUE' && entry.status === 'OVERDUE';
    }
    if (horizon) {
      // Overdue chores still need doing, so they count as due within the window.
      return entry.kind !== 'COMPLETED' && entry.date <= horizon;
    }
    return true;
  });
}

/** The parts of a calendar entry that come straight from its chore. */
export function entryBase(
  chore: ChoreDto,
): Pick<
  CalendarEntryDto,
  | 'choreId'
  | 'choreName'
  | 'areaId'
  | 'projectId'
  | 'tagIds'
  | 'estimatedMinutes'
  | 'frequency'
  | 'assignmentKind'
> {
  return {
    choreId: chore.id,
    choreName: chore.name,
    areaId: chore.areaId,
    projectId: chore.projectId,
    tagIds: chore.tagIds,
    estimatedMinutes: chore.estimatedMinutes,
    frequency: chore.frequency,
    assignmentKind: chore.assignmentKind,
  };
}

/**
 * Applies the calendar's filters to project steps, as to chores: whose, area,
 * tags, project (with the projects it is inside), minutes, and timeframe. A
 * step with nobody named shows for everyone, as an "anyone" chore does.
 * Frequencies are about chores and leave steps alone.
 */
export function filterCalendarSteps(
  steps: CalendarStepDto[],
  filters: CalendarFilters,
  context: { today: ISODate; callerMemberId: string; ancestorsOf: (projectId: string) => string[] },
): CalendarStepDto[] {
  if (filters.source === 'chores') return [];
  const whose =
    filters.whose === 'me'
      ? context.callerMemberId
      : filters.whose === 'everyone'
        ? null
        : filters.whose;
  const areas = new Set(filters.areaIds);
  const tags = new Set(filters.tagIds);
  const projects = new Set(filters.projectIds);
  const horizon =
    filters.timeframe === 'NEXT_7'
      ? addDays(context.today, 7)
      : filters.timeframe === 'NEXT_30'
        ? addDays(context.today, 30)
        : null;

  return steps.filter((step) => {
    if (step.done && !filters.showCompleted) return false;
    if (whose && step.memberIds.length > 0 && !step.memberIds.includes(whose)) return false;
    if (areas.size > 0 && !(step.areaId && areas.has(step.areaId))) return false;
    if (
      projects.size > 0 &&
      ![step.projectId, ...context.ancestorsOf(step.projectId)].some((id) => projects.has(id))
    ) {
      return false;
    }
    if (tags.size > 0 && !step.tagIds.some((id) => tags.has(id))) return false;
    if (filters.minMinutes !== null && (step.estimatedMinutes ?? 0) < filters.minMinutes) {
      return false;
    }
    if (filters.timeframe === 'OVERDUE') return !step.done && step.date < context.today;
    if (horizon) return !step.done && step.date <= horizon;
    return true;
  });
}
