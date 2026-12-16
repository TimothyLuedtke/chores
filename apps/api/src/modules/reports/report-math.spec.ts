import type { ReportFilters, ReportGroup } from '@chores/shared';
import {
  bucketOf,
  buildHistory,
  buildSplit,
  filterFigures,
  projectGroupOf,
  shareOf,
  type WorkFigures,
} from './report-math.js';

function completion(
  overrides: Partial<WorkFigures> & { choreId?: string; choreName?: string },
): WorkFigures {
  const { choreId = 'c1', choreName = 'Vacuum', ...rest } = overrides;
  return {
    source: 'chore',
    date: '2026-10-05',
    itemKey: choreId,
    itemLabel: choreName,
    areaId: 'kitchen',
    tagIds: ['vacuum'],
    projectId: null,
    estimatedMinutes: 20,
    actualMinutes: null,
    participantIds: ['tim'],
    ...rest,
  };
}

/** Time tracked on a project, by one person. */
function tracked(minutes: number, overrides: Partial<WorkFigures> = {}): WorkFigures {
  return {
    source: 'project',
    date: '2026-10-05',
    itemKey: 'step-rack',
    itemLabel: 'Homelab: Wire the rack',
    areaId: null,
    tagIds: [],
    projectId: 'homelab',
    estimatedMinutes: null,
    actualMinutes: minutes,
    participantIds: ['tim'],
    ...overrides,
  };
}

// homelab ─ chores ─ projects; garden on its own.
const PROJECTS = new Map([
  ['homelab', { name: 'Homelab', parentProjectId: null }],
  ['chores', { name: 'Chores app', parentProjectId: 'homelab' }],
  ['projects', { name: 'Projects', parentProjectId: 'chores' }],
  ['garden', { name: 'Garden', parentProjectId: null }],
]);

const labels = {
  areas: new Map([
    ['kitchen', 'Kitchen'],
    ['bath', 'Bathroom'],
  ]),
  tags: new Map([
    ['vacuum', 'vacuum'],
    ['dust', 'dust'],
  ]),
  projects: PROJECTS,
};

const by = (groupBy: ReportGroup, projectRoot: string | null = null) => ({
  groupBy,
  labels,
  projectRoot,
  weekStart: 1,
});

const ALL: ReportFilters = {
  source: 'all',
  memberIds: [],
  areaIds: [],
  tagIds: [],
  projectIds: [],
};

describe('report maths', () => {
  it('uses the estimate where no actual time was entered, and says so', () => {
    expect(shareOf(completion({}))).toEqual({ estimated: 20, actual: 20, usesEstimate: true });
    expect(shareOf(completion({ actualMinutes: 35 }))).toEqual({
      estimated: 20,
      actual: 35,
      usesEstimate: false,
    });
    expect(shareOf(completion({ estimatedMinutes: null }))).toEqual({
      estimated: 0,
      actual: 0,
      usesEstimate: true,
    });
  });

  it('splits both figures evenly among those who did it together', () => {
    const share = shareOf(
      completion({
        estimatedMinutes: 30,
        actualMinutes: 45,
        participantIds: ['tim', 'timberly', 'sam'],
      }),
    );
    expect(share).toEqual({ estimated: 10, actual: 15, usesEstimate: false });
  });

  it('adds up each member, including members who did nothing', () => {
    const history = buildHistory(
      [
        completion({}),
        completion({ actualMinutes: 30 }),
        completion({ estimatedMinutes: 15, participantIds: ['tim', 'timberly'] }),
      ],
      ['tim', 'timberly', 'sam'],
      by('chore'),
    );
    const byId = Object.fromEntries(history.members.map((m) => [m.memberId, m]));
    expect(byId.tim).toMatchObject({
      choresDone: 3,
      estimatedMinutes: 47.5,
      actualMinutes: 57.5,
      usesEstimate: true,
    });
    expect(byId.timberly).toMatchObject({
      choresDone: 1,
      estimatedMinutes: 7.5,
      actualMinutes: 7.5,
    });
    expect(byId.sam).toMatchObject({
      choresDone: 0,
      estimatedMinutes: 0,
      actualMinutes: 0,
      groups: [],
    });
  });

  it('marks a group as fully measured only when every completion has an actual time', () => {
    const history = buildHistory(
      [
        completion({ choreId: 'a', choreName: 'A', actualMinutes: 10 }),
        completion({ choreId: 'b', choreName: 'B' }),
      ],
      ['tim'],
      by('chore'),
    );
    const groups = Object.fromEntries((history.members[0]?.groups ?? []).map((g) => [g.label, g]));
    expect(groups.A?.usesEstimate).toBe(false);
    expect(groups.B?.usesEstimate).toBe(true);
    expect(history.members[0]?.usesEstimate).toBe(true);
  });

  it('groups by area, with a "No area" group', () => {
    const history = buildHistory(
      [
        completion({}),
        completion({ areaId: 'bath' }),
        completion({ areaId: null }),
        completion({ areaId: 'gone' }),
      ],
      ['tim'],
      by('area'),
    );
    const groups = history.members[0]?.groups ?? [];
    expect(groups.map((g) => [g.label, g.choresDone])).toEqual([
      ['No area', 2],
      ['Bathroom', 1],
      ['Kitchen', 1],
    ]);
    expect(groups.find((g) => g.label === 'No area')?.key).toBeNull();
  });

  it('groups by tag, counting a chore under each of its tags', () => {
    const history = buildHistory(
      [completion({ tagIds: ['vacuum', 'dust'] }), completion({ tagIds: [] })],
      ['tim'],
      by('tag'),
    );
    const groups = history.members[0]?.groups ?? [];
    expect(groups.map((g) => g.label).sort()).toEqual(['No tag', 'dust', 'vacuum']);
    // The member's own total counts the chore once, and the report says groups overlap.
    expect(history.members[0]?.choresDone).toBe(2);
    expect(history.members[0]?.estimatedMinutes).toBe(40);
    expect(history.overlapping).toBe(true);
    expect(buildHistory([completion({})], ['tim'], by('tag')).overlapping).toBe(false);
  });

  it('adds tracked project time beside chores, with no estimate standing in', () => {
    const history = buildHistory(
      [
        completion({ actualMinutes: 30 }),
        tracked(90),
        tracked(45, { participantIds: ['timberly'] }),
      ],
      ['tim', 'timberly'],
      by('chore'),
    );
    const byId = Object.fromEntries(history.members.map((m) => [m.memberId, m]));
    expect(byId.tim).toMatchObject({
      choresDone: 1,
      timeEntries: 1,
      estimatedMinutes: 20,
      actualMinutes: 120,
      choreMinutes: 30,
      projectMinutes: 90,
      usesEstimate: false,
    });
    expect(byId.tim?.groups.map((g) => g.label)).toEqual(['Homelab: Wire the rack', 'Vacuum']);
    expect(history.total).toMatchObject({ actualMinutes: 165, projectMinutes: 135 });
  });

  it('counts each minute once in the household total, even when done together', () => {
    const history = buildHistory(
      [completion({ estimatedMinutes: 60, participantIds: ['tim', 'timberly'] })],
      ['tim', 'timberly'],
      by('tag'),
    );
    expect(history.total).toMatchObject({ choresDone: 1, actualMinutes: 60 });
    // Narrowed to Tim, only his half counts.
    const tims = buildHistory(
      [completion({ estimatedMinutes: 60, participantIds: ['tim', 'timberly'] })],
      ['tim', 'timberly'],
      by('tag'),
      new Set(['tim']),
    );
    expect(tims.members.map((m) => m.memberId)).toEqual(['tim']);
    expect(tims.total).toMatchObject({ choresDone: 1, actualMinutes: 30 });
  });

  it('filters by source, person, area, tag, and project with the projects inside it', () => {
    const figures = [
      completion({ choreId: 'vacuum' }),
      completion({ choreId: 'garage', projectId: 'chores', areaId: 'bath', tagIds: ['dust'] }),
      tracked(60, { itemKey: 'deep', projectId: 'projects' }),
      tracked(30, { itemKey: 'dig', projectId: 'garden', participantIds: ['timberly'] }),
    ];
    const keys = (filters: Partial<ReportFilters>) =>
      filterFigures(figures, { ...ALL, ...filters }, PROJECTS).map((f) => f.itemKey);
    expect(keys({})).toEqual(['vacuum', 'garage', 'deep', 'dig']);
    expect(keys({ source: 'chores' })).toEqual(['vacuum', 'garage']);
    expect(keys({ source: 'projects' })).toEqual(['deep', 'dig']);
    expect(keys({ memberIds: ['timberly'] })).toEqual(['dig']);
    expect(keys({ areaIds: ['bath'] })).toEqual(['garage']);
    expect(keys({ tagIds: ['dust', 'nope'] })).toEqual(['garage']);
    // A project counts with everything inside it, chores in it included.
    expect(keys({ projectIds: ['homelab'] })).toEqual(['garage', 'deep']);
    expect(keys({ projectIds: ['projects'] })).toEqual(['deep']);
    expect(keys({ projectIds: ['homelab'], source: 'projects' })).toEqual(['deep']);
  });

  it('puts project time under one project only: the top, or the part of the chosen one', () => {
    expect(projectGroupOf(null, PROJECTS, null)).toEqual({ key: null, label: 'No project' });
    expect(projectGroupOf('projects', PROJECTS, null)).toEqual({
      key: 'homelab',
      label: 'Homelab',
    });
    expect(projectGroupOf('projects', PROJECTS, 'homelab')).toEqual({
      key: 'chores',
      label: 'Chores app',
    });
    // The chosen project's own time is its own group.
    expect(projectGroupOf('homelab', PROJECTS, 'homelab')).toEqual({
      key: 'homelab',
      label: 'Homelab',
    });
    const history = buildHistory(
      [tracked(60, { projectId: 'projects' }), tracked(30, { projectId: 'homelab' })],
      ['tim'],
      by('project'),
    );
    expect(history.members[0]?.groups.map((g) => [g.label, g.actualMinutes])).toEqual([
      ['Homelab', 90],
    ]);
    expect(history.overlapping).toBe(false);
  });

  it('groups by day, week, or month, in date order', () => {
    // Thursday October 8, 2026.
    expect(bucketOf('2026-10-08', 'day', 1)).toBe('2026-10-08');
    expect(bucketOf('2026-10-08', 'week', 1)).toBe('2026-10-05');
    expect(bucketOf('2026-10-08', 'week', 7)).toBe('2026-10-04');
    expect(bucketOf('2026-10-04', 'week', 1)).toBe('2026-09-28');
    expect(bucketOf('2026-10-08', 'month', 1)).toBe('2026-10-01');
    const history = buildHistory(
      [tracked(10, { date: '2026-10-20' }), completion({ date: '2026-10-02' })],
      ['tim'],
      by('week'),
    );
    expect(history.members[0]?.groups.map((g) => [g.key, g.actualMinutes])).toEqual([
      ['2026-09-28', 20],
      ['2026-10-19', 10],
    ]);
  });

  it('works out each share of the total beside its target', () => {
    const split = buildSplit(
      [
        completion({ estimatedMinutes: 60 }),
        completion({ estimatedMinutes: 30, participantIds: ['timberly'] }),
        completion({ estimatedMinutes: 30, participantIds: ['tim', 'timberly'] }),
      ],
      [
        { id: 'tim', targetSharePct: 50 },
        { id: 'timberly', targetSharePct: 50 },
      ],
    );
    expect(split.totalMinutes).toBe(120);
    expect(split.members).toEqual([
      { memberId: 'tim', minutes: 75, sharePct: 62.5, targetSharePct: 50 },
      { memberId: 'timberly', minutes: 45, sharePct: 37.5, targetSharePct: 50 },
    ]);
  });

  it('reports zero shares when nothing was done', () => {
    const split = buildSplit([], [{ id: 'tim', targetSharePct: null }]);
    expect(split).toEqual({
      totalMinutes: 0,
      members: [{ memberId: 'tim', minutes: 0, sharePct: 0, targetSharePct: null }],
    });
  });
});
