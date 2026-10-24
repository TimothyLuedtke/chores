import {
  dayMover,
  datesForStatus,
  linkPair,
  parentProblem,
  plannedMinutes,
  type ProjectNode,
} from './project-rules.js';

// homelab ─┬─ chores ─── projects
//          └─ network
// garden (on its own)
const TREE: ProjectNode[] = [
  { id: 'homelab', parentProjectId: null },
  { id: 'chores', parentProjectId: 'homelab' },
  { id: 'projects', parentProjectId: 'chores' },
  { id: 'network', parentProjectId: 'homelab' },
  { id: 'garden', parentProjectId: null },
];

describe('project tree rules', () => {
  it('a project can go inside another, or move to another branch', () => {
    expect(parentProblem(TREE, 'garden', 'homelab', 6)).toBeNull();
    expect(parentProblem(TREE, 'projects', 'network', 6)).toBeNull();
    expect(parentProblem(TREE, null, 'projects', 6)).toBeNull();
  });

  it('refuses to put a project inside itself or one of its own parts', () => {
    expect(parentProblem(TREE, 'homelab', 'homelab', 6)).toBe('loop');
    expect(parentProblem(TREE, 'homelab', 'chores', 6)).toBe('loop');
    expect(parentProblem(TREE, 'homelab', 'projects', 6)).toBe('loop');
    expect(parentProblem(TREE, 'chores', 'projects', 6)).toBe('loop');
  });

  it('counts the levels above the new parent and below the project being moved', () => {
    // homelab > chores > projects is three levels; a fourth under it fits in four.
    expect(parentProblem(TREE, null, 'projects', 4)).toBeNull();
    expect(parentProblem(TREE, null, 'projects', 3)).toBe('too-deep');
    // Moving chores (two levels with its part) under network makes four.
    expect(parentProblem(TREE, 'chores', 'network', 4)).toBeNull();
    expect(parentProblem(TREE, 'chores', 'network', 3)).toBe('too-deep');
    // Moving homelab (three levels) under garden makes four.
    expect(parentProblem(TREE, 'homelab', 'garden', 3)).toBe('too-deep');
  });

  it('stops on a loop already in the data instead of walking forever', () => {
    const broken: ProjectNode[] = [
      { id: 'a', parentProjectId: 'b' },
      { id: 'b', parentProjectId: 'a' },
    ];
    expect(parentProblem(broken, null, 'a', 6)).toBe('loop');
  });
});

describe('project dates', () => {
  const none = { startedOn: null, finishedOn: null };
  const today = '2026-10-24';

  it('going in progress fills in the start, being done fills in the finish', () => {
    expect(datesForStatus('PLANNED', 'IN_PROGRESS', none, {}, today)).toEqual({
      startedOn: today,
      finishedOn: null,
    });
    expect(
      datesForStatus(
        'IN_PROGRESS',
        'DONE',
        { startedOn: '2026-10-01', finishedOn: null },
        {},
        today,
      ),
    ).toEqual({ startedOn: '2026-10-01', finishedOn: today });
  });

  it('keeps a start already set, and dates sent with the change win', () => {
    expect(
      datesForStatus(
        'DONE',
        'IN_PROGRESS',
        { startedOn: '2026-10-01', finishedOn: today },
        {},
        today,
      ),
    ).toEqual({ startedOn: '2026-10-01', finishedOn: null });
    expect(
      datesForStatus(
        'PLANNED',
        'DONE',
        none,
        { startedOn: '2026-09-01', finishedOn: '2026-09-30' },
        today,
      ),
    ).toEqual({ startedOn: '2026-09-01', finishedOn: '2026-09-30' });
  });

  it('going back to planned clears both, and no change of status changes nothing', () => {
    const both = { startedOn: '2026-10-01', finishedOn: '2026-10-02' };
    expect(datesForStatus('DONE', 'PLANNED', both, {}, today)).toEqual(none);
    expect(datesForStatus('DONE', 'DONE', both, {}, today)).toEqual(both);
    expect(datesForStatus('DONE', 'DONE', both, { finishedOn: null }, today)).toEqual({
      startedOn: '2026-10-01',
      finishedOn: null,
    });
  });
});

describe('related projects and planned time', () => {
  it('stores a related pair the same way whichever end it is made from', () => {
    expect(linkPair('b', 'a')).toEqual({ projectAId: 'a', projectBId: 'b' });
    expect(linkPair('a', 'b')).toEqual({ projectAId: 'a', projectBId: 'b' });
  });

  it('adds up the steps that have an estimate, and says when none has', () => {
    expect(plannedMinutes([])).toBeNull();
    expect(plannedMinutes([{ estimatedMinutes: null }])).toBeNull();
    expect(
      plannedMinutes([
        { estimatedMinutes: 30 },
        { estimatedMinutes: null },
        { estimatedMinutes: 0 },
      ]),
    ).toBe(30);
  });
});

describe('days on a copy', () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
  const days = [day('2026-03-10'), null, day('2026-03-03'), day('2026-03-20')];

  it('a project started on a day moves every day so the earliest lands on it', () => {
    const move = dayMover(days, { asTemplate: false, startOn: day('2026-11-02') });
    expect(days.map((d) => iso(move(d)))).toEqual(['2026-11-09', null, '2026-11-02', '2026-11-19']);
  });

  it('a project with no start day has no days, and a template keeps its own', () => {
    const none = dayMover(days, { asTemplate: false, startOn: null });
    expect(days.map((d) => none(d))).toEqual([null, null, null, null]);
    const kept = dayMover(days, { asTemplate: true, startOn: day('2026-11-02') });
    expect(days.map((d) => iso(kept(d)))).toEqual(['2026-03-10', null, '2026-03-03', '2026-03-20']);
  });

  it('nothing moves when nothing had a day', () => {
    const move = dayMover([null], { asTemplate: false, startOn: day('2026-11-02') });
    expect(move(null)).toBeNull();
  });

  it('whole days across a change of clocks', () => {
    const move = dayMover([day('2026-03-01')], { asTemplate: false, startOn: day('2026-04-01') });
    expect(iso(move(day('2026-03-15')))).toBe('2026-04-15');
  });
});
