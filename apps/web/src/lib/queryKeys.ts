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
  projects: ['projects'] as const,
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
    history: (from: string, to: string, groupBy: string) =>
      ['reports', 'history', from, to, groupBy] as const,
    split: (from: string, to: string) => ['reports', 'split', from, to] as const,
    workload: (days: number) => ['reports', 'workload', days] as const,
  },
  google: ['google'] as const,
  assistant: ['assistant'] as const,
  feedback: {
    all: ['feedback'] as const,
    list: (everyone: boolean) => ['feedback', 'list', everyone] as const,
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
};
