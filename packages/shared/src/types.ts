import type {
  AssignmentKind,
  AssistantScope,
  CalendarEntryKind,
  CalendarTimeframe,
  ChoreSort,
  ChoreStatus,
  ErrorCode,
  FeedbackApp,
  FeedbackKind,
  FeedbackStatus,
  FrequencyClass,
  IntervalUnit,
  InviteKind,
  LiveAction,
  LiveEntity,
  MemberRole,
  ProjectStatus,
  RecurrenceBasis,
  RepeatKind,
  ReportGroup,
  ReportSource,
  RotationRule,
  SyncStatus,
  TimeEntrySource,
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
  /** Where each app is served, so each can link to the other. Null when Projects has no address. */
  apps: { chores: string; projects: string | null };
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

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

/** A project as the list shows it. Planned minutes and progress come from its steps. */
export interface ProjectDto {
  id: string;
  name: string;
  status: ProjectStatus;
  areaId: string | null;
  tagIds: string[];
  /** Who is involved in it, including everyone involved in one of its steps. */
  memberIds: string[];
  /** The project this is part of. */
  parentProjectId: string | null;
  /** The step of the parent project that this project fills in, if any. */
  parentStepId: string | null;
  startedOn: ISODate | null;
  finishedOn: ISODate | null;
  targetOn: ISODate | null;
  archivedAt: ISODateTime | null;
  /** A template, copied to start projects. Never timed or reported. */
  isTemplate: boolean;
  createdAt: ISODateTime;
  stepCount: number;
  stepsDone: number;
  /** Its own steps' estimates added up. Null when no step has one. */
  plannedMinutes: number | null;
  /** Time tracked on this project itself, running timers counted up to now. */
  trackedMinutes: number;
  /** Time tracked on this project and every project inside it. */
  totalTrackedMinutes: number;
}

export interface ProjectStepDto {
  id: string;
  projectId: string;
  name: string;
  notes: string | null;
  estimatedMinutes: number | null;
  position: number;
  /** Its own area. Null means it counts under the project's. */
  areaId: string | null;
  /** Its own tags. Empty means it counts under the project's. */
  tagIds: string[];
  /** Who is involved in this step. Empty means nobody has been named. */
  memberIds: string[];
  /** The day it is planned for. */
  plannedOn: ISODate | null;
  done: boolean;
  doneAt: ISODateTime | null;
  doneByMemberId: string | null;
  /** The child project this step is, if it has become one. */
  subProjectId: string | null;
  /** Time tracked on this step. A child project's time is on the child. */
  trackedMinutes: number;
}

/** What a search hit is: the project itself, one of its steps or supplies, or a log entry. */
export type ProjectSearchKind = 'project' | 'step' | 'supply' | 'note';

/** One place a search matched, in a project of the household. */
export interface ProjectSearchHitDto {
  kind: ProjectSearchKind;
  /** The step, supply, or log entry; the project's own ID for a project hit. */
  id: string;
  projectId: string;
  projectName: string;
  projectArchived: boolean;
  projectTemplate: boolean;
  /** What matched: a name, notes, where to get a supply, or a log entry's text. */
  field: 'name' | 'notes' | 'store' | 'text';
  /** The step's or supply's name; null for a project or a log entry. */
  title: string | null;
  /** A log entry's date. */
  createdAt: ISODateTime | null;
  /** The matching text, cut down around the first match. */
  snippet: string;
}

export interface ProjectSearchQuery {
  q: string;
}

/** A supply not yet got, from a project still under way. */
export interface ToBuyDto {
  supply: ProjectSupplyDto;
  projectName: string;
  /** The step that needs it, if any. */
  stepName: string | null;
}

/** A step that is late or coming up soon, from any active project. */
export interface ComingUpStepDto {
  step: ProjectStepDto;
  projectName: string;
}

export interface ProjectSupplyDto {
  id: string;
  projectId: string;
  stepId: string | null;
  name: string;
  quantity: string | null;
  store: string | null;
  notes: string | null;
  costCents: number | null;
  position: number;
  have: boolean;
  haveAt: ISODateTime | null;
}

/** One dated entry in a project's log. */
export interface ProjectNoteDto {
  id: string;
  projectId: string;
  stepId: string | null;
  authorMemberId: string;
  text: string;
  createdAt: ISODateTime;
  editedAt: ISODateTime | null;
}

export interface ProjectDetailDto extends ProjectDto {
  notes: string | null;
  steps: ProjectStepDto[];
  supplies: ProjectSupplyDto[];
  /** Newest first. */
  log: ProjectNoteDto[];
  /** "See also": related projects, which do not add up into each other. */
  relatedProjectIds: string[];
  /** Chores that belong to this project. */
  chores: { id: string; name: string; archived: boolean }[];
}

export interface ProjectStepInput {
  name: string;
  notes?: string | null;
  estimatedMinutes?: number | null;
  areaId?: string | null;
  tagIds?: string[];
  /** Who is involved. They are added to the project's people too. */
  memberIds?: string[];
  plannedOn?: ISODate | null;
}

export interface ProjectSupplyInput {
  name: string;
  quantity?: string | null;
  /** Where to get it: a store's name, or a link. */
  store?: string | null;
  notes?: string | null;
  costCents?: number | null;
}

export interface CreateProjectBody {
  name: string;
  notes?: string | null;
  status?: ProjectStatus;
  areaId?: string | null;
  tagIds?: string[];
  /** Who is involved. Anyone on a step stays on the project. */
  memberIds?: string[];
  parentProjectId?: string | null;
  startedOn?: ISODate | null;
  finishedOn?: ISODate | null;
  targetOn?: ISODate | null;
  steps?: ProjectStepInput[];
  supplies?: ProjectSupplyInput[];
}

/** A step as the project's edit form saves it: an existing one by its id, or a new one. */
export interface ProjectStepEdit {
  id?: string;
  name: string;
  /** Left out, an existing step keeps its estimate. */
  estimatedMinutes?: number | null;
  /** Left out, an existing step keeps its date. */
  plannedOn?: ISODate | null;
}

export type UpdateProjectBody = Partial<Omit<CreateProjectBody, 'steps' | 'supplies'>> & {
  /** True archives the project, false restores it. */
  archived?: boolean;
  /**
   * The steps in their new order, changed and new ones alike. A step left out
   * of the list and not removed (one someone added meanwhile) is kept, after
   * these.
   */
  steps?: ProjectStepEdit[];
  /** Steps to delete. Their time, supplies, and log entries stay with the project. */
  removeStepIds?: string[];
};

export type CreateProjectStepBody = ProjectStepInput;

export type UpdateProjectStepBody = Partial<ProjectStepInput> & {
  done?: boolean;
  /** A child of this step's project, or one with no parent yet, which becomes one. */
  subProjectId?: string | null;
};

/** Copies a project, with its steps and supplies, as a project or a template. */
export interface CopyProjectBody {
  /** Defaults to "… (copy)", or the same name when a template becomes a project or back. */
  name?: string;
  /**
   * The day the copy starts. Its step days and target date move by the same
   * amount. Without one, a project copy has no days; a template keeps them.
   */
  startOn?: ISODate | null;
  /** Copy the projects inside it too. Defaults to true. */
  includeParts?: boolean;
  /** Make the copy a template. Defaults to false. */
  asTemplate?: boolean;
}

export interface ProjectStepOrderBody {
  stepIds: string[];
}

export type CreateProjectSupplyBody = ProjectSupplyInput & { stepId?: string | null };

export type UpdateProjectSupplyBody = Partial<CreateProjectSupplyBody> & { have?: boolean };

export interface CreateProjectNoteBody {
  text: string;
  stepId?: string | null;
}

export interface UpdateProjectNoteBody {
  text: string;
}

export interface ProjectRelatedBody {
  projectIds: string[];
}

// ---------------------------------------------------------------------------
// Time tracking
// ---------------------------------------------------------------------------

/** Time one person spent on a project. A running timer has no end yet. */
export interface TimeEntryDto {
  id: string;
  projectId: string;
  stepId: string | null;
  stepName: string | null;
  memberId: string;
  startedAt: ISODateTime;
  endedAt: ISODateTime | null;
  running: boolean;
  /** Up to now for a running timer. */
  minutes: number;
  source: TimeEntrySource;
  note: string | null;
  /** The server stopped it after it was left running; the time is probably wrong. */
  needsReview: boolean;
  editedAt: ISODateTime | null;
  createdAt: ISODateTime;
}

/** The household's running timers, with the server's time to count up from. */
export interface TimersDto {
  now: ISODateTime;
  running: TimeEntryDto[];
}

export interface StartTimerBody {
  projectId: string;
  stepId?: string | null;
  note?: string | null;
}

/** What starting a timer did, including the timer it stopped, if any. */
export interface StartTimerDto {
  started: TimeEntryDto;
  stopped: TimeEntryDto | null;
}

export interface StopTimerBody {
  /** When work actually stopped, if not now. */
  endedAt?: ISODateTime;
}

export interface CreateTimeEntryBody {
  projectId: string;
  stepId?: string | null;
  /** Someone else in the household. Defaults to whoever is signed in. */
  memberId?: string;
  startedAt: ISODateTime;
  endedAt: ISODateTime;
  note?: string | null;
}

export interface UpdateTimeEntryBody {
  projectId?: string;
  stepId?: string | null;
  startedAt?: ISODateTime;
  /** Setting an end on a running timer stops it. */
  endedAt?: ISODateTime;
  note?: string | null;
}

/**
 * How to share one stretch of time between a project's steps, in order. The
 * stretch becomes one entry per part, back to back; minutes not given to a
 * step stay on the project as a whole, at the end.
 */
export interface SplitTimeEntryBody {
  parts: { stepId: string | null; minutes: number }[];
}

export interface TimeEntryQuery {
  from: ISODate;
  to: ISODate;
  projectId?: string;
  memberId?: string;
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
  /** Chores, project steps planned for a day, or both. */
  source: ReportSource;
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

/** A project step planned for a day, as the calendar shows it. */
export interface CalendarStepDto {
  stepId: string;
  stepName: string;
  projectId: string;
  projectName: string;
  /** The day it is planned for. */
  date: ISODate;
  done: boolean;
  /** Who is on it. Empty means nobody is named, so it shows for everyone. */
  memberIds: string[];
  /** Its own area and tags, or its project's when it has none. */
  areaId: string | null;
  tagIds: string[];
  estimatedMinutes: number | null;
}

export interface CalendarFeedDto {
  from: ISODate;
  to: ISODate;
  today: ISODate;
  entries: CalendarEntryDto[];
  /** Project steps planned for days in the range, unless the filters ask for chores only. */
  steps: CalendarStepDto[];
  /** True when there were more expected repeats than one request may return. */
  truncated: boolean;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface ReportTotals {
  /** Completions this member took part in. */
  choresDone: number;
  /** Project time entries this member logged. */
  timeEntries: number;
  /** Their share of chores' estimated minutes. Project time has no estimate here. */
  estimatedMinutes: number;
  /**
   * Minutes spent: their share of chores' actual minutes, using the estimate
   * where none was entered, plus their tracked project time.
   */
  actualMinutes: number;
  /** The part of `actualMinutes` from chores. */
  choreMinutes: number;
  /** The part of `actualMinutes` from projects. */
  projectMinutes: number;
  /** True when at least one figure in `actualMinutes` is an estimate standing in. */
  usesEstimate: boolean;
}

export interface ReportGroupRow extends ReportTotals {
  /**
   * The area, tag, chore, step, or project ID, or the first day of a day,
   * week, or month. Null for "no area", "no tag", or "no project".
   */
  key: string | null;
  label: string;
}

/** What a report was narrowed to. Empty lists mean everything. */
export interface ReportFilters {
  source: ReportSource;
  memberIds: string[];
  areaIds: string[];
  tagIds: string[];
  /** A project counts with everything inside it. */
  projectIds: string[];
}

export interface ReportQuery {
  from: ISODate;
  to: ISODate;
  groupBy?: ReportGroup;
  source?: ReportSource;
  members?: string[];
  areas?: string[];
  tags?: string[];
  projects?: string[];
  /** For "week": the day weeks start on, 1 Monday to 7 Sunday. */
  weekStart?: number;
}

export interface HistoryReportMember extends ReportTotals {
  memberId: string;
  groups: ReportGroupRow[];
}

export interface HistoryReportDto {
  from: ISODate;
  to: ISODate;
  groupBy: ReportGroup;
  filters: ReportFilters;
  members: HistoryReportMember[];
  /** Everyone together, each minute counted once. */
  total: ReportTotals;
  /**
   * True when one piece of time can sit in several groups, as with a chore
   * that has two tags, so the groups can add up to more than the total.
   */
  overlapping: boolean;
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
  /** Chores by default: a fair share of housework, not of every project. */
  source: ReportSource;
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

/** A change to one of a project's steps. Only the fields given change. */
export interface ProjectStepChange {
  stepId: string;
  name?: string;
  notes?: string | null;
  estimatedMinutes?: number | null;
  done?: boolean;
}

/** Everything one proposal would change about an existing project. */
export interface ProjectUpdates {
  /** The project's own fields that change. */
  changes: Pick<
    UpdateProjectBody,
    'name' | 'notes' | 'status' | 'areaId' | 'tagIds' | 'parentProjectId' | 'targetOn'
  >;
  /** New steps, added after the existing ones, in order. */
  addSteps: ProjectStepInput[];
  stepChanges: ProjectStepChange[];
  addSupplies: ProjectSupplyInput[];
  /** An entry for the project's log. */
  logNote: string | null;
}

/** A proposal still on screen and not yet saved, so the assistant can revise it. */
export type AssistantDraftInput =
  | ({ id: string; kind: 'create'; body: CreateChoreBody } & NewListNames)
  | ({ id: string; kind: 'update'; choreId: string; changes: AssistantChanges } & NewListNames)
  | { id: string; kind: 'complete'; choreId: string; body: AssistantCompletion }
  | ({ id: string; kind: 'create_project'; body: CreateProjectBody } & NewListNames)
  | ({
      id: string;
      kind: 'update_project';
      projectId: string;
      updates: ProjectUpdates;
    } & NewListNames)
  | { id: string; kind: 'log_time'; projectId: string; body: CreateTimeEntryBody };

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
  /** Chores unless said: Projects screens talk about projects. */
  scope?: AssistantScope;
  /** In the projects scope, the project the person has open. */
  focusProjectId?: string | null;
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
  | {
      kind: 'create_project';
      id: string;
      heard: string;
      body: CreateProjectBody;
    }
  | {
      kind: 'update_project';
      id: string;
      heard: string;
      projectId: string;
      updates: ProjectUpdates;
      /** The project as it is now, to show beside the changes. */
      current: ProjectDetailDto;
    }
  | {
      /** Time spent on a project, saved as a time entry. */
      kind: 'log_time';
      id: string;
      heard: string;
      projectId: string;
      projectName: string;
      stepName: string | null;
      body: CreateTimeEntryBody;
      /** True when no time of day was said, so the start and end are a guess to check. */
      timeGuessed: boolean;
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
  app: FeedbackApp;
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
  /** The app it is sent from. Chores when left out, as before Projects had its own. */
  app?: FeedbackApp;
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

/** Which app's feedback to list, count, or mark seen. Chores when left out. */
export interface FeedbackAppQuery {
  app?: FeedbackApp;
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
