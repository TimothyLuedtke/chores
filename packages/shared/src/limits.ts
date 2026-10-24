/**
 * How much one household may hold. Far above what a home needs, and low
 * enough that one household cannot slow the app down for the others.
 */
export const LIMITS = {
  /** Active members, counting those who do not sign in. */
  members: 50,
  /** Chores that are not archived. */
  chores: 500,
  subtasksPerChore: 50,
  /** Away periods that have not ended yet. */
  awayPeriods: 200,
  /** Areas, tags, or presets: each list separately. */
  listItems: 200,
  /** Projects, archived ones included. */
  projects: 1000,
  stepsPerProject: 200,
  suppliesPerProject: 200,
  /** Entries in one project's log. */
  notesPerProject: 1000,
  /** Characters in a project's or step's notes, or in one log entry. */
  projectText: 10_000,
  /** Projects one project can be marked as related to. */
  relatedProjects: 50,
  /** Levels of projects inside projects, counting the top one. */
  projectDepth: 6,
  /** A timer still running after this many hours was forgotten: the server stops it there. */
  timerHours: 12,
  /** The longest one time entry can be. */
  timeEntryHours: 24,
  /** Characters in a time entry's note. */
  timeEntryNote: 500,
  /** Days of time entries one request may list. */
  timeEntryDays: 366,
  /** Entries one calendar request may return. */
  calendarEntries: 20_000,
  /** Characters in one message to the assistant: a few minutes of speech. */
  assistantText: 4000,
  /** Messages of a conversation sent with each request. The browser sends the latest. */
  assistantMessages: 30,
  /** Characters in all those messages together. */
  assistantConversation: 30_000,
  /** Unsaved proposals sent back with each request. */
  assistantDrafts: 50,
  /** Characters in one piece of feedback, or in a reply to it. */
  feedbackText: 5000,
  /** Screens, and errors, a problem report can carry. */
  feedbackTrail: 10,
} as const;
