import { intervalInDays, type AwaySkipDto, type ISODate, type SuggestionDto } from '@chores/shared';
import { addDays, diffDays, maxDate } from './dates.js';
import { currentOccurrence, nextOccurrence } from './occurrences.js';
import type {
  AwayFact,
  CompletionFact,
  EngineChore,
  EngineInput,
  EngineState,
  ProjectedOccurrence,
  SnoozeFact,
  SuggestionFacts,
} from './types.js';

// ---------------------------------------------------------------------------
// Away periods
// ---------------------------------------------------------------------------

function isAway(away: AwayFact[], memberId: string, date: ISODate): boolean {
  return away.some((a) => a.memberId === memberId && a.startsOn <= date && date <= a.endsOn);
}

/** The first date on or after `from` when a member is not away. */
function firstAvailable(away: AwayFact[], memberId: string, from: ISODate): ISODate {
  let date = from;
  // Back-to-back away periods are walked one at a time.
  for (let i = 0; i < 100; i++) {
    const covering = away.find(
      (a) => a.memberId === memberId && a.startsOn <= date && date <= a.endsOn,
    );
    if (!covering) return date;
    date = addDays(covering.endsOn, 1);
  }
  return date;
}

// ---------------------------------------------------------------------------
// Whose turn
// ---------------------------------------------------------------------------

function orderedRotation(chore: EngineChore): string[] {
  return [...chore.rotation].sort((a, b) => a.position - b.position).map((r) => r.memberId);
}

/**
 * For an in-turn rotation: the members in the order they should be offered
 * the next turn, before anyone is passed over for being away.
 */
function inTurnOrder(
  chore: EngineChore,
  rotation: string[],
  lastCompletion: CompletionFact | null,
): string[] {
  const indexOf = (memberId: string | null) => (memberId ? rotation.indexOf(memberId) : -1);
  const ownerIndex = Math.max(0, indexOf(chore.ownerMemberId));

  let startIndex = ownerIndex;
  if (lastCompletion) {
    const [only] = lastCompletion.participantIds;
    const soloIndex = lastCompletion.participantIds.length === 1 && only ? indexOf(only) : -1;
    if (soloIndex >= 0) {
      // One person in the rotation did it: the turn goes to the member after them.
      startIndex = (soloIndex + 1) % rotation.length;
    } else {
      // Done together, or by someone outside the rotation: the turn passes on
      // as if the person whose turn it was had done it alone.
      const turnIndex = indexOf(lastCompletion.turnMemberId);
      startIndex = turnIndex >= 0 ? (turnIndex + 1) % rotation.length : ownerIndex;
    }
  }
  return [...rotation.slice(startIndex), ...rotation.slice(0, startIndex)];
}

/** For a fewest-done rotation: fewest completions first, ties to the earlier position. */
function fewestDoneOrder(rotation: string[], counts: Record<string, number>): string[] {
  return [...rotation].sort((a, b) => {
    const byCount = (counts[a] ?? 0) - (counts[b] ?? 0);
    return byCount !== 0 ? byCount : rotation.indexOf(a) - rotation.indexOf(b);
  });
}

interface Assignment {
  turnMemberId: string | null;
  effectiveDueOn: ISODate;
  /** True when away mode moved the date. */
  paused: boolean;
  /** Rotation members passed over because they are away, in turn order. */
  awaySkipped: AwaySkipDto[];
  /** A fixed chore's owner's last day away, when they are away on the date. */
  ownerAwayUntil: ISODate | null;
}

/**
 * Decides whose turn an occurrence is and applies away mode.
 *
 * - Fixed: the owner. If they are away on the due date, the chore waits until
 *   the day after they return.
 * - Rotating: away members are passed over, and listed so the app can say
 *   why. If every member is away, the chore waits for the first one back.
 * - Anyone: no one, and away mode does not apply.
 */
function assign(
  chore: EngineChore,
  dueOn: ISODate,
  lastCompletion: CompletionFact | null,
  away: AwayFact[],
  counts: Record<string, number>,
): Assignment {
  const nobody = {
    turnMemberId: null,
    effectiveDueOn: dueOn,
    paused: false,
    awaySkipped: [],
    ownerAwayUntil: null,
  };
  if (chore.assignmentKind === 'ANYONE') return nobody;

  if (chore.assignmentKind === 'FIXED') {
    const owner = chore.ownerMemberId;
    if (!owner) return nobody;
    const available = firstAvailable(away, owner, dueOn);
    const paused = available !== dueOn;
    return {
      turnMemberId: owner,
      effectiveDueOn: available,
      paused,
      awaySkipped: [],
      ownerAwayUntil: paused ? addDays(available, -1) : null,
    };
  }

  const rotation = orderedRotation(chore);
  if (rotation.length === 0) return nobody;

  const order =
    chore.rotationRule === 'FEWEST_DONE'
      ? fewestDoneOrder(rotation, counts)
      : inTurnOrder(chore, rotation, lastCompletion);

  const present = order.find((memberId) => !isAway(away, memberId, dueOn));
  if (present) {
    const awaySkipped = order.slice(0, order.indexOf(present)).map((memberId) => ({
      memberId,
      awayUntil: addDays(firstAvailable(away, memberId, dueOn), -1),
    }));
    return {
      turnMemberId: present,
      effectiveDueOn: dueOn,
      paused: false,
      awaySkipped,
      ownerAwayUntil: null,
    };
  }

  // Everyone is away: wait for the first one back.
  let best: { memberId: string; date: ISODate } | null = null;
  for (const memberId of order) {
    const date = firstAvailable(away, memberId, dueOn);
    if (!best || date < best.date) best = { memberId, date };
  }
  // The chore shows as paused until then, which says enough.
  return best
    ? {
        turnMemberId: best.memberId,
        effectiveDueOn: best.date,
        paused: true,
        awaySkipped: [],
        ownerAwayUntil: null,
      }
    : nobody;
}

// ---------------------------------------------------------------------------
// Fewest-done fair start
// ---------------------------------------------------------------------------

/**
 * A fewest-done rotation only counts completions made since its newest
 * member joined, so a new member does not inherit every turn until they catch
 * up. Returns the moment counting starts from, or null to count everything.
 */
export function fewestDoneWindowStart(rotation: { addedAt: Date }[]): Date | null {
  let latest: Date | null = null;
  for (const entry of rotation) {
    if (!latest || entry.addedAt > latest) latest = entry.addedAt;
  }
  return latest;
}

/**
 * Counts completions per rotation member for a fewest-done rotation, inside
 * the fair-start window. Each person in a "done together" completion counts
 * once.
 */
export function fewestDoneCounts(
  rotation: { memberId: string; addedAt: Date }[],
  completions: { createdAt: Date; participantIds: string[] }[],
): Record<string, number> {
  const windowStart = fewestDoneWindowStart(rotation);
  const counts: Record<string, number> = {};
  for (const entry of rotation) counts[entry.memberId] = 0;
  for (const completion of completions) {
    if (windowStart && completion.createdAt < windowStart) continue;
    for (const memberId of completion.participantIds) {
      if (memberId in counts) counts[memberId] = (counts[memberId] ?? 0) + 1;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Schedule suggestions
// ---------------------------------------------------------------------------

const SUGGESTION_MIN_COMPLETIONS = 5;
const SUGGESTION_MIN_DIFFERENCE = 0.25;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Suggests a new interval when a chore's history disagrees with its setting.
 *
 * Applies only to interval chores counted from completion. Needs at least
 * five completions, and five more after a suggestion is dismissed. Takes the
 * median gap between the last ten completions and suggests it when it differs
 * from the current interval by 25% or more.
 */
export function computeSuggestion(
  chore: EngineChore,
  facts: SuggestionFacts,
): SuggestionDto | null {
  if (chore.repeatKind !== 'INTERVAL' || chore.recurrenceBasis !== 'COMPLETION_DATE') return null;
  if (!chore.intervalCount || !chore.intervalUnit) return null;
  if (facts.totalCompletions < SUGGESTION_MIN_COMPLETIONS) return null;
  if (
    facts.completionsSinceDismissal !== null &&
    facts.completionsSinceDismissal < SUGGESTION_MIN_COMPLETIONS
  ) {
    return null;
  }

  const dates = [...facts.recentDoneOn].sort().slice(-10);
  if (dates.length < SUGGESTION_MIN_COMPLETIONS) return null;
  const gaps: number[] = [];
  for (let i = 1; i < dates.length; i++) {
    gaps.push(diffDays(dates[i] as ISODate, dates[i - 1] as ISODate));
  }
  const medianDays = Math.round(median(gaps));
  if (medianDays < 1) return null;

  const currentDays = intervalInDays(chore.intervalCount, chore.intervalUnit);
  if (Math.abs(medianDays - currentDays) / currentDays < SUGGESTION_MIN_DIFFERENCE) return null;

  return medianDays % 7 === 0
    ? { intervalCount: medianDays / 7, intervalUnit: 'WEEK', medianDays }
    : { intervalCount: medianDays, intervalUnit: 'DAY', medianDays };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

function snoozeFor(snoozes: SnoozeFact[], dueOn: ISODate): ISODate | null {
  const match = snoozes.find((s) => s.occurrenceDueOn === dueOn);
  return match && match.snoozedUntil > dueOn ? match.snoozedUntil : null;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * How far a chore is through its current period: 0 is just done, 1 is due
 * today, and above 1 is overdue.
 */
function urgencyOf(periodStart: ISODate | null, effectiveDueOn: ISODate, today: ISODate): number {
  const start = periodStart ?? addDays(effectiveDueOn, -1);
  const length = Math.max(1, diffDays(effectiveDueOn, start));
  return round(Math.max(0, diffDays(today, start) / length));
}

/**
 * Turns a chore and its history into its current state. Pure: the same input
 * always gives the same answer, and today's date is passed in.
 *
 * Order of application: the scheduled date first, then snooze, then away.
 */
export function computeState(input: EngineInput): EngineState {
  const { chore, lastSettled, lastCompletion, today } = input;
  const base = {
    lastDoneOn: lastCompletion?.doneOn ?? null,
    lastDoneBy: lastCompletion?.participantIds ?? [],
    suggestion: input.suggestion ? computeSuggestion(chore, input.suggestion) : null,
  };

  const current = currentOccurrence(chore, lastSettled);

  if (current.finished) {
    return {
      ...base,
      dueOn: null,
      effectiveDueOn: null,
      status: 'FINISHED',
      turnMemberId: null,
      urgency: null,
      snoozedUntil: null,
      awaySkipped: [],
      ownerAwayUntil: null,
    };
  }

  if (current.dueOn === null) {
    // As needed: never due, but a fixed or rotating chore still has a turn.
    const turn = assign(chore, today, lastCompletion, input.away, input.fewestDoneCounts ?? {});
    return {
      ...base,
      dueOn: null,
      effectiveDueOn: null,
      status: 'NO_DATE',
      turnMemberId: turn.turnMemberId,
      urgency: null,
      snoozedUntil: null,
      awaySkipped: turn.awaySkipped,
      ownerAwayUntil: turn.ownerAwayUntil,
    };
  }

  const snoozedUntil = snoozeFor(input.snoozes, current.dueOn);
  const afterSnooze = snoozedUntil ?? current.dueOn;
  const assignment = assign(
    chore,
    afterSnooze,
    lastCompletion,
    input.away,
    input.fewestDoneCounts ?? {},
  );
  const effectiveDueOn = assignment.effectiveDueOn;

  let status: EngineState['status'];
  if (effectiveDueOn > today) status = assignment.paused ? 'PAUSED' : 'UPCOMING';
  else if (effectiveDueOn === today) status = 'DUE_TODAY';
  else status = 'OVERDUE';

  return {
    ...base,
    dueOn: current.dueOn,
    effectiveDueOn,
    status,
    turnMemberId: assignment.turnMemberId,
    urgency: urgencyOf(current.periodStart, effectiveDueOn, today),
    snoozedUntil,
    awaySkipped: assignment.awaySkipped,
    ownerAwayUntil: assignment.ownerAwayUntil,
  };
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

/**
 * Lists the occurrences that follow the current one, up to `until`, assuming
 * each is done on its date by the person whose turn it is. An overdue
 * occurrence is assumed done today. Used for the calendar's projected
 * repeats, the workload report, and the Google Calendar summaries.
 */
export function projectOccurrences(
  input: EngineInput,
  state: EngineState,
  until: ISODate,
  maxCount = 400,
): ProjectedOccurrence[] {
  const { chore, today, away } = input;
  if (state.dueOn === null || state.effectiveDueOn === null) return [];

  const counts = { ...input.fewestDoneCounts };
  const projected: ProjectedOccurrence[] = [];
  let dueOn = state.dueOn;
  let effective = state.effectiveDueOn;
  let turn = state.turnMemberId;

  for (let i = 0; i < maxCount; i++) {
    const settledOn = maxDate(effective, today);
    const next = nextOccurrence(chore, { kind: 'COMPLETION', dueOn, settledOn });
    if (next === null || next > until) break;

    if (turn) counts[turn] = (counts[turn] ?? 0) + 1;
    const lastCompletion: CompletionFact = {
      doneOn: settledOn,
      participantIds: turn ? [turn] : [],
      turnMemberId: turn,
    };
    const assignment = assign(chore, next, lastCompletion, away, counts);
    if (assignment.effectiveDueOn > until) break;

    projected.push({
      dueOn: next,
      effectiveDueOn: assignment.effectiveDueOn,
      turnMemberId: assignment.turnMemberId,
    });
    dueOn = next;
    effective = assignment.effectiveDueOn;
    turn = assignment.turnMemberId;
  }
  return projected;
}
