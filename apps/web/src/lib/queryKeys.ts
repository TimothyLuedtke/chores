import type { LiveEntity } from '@chores/shared';

/** Every query key in one place, so invalidation never misses a spelling. */
export const qk = {
  me: ['me'] as const,
  household: ['household'] as const,
  members: ['members'] as const,
  away: ['away'] as const,
  invite: ['invite'] as const,
  areas: ['areas'] as const,
  tags: ['tags'] as const,
  presets: ['presets'] as const,
  /** The list. A project's own page is under the same prefix, so both refresh together. */
  projects: ['projects'] as const,
  projectDetail: (id: string) => ['projects', 'detail', id] as const,
  /** Late and soon steps across projects. Under the same prefix, so it refreshes with them. */
  projectsComingUp: ['projects', 'coming-up'] as const,
  /** Supplies still to get across projects, refreshed with them. */
  projectsToBuy: ['projects', 'to-buy'] as const,
  timers: ['timers'] as const,
  timeEntries: ['time-entries'] as const,
  timeEntryList: (query: Record<string, unknown>) => ['time-entries', query] as const,
  starterChores: ['starter-chores'] as const,
  chores: {
    all: ['chores'] as const,
    list: (query: Record<string, unknown> = {}) => ['chores', 'list', query] as const,
    detail: (id: string) => ['chores', 'detail', id] as const,
    completions: (id: string) => ['chores', 'completions', id] as const,
  },
  views: {
    all: ['views'] as const,
    today: ['views', 'today'] as const,
    areas: ['views', 'areas'] as const,
    tags: (days: number) => ['views', 'tags', days] as const,
    asNeeded: ['views', 'as-needed'] as const,
  },
  calendar: {
    all: ['calendar'] as const,
    feed: (params: Record<string, unknown>) => ['calendar', 'feed', params] as const,
    filter: ['calendar-filter'] as const,
  },
  reports: {
    all: ['reports'] as const,
    history: (query: Record<string, unknown>) => ['reports', 'history', query] as const,
    split: (query: Record<string, unknown>) => ['reports', 'split', query] as const,
    workload: (days: number) => ['reports', 'workload', days] as const,
  },
  google: ['google'] as const,
  assistant: ['assistant'] as const,
  feedback: {
    all: ['feedback'] as const,
    list: ['feedback', 'list'] as const,
    summary: ['feedback', 'summary'] as const,
  },
};

type Key = readonly unknown[];

/**
 * What to refetch when a live event says something changed. The event carries
 * no data: the client refetches through REST, so permissions stay in one place.
 */
export const LIVE_INVALIDATIONS: Record<LiveEntity, Key[]> = {
  chore: [qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all],
  completion: [qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all],
  // A part's minutes change its chore's time, which the calendar and reports show.
  subtask: [qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all],
  // Removing a member also replaces the household's join link.
  member: [
    qk.members,
    qk.me,
    qk.invite,
    qk.reports.all,
    qk.chores.all,
    qk.views.all,
    qk.calendar.all,
  ],
  away: [qk.away, qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all],
  // Reports and the calendar carry area, tag, and project names and filters.
  list: [
    qk.areas,
    qk.tags,
    qk.presets,
    qk.projects,
    qk.chores.all,
    qk.views.all,
    qk.calendar.all,
    qk.reports.all,
  ],
  household: [],
  feedback: [qk.feedback.all],
  // A project's name shows on its chores, and the chore list and calendar filter by it.
  project: [qk.projects, qk.chores.all, qk.calendar.all, qk.reports.all],
  timer: [qk.timers, qk.timeEntries, qk.projects, qk.reports.all],
};
