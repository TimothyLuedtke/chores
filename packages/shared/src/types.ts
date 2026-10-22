import type {
  AssignmentKind,
  CalendarEntryKind,
  CalendarTimeframe,
  ChoreSort,
  ChoreStatus,
  ErrorCode,
  FeedbackKind,
  FeedbackStatus,
  FrequencyClass,
  IntervalUnit,
  InviteKind,
  LiveAction,
  LiveEntity,
  MemberRole,
  RecurrenceBasis,
  RepeatKind,
  ReportGroup,
  RotationRule,
  SyncStatus,
} from './enums.js';

/** A calendar date with no time of day, formatted `YYYY-MM-DD`. */
export type ISODate = string;
/** An ISO 8601 timestamp in UTC. */
export type ISODateTime = string;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface ApiErrorBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: { field: string; message: string }[];
}

// ---------------------------------------------------------------------------
// Accounts, households, members
// ---------------------------------------------------------------------------

export interface HouseholdDto {
  id: string;
  name: string;
  /** IANA time zone name, such as `America/Chicago`. */
  timezone: string;
}

export interface MemberDto {
  id: string;
  displayName: string;
  role: MemberRole;
  /** Share of household minutes this member aims for, 0 to 100. */
  targetSharePct: number | null;
  isActive: boolean;
  /** False for a name-only member, who cannot sign in. */
  hasLogin: boolean;
}

export interface UserDto {
  id: string;
  email: string;
  isAppOwner: boolean;
}

export interface MeDto {
  user: UserDto;
  member: MemberDto;
  household: HouseholdDto;
  /** Today's date in the household's time zone. */
  today: ISODate;
}

export interface InviteInfoDto {
  kind: InviteKind;
  /** Set for a household invite. */
  householdName: string | null;
}

export interface HouseholdInviteDto {
  /** The token to place in the join link: `/join/<token>`. */
  token: string;
  createdAt: ISODateTime;
}

export interface IssuedLinkDto {
  /** The token to place in the link. Shown once and never stored in the clear. */
  token: string;
  expiresAt: ISODateTime;
}

export interface AwayPeriodDto {
  id: string;
  memberId: string;
  startsOn: ISODate;
  /** Inclusive. */
  endsOn: ISODate;
}

export interface SignupBody {
  token: string;
  email: string;
  password: string;
  displayName: string;
  /** Required with a signup invite, which creates a new household. */
  householdName?: string;
  /** IANA time zone for a new household. */
  timezone?: string;
}

export interface LoginBody {
  email: string;
  password: string;
}

export interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

export interface ResetPasswordBody {
  password: string;
}

export interface UpdateHouseholdBody {
  name?: string;
  timezone?: string;
}

export interface CreateMemberBody {
  displayName: string;
}

export interface UpdateMemberBody {
  displayName?: string;
  role?: MemberRole;
}

export interface UpdateProfileBody {
  displayName: string;
}

export interface TargetSplitBody {
  shares: { memberId: string; targetSharePct: number }[];
}

export interface CreateAwayPeriodBody {
  /** Defaults to the caller. */
  memberId?: string;
  startsOn: ISODate;
  endsOn: ISODate;
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export interface AreaDto {
  id: string;
  name: string;
  sortOrder: number;
}

export interface TagDto {
  id: string;
  name: string;
}

export interface CadencePresetDto {
  id: string;
  name: string;
  intervalCount: number;
  intervalUnit: IntervalUnit;
}

export interface ProjectDto {
  id: string;
  name: string;
  archivedAt: ISODateTime | null;
}

export interface NameBody {
  name: string;
}

export interface UpdateAreaBody {
  name?: string;
  sortOrder?: number;
}

export interface CadencePresetBody {
  name: string;
  intervalCount: number;
  intervalUnit: IntervalUnit;
}

export interface UpdateProjectBody {
  name?: string;
  archived?: boolean;
}

/** A ready-made chore offered to a new household. */
export interface StarterChoreDto {
  key: string;
  name: string;
  area: string;
  tags: string[];
  estimatedMinutes: number;
  intervalCount: number;
  intervalUnit: IntervalUnit;
}

export interface ImportStarterChoresBody {
  keys: string[];
  /** First due date for the imported chores. Defaults to today. */
  startDate?: ISODate;
}

// ---------------------------------------------------------------------------
// Chores
// ---------------------------------------------------------------------------

/** The schedule fields of a chore. Which are set depends on `repeatKind`. */
export interface ChoreSchedule {
  /** The first due date. For a one-time task, its due date. */
  startDate: ISODate;
  repeatKind: RepeatKind;
  /** `INTERVAL` only. */
  intervalCount: number | null;
  /** `INTERVAL` only. */
  intervalUnit: IntervalUnit | null;
  /** `INTERVAL` only. */
  recurrenceBasis: RecurrenceBasis | null;
  /** `WEEKDAYS` only. 1 is Monday, 7 is Sunday. */
  weekdays: number[];
  /** `DAY_OF_MONTH` only. A shorter month uses its last day. */
  dayOfMonth: number | null;
  /** `NTH_WEEKDAY` only. 1 to 4, or -1 for the last. */
  nthWeek: number | null;
  /** `NTH_WEEKDAY` only. 1 is Monday, 7 is Sunday. */
  nthWeekday: number | null;
  /** Months the chore runs in, 1 to 12. Empty means every month. */
  months: number[];
}

export interface SuggestionDto {
  intervalCount: number;
  intervalUnit: IntervalUnit;
  /** The median gap, in days, between recent completions. */
  medianDays: number;
}

/** Someone a rotation passed over because they are away when the chore falls due. */
export interface AwaySkipDto {
  memberId: string;
  /** Their last day away. */
  awayUntil: ISODate;
}

/** Everything derived from a chore and its history. Computed on every read. */
export interface ChoreState {
  /** Scheduled date of the current occurrence. */
  dueOn: ISODate | null;
  /** `dueOn` after snooze and away are applied. Views sort and show this. */
  effectiveDueOn: ISODate | null;
  status: ChoreStatus;
  /** Whose turn it is. Null for an "anyone" chore. */
  turnMemberId: string | null;
  /** 0 is just done, 1 is due today, above 1 is overdue. */
  urgency: number | null;
  lastDoneOn: ISODate | null;
  lastDoneBy: string[];
  /** Set while the current occurrence is snoozed. */
  snoozedUntil: ISODate | null;
  suggestion: SuggestionDto | null;
  /**
   * Rotation members passed over for this turn because they are away, in turn
   * order: the first is whose turn it would otherwise have been. Usually empty.
   */
  awaySkipped: AwaySkipDto[];
  /**
   * A one-person chore only: the owner's last day away, when they are away on
   * the day it falls due (today, for an as-needed chore). Null otherwise.
   */
  ownerAwayUntil: ISODate | null;
}

export interface RotationEntryDto {
  memberId: string;
  position: number;
}

export interface ChoreDto extends ChoreSchedule {
  id: string;
  name: string;
  notes: string | null;
  /** The sum of subtask minutes when any subtask has minutes, else `ownEstimatedMinutes`. */
  estimatedMinutes: number | null;
  /** The estimate entered on the chore itself. */
  ownEstimatedMinutes: number | null;
  areaId: string | null;
  projectId: string | null;
  tagIds: string[];
  onCalendar: boolean;
  archivedAt: ISODateTime | null;
  createdAt: ISODateTime;
  assignmentKind: AssignmentKind;
  /** `FIXED`: the owner. `ROTATING`: who goes first. */
  ownerMemberId: string | null;
  rotationRule: RotationRule | null;
  rotation: RotationEntryDto[];
  subtaskCount: number;
  subtasksTicked: number;
  frequency: FrequencyClass | null;
  state: ChoreState;
}

export interface SubtaskDto {
  id: string;
  choreId: string;
  name: string;
  notes: string | null;
  estimatedMinutes: number | null;
  position: number;
  ticked: boolean;
  tickedAt: ISODateTime | null;
  tickedByMemberId: string | null;
}

export interface CompletionDto {
  id: string;
  choreId: string;
  choreName: string;
  doneOn: ISODate;
  occurrenceDueOn: ISODate | null;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  /** Who did it. More than one means it was done together. */
  participantIds: string[];
  loggedByMemberId: string;
  createdAt: ISODateTime;
}

export interface ChoreDetailDto extends ChoreDto {
  subtasks: SubtaskDto[];
  recentCompletions: CompletionDto[];
}

export interface SubtaskInput {
  name: string;
  notes?: string | null;
  estimatedMinutes?: number | null;
}

export interface CreateChoreBody {
  name: string;
  notes?: string | null;
  estimatedMinutes?: number | null;
  areaId?: string | null;
  projectId?: string | null;
  tagIds?: string[];
  /** Defaults from the schedule: on for monthly-or-rarer chores and one-time tasks. */
  onCalendar?: boolean;
  startDate: ISODate;
  repeatKind: RepeatKind;
  intervalCount?: number | null;
  intervalUnit?: IntervalUnit | null;
  recurrenceBasis?: RecurrenceBasis | null;
  weekdays?: number[];
  dayOfMonth?: number | null;
  nthWeek?: number | null;
  nthWeekday?: number | null;
  months?: number[];
  assignmentKind: AssignmentKind;
  /** Required for `FIXED`. */
  ownerMemberId?: string | null;
  /** Required for `ROTATING`. */
  rotationRule?: RotationRule | null;
  /** Required for `ROTATING`: members in turn order. The first goes first. */
  rotationMemberIds?: string[];
  subtasks?: SubtaskInput[];
}

export type UpdateChoreBody = Partial<Omit<CreateChoreBody, 'subtasks'>> & {
  /** True archives the chore, false restores it. */
  archived?: boolean;
};

export interface RotationBody {
  memberIds: string[];
  rule: RotationRule;
}

export interface CreateSubtaskBody {
  name: string;
  notes?: string | null;
  estimatedMinutes?: number | null;
}

export type UpdateSubtaskBody = Partial<CreateSubtaskBody>;

export interface SubtaskOrderBody {
  subtaskIds: string[];
}

export interface ChoreListQuery {
  /** A member ID, `me`, or `anyone`. */
  assignee?: string;
  areaId?: string;
  tagId?: string;
  projectId?: string;
  status?: ChoreStatus;
  repeatKind?: RepeatKind;
  /** Include archived chores. */
  archived?: boolean;
  sort?: ChoreSort;
  order?: 'asc' | 'desc';
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export interface CreateCompletionBody {
  /** Who did it. Defaults to the caller. More than one means done together. */
  doneBy?: string[];
  /** Defaults to today. Cannot be in the future. */
  doneOn?: ISODate;
  actualMinutes?: number | null;
  /**
   * The due date the caller believes it is checking off. When sent and it no
   * longer matches, the request is refused, so two people tapping Done at the
   * same moment record one completion, not two.
   */
  occurrenceDueOn?: ISODate | null;
}

/** What a check-off returns: the new completion and the chore as it now stands. */
export interface CompletionResultDto {
  completion: CompletionDto;
  chore: ChoreDto;
}

export interface UpdateCompletionBody {
  doneOn?: ISODate;
  actualMinutes?: number | null;
}

export interface SnoozeBody {
  until: ISODate;
}

export interface CompletionPage {
  items: CompletionDto[];
  /** Pass as `cursor` to fetch the next page. Null when there are no more. */
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface TodayViewDto {
  today: ISODate;
  /** Due today or overdue, and the caller's turn. */
  mine: ChoreDto[];
  /** Due today or overdue, and open to anyone. */
  anyone: ChoreDto[];
  /**
   * Due today or overdue, and the turn of a member who does not sign in, such
   * as a child. They cannot see a Today list of their own, so everyone sees these.
   */
  forOthers: ChoreDto[];
}

export interface AreaViewDto {
  /** Null groups the chores that have no area. */
  area: AreaDto | null;
  /** Average urgency of the area's chores, each capped at 1. */
  urgency: number | null;
  overdueCount: number;
  /** Most urgent first. */
  chores: ChoreDto[];
}

export interface TagViewDto {
  /** Null groups the chores that have no tag. */
  tag: TagDto | null;
  chores: ChoreDto[];
}

export interface CalendarFilters {
  /** `me`, `everyone`, or a member ID. */
  whose: string;
  showCompleted: boolean;
  showProjected: boolean;
  hideFrequencies: FrequencyClass[];
  timeframe: CalendarTimeframe;
  areaIds: string[];
  tagIds: string[];
  projectIds: string[];
  minMinutes: number | null;
}

export interface CalendarQuery extends Partial<CalendarFilters> {
  from: ISODate;
  to: ISODate;
}

export interface CalendarEntryDto {
  kind: CalendarEntryKind;
  date: ISODate;
  choreId: string;
  choreName: string;
  areaId: string | null;
  projectId: string | null;
  tagIds: string[];
  estimatedMinutes: number | null;
  frequency: FrequencyClass | null;
  assignmentKind: AssignmentKind;
  /** Whose turn it is, or who did it. Empty for an unassigned "anyone" chore. */
  memberIds: string[];
  /** `DUE` entries only. */
  status: ChoreStatus | null;
  /** `COMPLETED` entries only. */
  completionId: string | null;
}

export interface CalendarFeedDto {
  from: ISODate;
  to: ISODate;
  today: ISODate;
  entries: CalendarEntryDto[];
  /** True when there were more expected repeats than one request may return. */
  truncated: boolean;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface ReportTotals {
  /** Completions this member took part in. */
  choresDone: number;
  /** Their share of the estimated minutes. */
  estimatedMinutes: number;
  /** Their share of the actual minutes, using the estimate where none was entered. */
  actualMinutes: number;
  /** True when at least one figure in `actualMinutes` is an estimate standing in. */
  usesEstimate: boolean;
}

export interface ReportGroupRow extends ReportTotals {
  /** The area, tag, or chore ID. Null for "no area" or "no tag". */
  key: string | null;
  label: string;
}

export interface HistoryReportMember extends ReportTotals {
  memberId: string;
  groups: ReportGroupRow[];
}

export interface HistoryReportDto {
  from: ISODate;
  to: ISODate;
  groupBy: ReportGroup;
  members: HistoryReportMember[];
}

export interface WorkloadItem {
  choreId: string;
  choreName: string;
  date: ISODate;
  estimatedMinutes: number | null;
  overdue: boolean;
}

export interface WorkloadMember {
  memberId: string;
  count: number;
  totalMinutes: number;
  items: WorkloadItem[];
}

export interface WorkloadReportDto {
  from: ISODate;
  to: ISODate;
  days: number;
  members: WorkloadMember[];
  /** Chores open to anyone, listed separately. */
  anyone: { count: number; totalMinutes: number; items: WorkloadItem[] };
}

export interface SplitReportMember {
  memberId: string;
  minutes: number;
  /** Actual share of the household's minutes, 0 to 100. */
  sharePct: number;
  targetSharePct: number | null;
}

export interface SplitReportDto {
  from: ISODate;
  to: ISODate;
  totalMinutes: number;
  members: SplitReportMember[];
}

// ---------------------------------------------------------------------------
// Google Calendar
// ---------------------------------------------------------------------------

export interface GoogleConnectionDto {
  /** False when the server has no Google credentials configured. */
  available: boolean;
  connected: boolean;
  googleEmail: string | null;
  summaryEnabled: boolean;
  eventsEnabled: boolean;
  lastSyncAt: ISODateTime | null;
  lastSyncStatus: SyncStatus | null;
  lastSyncDetail: string | null;
  /** True while a sync is queued or running. */
  syncPending: boolean;
}

export interface UpdateGoogleConnectionBody {
  summaryEnabled?: boolean;
  eventsEnabled?: boolean;
}

// ---------------------------------------------------------------------------
// Assistant: chores described in words, read by an AI model
// ---------------------------------------------------------------------------

export interface AssistantStatusDto {
  /** False when the server has no AI provider configured. */
  available: boolean;
}

/** One turn of the conversation, as the person or the assistant wrote it. */
export interface AssistantMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

/** The changes a proposal may make to an existing chore. It never archives one. */
export type AssistantChanges = Omit<UpdateChoreBody, 'archived'>;

/** A check-off the assistant proposes. Every field is filled in, so the card shows it all. */
export interface AssistantCompletion {
  /** Who did it. More than one means done together. */
  doneBy: string[];
  doneOn: ISODate;
  actualMinutes: number | null;
}

/** A proposal still on screen and not yet saved, so the assistant can revise it. */
export type AssistantDraftInput =
  | ({ id: string; kind: 'create'; body: CreateChoreBody } & NewListNames)
  | ({ id: string; kind: 'update'; choreId: string; changes: AssistantChanges } & NewListNames)
  | { id: string; kind: 'complete'; choreId: string; body: AssistantCompletion };

/**
 * An area and tags a proposal would add to the household's lists, by name.
 * They are created when the proposal is saved, and the chore given them.
 */
export interface NewListNames {
  newAreaName?: string | null;
  newTagNames?: string[];
}

export interface AssistantRequestBody {
  /** The conversation so far, oldest first. The last message is the person's. */
  messages: AssistantMessageInput[];
  /** Proposals not yet saved or dismissed. */
  drafts?: AssistantDraftInput[];
  /** The chore the person has open, which "this" and "it" refer to. */
  focusChoreId?: string | null;
}

/**
 * One change the model proposed, already checked against the household. Nothing
 * is saved until the person applies it through the usual chore endpoints.
 */
export type AssistantProposalDto = (
  | {
      kind: 'create';
      /** Identifies the proposal in the conversation. Not stored anywhere. */
      id: string;
      /** The words this proposal came from. */
      heard: string;
      body: CreateChoreBody;
    }
  | {
      kind: 'update';
      id: string;
      heard: string;
      choreId: string;
      /** Only the fields that change. */
      changes: AssistantChanges;
      /** The chore as it is now, to show next to the change. */
      current: ChoreDetailDto;
    }
  | {
      /** Marks an existing chore done, through the usual check-off. */
      kind: 'complete';
      id: string;
      heard: string;
      choreId: string;
      body: AssistantCompletion;
      /** The chore as it is now: its turn, and the occurrence being checked off. */
      current: ChoreDetailDto;
    }
) & {
  /** The unsaved proposal this one revises, which it takes the place of. */
  replaces: string | null;
  /** A new area for the chore, created on saving. Never set with an areaId. */
  newAreaName: string | null;
  /** New tags for the chore, created on saving, beside any existing tagIds. */
  newTagNames: string[];
};

export interface AssistantReplyDto {
  /** What the assistant says, in a sentence or two. The proposals are shown after it. */
  reply: string;
  proposals: AssistantProposalDto[];
  /** Parts that could not be turned into a change, each as a short sentence. */
  notUnderstood: string[];
  /**
   * Up to three short things the person is likely to say next, in their own
   * voice ("I did it today"), offered as replies to send with one tap.
   */
  suggestions: string[];
}

// ---------------------------------------------------------------------------
// Feedback: suggestions, notes, and problem reports from members
// ---------------------------------------------------------------------------

/** A screen the person visited before reporting a problem. */
export interface FeedbackVisit {
  at: ISODateTime;
  path: string;
  /** The screen's title, such as "Vacuum the living room". */
  title: string | null;
}

/** An error the app showed before the person reported a problem. */
export interface FeedbackError {
  at: ISODateTime;
  path: string;
  message: string;
}

/** What a problem report carries, as the person chose to include it. */
export interface FeedbackContextBody {
  visits?: FeedbackVisit[];
  errors?: FeedbackError[];
  /** The window's size, such as "390×844". */
  screen?: string | null;
}

export interface FeedbackContextDto {
  visits: FeedbackVisit[];
  errors: FeedbackError[];
  screen: string | null;
  /** Added by the server: the app's version, and the browser it was sent from. */
  appVersion: string | null;
  browser: string | null;
}

export interface FeedbackDto {
  id: string;
  kind: FeedbackKind;
  text: string;
  status: FeedbackStatus;
  authorMemberId: string;
  authorName: string;
  reply: string | null;
  repliedByName: string | null;
  repliedAt: ISODateTime | null;
  /** Problem reports only. */
  context: FeedbackContextDto | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface CreateFeedbackBody {
  kind: FeedbackKind;
  text: string;
  /** Problem reports only; ignored for the others. */
  context?: FeedbackContextBody;
}

/** For an admin of the household, or the app's owner. */
export interface UpdateFeedbackBody {
  status?: FeedbackStatus;
  /** Empty or null removes the reply. */
  reply?: string | null;
}

export interface FeedbackSummaryDto {
  /** Feedback others added or changed since this member last opened the page. */
  unseen: number;
}

// ---------------------------------------------------------------------------
// Live updates
// ---------------------------------------------------------------------------

/** Sent to every connected client in a household after a change commits. */
export interface LiveChange {
  entity: LiveEntity;
  /**
   * The record that changed. For `completion` and `subtask` changes this is
   * the ID of the chore they belong to, which is what a client refetches.
   */
  id: string;
  action: LiveAction;
  at: ISODateTime;
}
