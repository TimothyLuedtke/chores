/**
 * Enumerations shared by the API and the web app. Each is a readonly tuple
 * plus a union type, so both a runtime list and a compile-time type exist.
 * The string values match the enums in the Prisma schema.
 */

export const REPEAT_KINDS = [
  'INTERVAL',
  'WEEKDAYS',
  'DAY_OF_MONTH',
  'NTH_WEEKDAY',
  'AS_NEEDED',
  'ONE_TIME',
] as const;
export type RepeatKind = (typeof REPEAT_KINDS)[number];

export const INTERVAL_UNITS = ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];

export const RECURRENCE_BASES = ['COMPLETION_DATE', 'DUE_DATE'] as const;
export type RecurrenceBasis = (typeof RECURRENCE_BASES)[number];

export const ASSIGNMENT_KINDS = ['FIXED', 'ROTATING', 'ANYONE'] as const;
export type AssignmentKind = (typeof ASSIGNMENT_KINDS)[number];

export const ROTATION_RULES = ['IN_TURN', 'FEWEST_DONE'] as const;
export type RotationRule = (typeof ROTATION_RULES)[number];

export const MEMBER_ROLES = ['ADMIN', 'MEMBER'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const CHORE_STATUSES = [
  'UPCOMING',
  'DUE_TODAY',
  'OVERDUE',
  'PAUSED',
  'NO_DATE',
  'FINISHED',
] as const;
export type ChoreStatus = (typeof CHORE_STATUSES)[number];

/** How often a chore comes round, used by the calendar's frequency filter. */
export const FREQUENCY_CLASSES = ['DAILY', 'WEEKLY', 'MONTHLY', 'RARELY', 'ONE_TIME'] as const;
export type FrequencyClass = (typeof FREQUENCY_CLASSES)[number];

export const INVITE_KINDS = ['HOUSEHOLD', 'SIGNUP', 'PASSWORD_RESET'] as const;
export type InviteKind = (typeof INVITE_KINDS)[number];

export const SYNC_STATUSES = ['OK', 'ERROR'] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const LIVE_ENTITIES = [
  'chore',
  'completion',
  'subtask',
  'member',
  'away',
  'list',
  'household',
  'feedback',
  'project',
  'timer',
] as const;
export type LiveEntity = (typeof LIVE_ENTITIES)[number];

/** Before, during, and after. */
export const PROJECT_STATUSES = ['PLANNED', 'IN_PROGRESS', 'DONE'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Whether time came from a timer or was entered by hand. */
export const TIME_ENTRY_SOURCES = ['TIMER', 'MANUAL'] as const;
export type TimeEntrySource = (typeof TIME_ENTRY_SOURCES)[number];

/** What the assistant talks about: the household's chores, or its projects. */
export const ASSISTANT_SCOPES = ['chores', 'projects'] as const;
export type AssistantScope = (typeof ASSISTANT_SCOPES)[number];

export const LIVE_ACTIONS = ['created', 'updated', 'deleted'] as const;
export type LiveAction = (typeof LIVE_ACTIONS)[number];

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_SIGNED_IN',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const CHORE_SORTS = [
  'due',
  'urgency',
  'person',
  'area',
  'minutes',
  'lastDone',
  'name',
] as const;
export type ChoreSort = (typeof CHORE_SORTS)[number];

/**
 * How a report breaks time down. "chore" is what was done: a chore, or a
 * project's step. "day", "week", and "month" show time over the period.
 */
export const REPORT_GROUPS = ['area', 'tag', 'chore', 'project', 'day', 'week', 'month'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

/** Which time a report counts: checked-off chores, tracked project time, or both. */
export const REPORT_SOURCES = ['all', 'chores', 'projects'] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];

export const CALENDAR_ENTRY_KINDS = ['DUE', 'COMPLETED', 'PROJECTED'] as const;
export type CalendarEntryKind = (typeof CALENDAR_ENTRY_KINDS)[number];

export const CALENDAR_TIMEFRAMES = ['ALL', 'NEXT_7', 'NEXT_30', 'OVERDUE'] as const;
export type CalendarTimeframe = (typeof CALENDAR_TIMEFRAMES)[number];

/** Which app feedback is about. Each app's Feedback page lists only its own. */
export const FEEDBACK_APPS = ['CHORES', 'PROJECTS'] as const;
export type FeedbackApp = (typeof FEEDBACK_APPS)[number];

export const FEEDBACK_KINDS = ['SUGGESTION', 'PROBLEM', 'NOTE'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Open while NEW or PLANNED; DONE and WONT_DO close it. */
export const FEEDBACK_STATUSES = ['NEW', 'PLANNED', 'DONE', 'WONT_DO'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];
