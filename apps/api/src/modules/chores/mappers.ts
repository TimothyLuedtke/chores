import {
  frequencyClass,
  type ChoreDto,
  type ChoreState,
  type CompletionDto,
  type SubtaskDto,
} from '@chores/shared';
import { dateToISO, dateToISOOrNull } from '../../common/dates.js';
import type { EngineState } from '../../engine/index.js';
import type {
  Chore,
  ChoreRotationMember,
  ChoreTag,
  Completion,
  CompletionParticipant,
  Subtask,
} from '../../generated/prisma/client.js';

/** A chore row with everything its DTO is built from. */
export type ChoreRow = Chore & {
  rotation: ChoreRotationMember[];
  tags: ChoreTag[];
  subtasks: Pick<Subtask, 'estimatedMinutes' | 'tickedAt'>[];
};

/** The relations to load for a `ChoreRow`. */
export const CHORE_INCLUDE = {
  rotation: { orderBy: { position: 'asc' } },
  tags: true,
  subtasks: { select: { estimatedMinutes: true, tickedAt: true } },
} as const;

/**
 * A chore's estimate: the sum of its subtasks' minutes when any subtask has
 * minutes, otherwise the estimate entered on the chore itself.
 */
export function effectiveEstimate(
  own: number | null,
  subtasks: { estimatedMinutes: number | null }[],
): number | null {
  const withMinutes = subtasks.filter((s) => s.estimatedMinutes !== null);
  if (withMinutes.length === 0) return own;
  return withMinutes.reduce((sum, s) => sum + (s.estimatedMinutes as number), 0);
}

export function toChoreState(state: EngineState): ChoreState {
  return {
    dueOn: state.dueOn,
    effectiveDueOn: state.effectiveDueOn,
    status: state.status,
    turnMemberId: state.turnMemberId,
    urgency: state.urgency,
    lastDoneOn: state.lastDoneOn,
    lastDoneBy: state.lastDoneBy,
    snoozedUntil: state.snoozedUntil,
    suggestion: state.suggestion,
    awaySkipped: state.awaySkipped,
    ownerAwayUntil: state.ownerAwayUntil,
  };
}

export function toChoreDto(chore: ChoreRow, state: EngineState): ChoreDto {
  return {
    id: chore.id,
    name: chore.name,
    notes: chore.notes,
    estimatedMinutes: effectiveEstimate(chore.estimatedMinutes, chore.subtasks),
    ownEstimatedMinutes: chore.estimatedMinutes,
    areaId: chore.areaId,
    projectId: chore.projectId,
    tagIds: chore.tags.map((t) => t.tagId).sort(),
    onCalendar: chore.onCalendar,
    archivedAt: chore.archivedAt?.toISOString() ?? null,
    createdAt: chore.createdAt.toISOString(),
    startDate: dateToISO(chore.startDate),
    repeatKind: chore.repeatKind,
    intervalCount: chore.intervalCount,
    intervalUnit: chore.intervalUnit,
    recurrenceBasis: chore.recurrenceBasis,
    weekdays: chore.weekdays,
    dayOfMonth: chore.dayOfMonth,
    nthWeek: chore.nthWeek,
    nthWeekday: chore.nthWeekday,
    months: chore.months,
    assignmentKind: chore.assignmentKind,
    ownerMemberId: chore.ownerMemberId,
    rotationRule: chore.rotationRule,
    rotation: chore.rotation
      .map((r) => ({ memberId: r.memberId, position: r.position }))
      .sort((a, b) => a.position - b.position),
    subtaskCount: chore.subtasks.length,
    subtasksTicked: chore.subtasks.filter((s) => s.tickedAt !== null).length,
    frequency: frequencyClass(chore),
    state: toChoreState(state),
  };
}

export function toSubtaskDto(subtask: Subtask): SubtaskDto {
  return {
    id: subtask.id,
    choreId: subtask.choreId,
    name: subtask.name,
    notes: subtask.notes,
    estimatedMinutes: subtask.estimatedMinutes,
    position: subtask.position,
    ticked: subtask.tickedAt !== null,
    tickedAt: subtask.tickedAt?.toISOString() ?? null,
    tickedByMemberId: subtask.tickedByMemberId,
  };
}

export type CompletionRow = Completion & {
  participants: CompletionParticipant[];
  chore: Pick<Chore, 'name'>;
};

export const COMPLETION_INCLUDE = {
  participants: true,
  chore: { select: { name: true } },
} as const;

export function toCompletionDto(completion: CompletionRow): CompletionDto {
  return {
    id: completion.id,
    choreId: completion.choreId,
    choreName: completion.chore.name,
    doneOn: dateToISO(completion.doneOn),
    occurrenceDueOn: dateToISOOrNull(completion.occurrenceDueOn),
    estimatedMinutes: completion.estimatedMinutes,
    actualMinutes: completion.actualMinutes,
    participantIds: completion.participants.map((p) => p.memberId).sort(),
    loggedByMemberId: completion.loggedByMemberId,
    createdAt: completion.createdAt.toISOString(),
  };
}
