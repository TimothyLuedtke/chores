import type {
  AssignmentKind,
  AwaySkipDto,
  ChoreStatus,
  ISODate,
  IntervalUnit,
  RecurrenceBasis,
  RepeatKind,
  RotationRule,
  SuggestionDto,
} from '@chores/shared';

/** The parts of a chore the scheduling rules read. */
export interface EngineChore {
  startDate: ISODate;
  repeatKind: RepeatKind;
  intervalCount: number | null;
  intervalUnit: IntervalUnit | null;
  recurrenceBasis: RecurrenceBasis | null;
  /** 1 is Monday, 7 is Sunday. */
  weekdays: number[];
  dayOfMonth: number | null;
  /** 1 to 4, or -1 for the last. */
  nthWeek: number | null;
  nthWeekday: number | null;
  /** 1 to 12. Empty means every month. */
  months: number[];
  assignmentKind: AssignmentKind;
  ownerMemberId: string | null;
  rotationRule: RotationRule | null;
  /** Members who take turns, in order. */
  rotation: { memberId: string; position: number }[];
  /** The date the chore was created, used as a one-time task's period start. */
  createdOn: ISODate;
}

/** An occurrence that has been completed or skipped. */
export interface SettledEvent {
  kind: 'COMPLETION' | 'SKIP';
  /** The due date it settled. Null when the chore had no due date at the time. */
  occurrenceDueOn: ISODate | null;
  /** The date it was done or skipped. */
  settledOn: ISODate;
}

/** The facts about a completion that decide whose turn is next. */
export interface CompletionFact {
  doneOn: ISODate;
  participantIds: string[];
  /** Whose turn it was when the chore was done. */
  turnMemberId: string | null;
}

export interface AwayFact {
  memberId: string;
  startsOn: ISODate;
  /** Inclusive. */
  endsOn: ISODate;
}

export interface SnoozeFact {
  occurrenceDueOn: ISODate;
  snoozedUntil: ISODate;
}

/** What a schedule suggestion is computed from. */
export interface SuggestionFacts {
  /** Dates of the most recent completions, at most ten, in any order. */
  recentDoneOn: ISODate[];
  totalCompletions: number;
  /** Completions since the last suggestion was dismissed. Null if none was. */
  completionsSinceDismissal: number | null;
}

export interface EngineInput {
  chore: EngineChore;
  /** The most recently created completion or skip. */
  lastSettled: SettledEvent | null;
  /** The most recently created completion. */
  lastCompletion: CompletionFact | null;
  snoozes: SnoozeFact[];
  away: AwayFact[];
  /** `FEWEST_DONE` only: completions per rotation member inside the fair-start window. */
  fewestDoneCounts?: Record<string, number>;
  suggestion?: SuggestionFacts;
  today: ISODate;
}

/** A chore's derived state. Mirrors `ChoreState` in the shared package. */
export interface EngineState {
  dueOn: ISODate | null;
  effectiveDueOn: ISODate | null;
  status: ChoreStatus;
  turnMemberId: string | null;
  urgency: number | null;
  lastDoneOn: ISODate | null;
  lastDoneBy: string[];
  snoozedUntil: ISODate | null;
  suggestion: SuggestionDto | null;
  awaySkipped: AwaySkipDto[];
  ownerAwayUntil: ISODate | null;
}

/** A future occurrence, assuming each earlier one is done on its date. */
export interface ProjectedOccurrence {
  dueOn: ISODate;
  effectiveDueOn: ISODate;
  turnMemberId: string | null;
}
