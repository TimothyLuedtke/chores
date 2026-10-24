// The project DTOs read decorator metadata, which the app loads in main.ts.
import 'reflect-metadata';
import type { ProjectDto } from '@chores/shared';
import { checkProjectAnswer, readProjectDrafts, type ProjectFacts } from './project-proposals.js';

function project(id: string, name: string, overrides: Partial<ProjectDto> = {}): ProjectDto {
  return {
    id,
    name,
    status: 'IN_PROGRESS',
    areaId: null,
    tagIds: [],
    memberIds: [],
    parentProjectId: null,
    parentStepId: null,
    startedOn: null,
    finishedOn: null,
    targetOn: null,
    archivedAt: null,
    isTemplate: false,
    createdAt: '2026-10-01T00:00:00.000Z',
    stepCount: 0,
    stepsDone: 0,
    plannedMinutes: null,
    trackedMinutes: 0,
    totalTrackedMinutes: 0,
    ...overrides,
  };
}

const PROJECTS = [
  project('homelab', 'Set up the homelab', { tagIds: ['t-wire'] }),
  project('chores', 'Build the Chores app', { parentProjectId: 'homelab' }),
  project('hall', 'Paint the hall', { status: 'PLANNED' }),
];

// Saturday October 24, 2026, 3 p.m. in Chicago.
const facts: ProjectFacts = {
  today: '2026-10-24',
  now: new Date('2026-10-24T20:00:00Z'),
  timezone: 'America/Chicago',
  speakerId: 'tim',
  memberIds: new Set(['tim', 'timberly']),
  areaIds: new Set(['a-home']),
  tagIds: new Set(['t-wire', 't-paint']),
  areaByName: new Map([['whole home', 'a-home']]),
  tagByName: new Map([
    ['wiring', 't-wire'],
    ['paint', 't-paint'],
  ]),
  projects: new Map(PROJECTS.map((p) => [p.id, p])),
  tree: PROJECTS.map((p) => ({ id: p.id, parentProjectId: p.parentProjectId })),
  steps: new Map([
    ['s-rack', { projectId: 'homelab', name: 'Wire the rack' }],
    ['s-tape', { projectId: 'hall', name: 'Tape the edges' }],
  ]),
};

/** One change as the model writes it: every key present, empty when not said. */
function change(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    action: 'create_project',
    replaces: '',
    projectId: '',
    heard: '',
    name: '',
    notes: '',
    status: '',
    areaId: '',
    tagIds: [],
    newAreaName: '',
    newTagNames: [],
    parentProjectId: '',
    targetOn: '',
    steps: [],
    stepChanges: [],
    supplies: [],
    logNote: '',
    stepId: '',
    memberId: '',
    date: '',
    startTime: '',
    minutes: 0,
    ...overrides,
  };
}

const step = (name: string, estimatedMinutes = 0, notes = '') => ({
  name,
  notes,
  estimatedMinutes,
});
const answer = (...changes: Record<string, unknown>[]) => ({
  reply: 'Here you go.',
  suggestions: ['Add estimates'],
  changes,
});

describe('project proposals', () => {
  it('plans a new project with steps, supplies, and lists, planned unless said', () => {
    const checked = checkProjectAnswer(
      answer(
        change({
          name: 'Build a garden shed',
          notes: 'Behind the garage.',
          areaId: 'a-home',
          tagIds: ['t-paint', 't-nope'],
          newTagNames: ['Wiring', 'carpentry'],
          targetOn: '2026-12-01',
          steps: [step('Pour the base', 240), step(''), step('Raise the walls', 0, 'Two people')],
          supplies: [
            { name: 'Timber', quantity: '20 m', costCents: 18999 },
            { name: 'Screws', quantity: '', costCents: 0 },
          ],
        }),
      ),
      facts,
    );
    expect(checked.notUnderstood).toEqual([]);
    expect(checked.suggestions).toEqual(['Add estimates']);
    expect(checked.proposals[0]).toMatchObject({
      kind: 'create_project',
      replaces: null,
      newAreaName: null,
      // "Wiring" is an existing tag by another case, so it is used, not made again.
      newTagNames: ['carpentry'],
      body: {
        name: 'Build a garden shed',
        notes: 'Behind the garage.',
        status: 'PLANNED',
        areaId: 'a-home',
        tagIds: ['t-paint', 't-wire'],
        parentProjectId: null,
        targetOn: '2026-12-01',
        steps: [
          { name: 'Pour the base', notes: null, estimatedMinutes: 240 },
          { name: 'Raise the walls', notes: 'Two people', estimatedMinutes: null },
        ],
        supplies: [
          { name: 'Timber', quantity: '20 m', costCents: 18999 },
          { name: 'Screws', quantity: null, costCents: null },
        ],
      },
    });
  });

  it('refuses a project with no name, or inside a project it cannot sit in', () => {
    const checked = checkProjectAnswer(
      answer(
        change({ name: '', heard: 'a new one' }),
        change({ name: 'Mystery', parentProjectId: 'nope' }),
        change({ action: 'update_project', projectId: 'homelab', parentProjectId: 'chores' }),
      ),
      facts,
    );
    expect(checked.proposals).toEqual([]);
    expect(checked.notUnderstood).toEqual([
      'A new project had no name: "a new one".',
      'Mystery: the project it is part of could not be used.',
      'Set up the homelab: the project it is part of could not be used.',
    ]);
  });

  it('changes an existing project: its fields, new steps, step changes, supplies, and the log', () => {
    const checked = checkProjectAnswer(
      answer(
        change({
          action: 'update_project',
          projectId: 'homelab',
          status: 'IN_PROGRESS',
          name: 'Set up the homelab',
          targetOn: '2026-11-30',
          steps: [step('Set up backups', 120)],
          stepChanges: [
            { stepId: 's-rack', name: '', notes: '', estimatedMinutes: 180, done: 'done' },
            { stepId: 's-rack', name: '', notes: '', estimatedMinutes: 0, done: '' },
          ],
          supplies: [{ name: 'Cat 6 cable', quantity: '3 m', costCents: 0 }],
          logNote: 'We moved the router behind the building one.',
        }),
      ),
      facts,
    );
    expect(checked.notUnderstood).toEqual([]);
    expect(checked.proposals[0]).toMatchObject({
      kind: 'update_project',
      projectId: 'homelab',
      updates: {
        // The status and name it already has are left out.
        changes: { targetOn: '2026-11-30' },
        addSteps: [{ name: 'Set up backups', notes: null, estimatedMinutes: 120 }],
        stepChanges: [{ stepId: 's-rack', estimatedMinutes: 180, done: true }],
        addSupplies: [{ name: 'Cat 6 cable', quantity: '3 m', costCents: null }],
        logNote: 'We moved the router behind the building one.',
      },
    });
  });

  it('drops a change that changes nothing, and refuses a step from another project', () => {
    const checked = checkProjectAnswer(
      answer(
        change({ action: 'update_project', projectId: 'hall', status: 'PLANNED' }),
        change({
          action: 'update_project',
          projectId: 'homelab',
          stepChanges: [
            { stepId: 's-tape', name: 'Mine', notes: '', estimatedMinutes: 0, done: '' },
          ],
        }),
        change({ action: 'update_project', projectId: 'gone' }),
      ),
      facts,
    );
    expect(checked.proposals).toEqual([]);
    expect(checked.notUnderstood).toEqual([
      'Set up the homelab: one of the steps to change is not in this project.',
      'Could not find the project to change.',
    ]);
  });

  it('logs time said for today as ending now, and marks the time of day as a guess', () => {
    const checked = checkProjectAnswer(
      answer(change({ action: 'log_time', projectId: 'homelab', stepId: 's-rack', minutes: 120 })),
      facts,
    );
    expect(checked.proposals[0]).toMatchObject({
      kind: 'log_time',
      projectName: 'Set up the homelab',
      stepName: 'Wire the rack',
      timeGuessed: true,
      body: {
        projectId: 'homelab',
        stepId: 's-rack',
        memberId: 'tim',
        startedAt: '2026-10-24T18:00:00.000Z',
        endedAt: '2026-10-24T20:00:00.000Z',
      },
    });
  });

  it('logs time on an earlier day from noon, or from the time said, for whoever did it', () => {
    const checked = checkProjectAnswer(
      answer(
        change({ action: 'log_time', projectId: 'hall', date: '2026-10-23', minutes: 90 }),
        change({
          action: 'log_time',
          projectId: 'hall',
          memberId: 'timberly',
          date: '2026-10-23',
          startTime: '19:00',
          minutes: 150,
        }),
      ),
      facts,
    );
    expect(checked.proposals.map((p) => p.kind === 'log_time' && [p.body, p.timeGuessed])).toEqual([
      [
        expect.objectContaining({
          memberId: 'tim',
          startedAt: '2026-10-23T17:00:00.000Z',
          endedAt: '2026-10-23T18:30:00.000Z',
        }),
        true,
      ],
      [
        expect.objectContaining({
          memberId: 'timberly',
          startedAt: '2026-10-24T00:00:00.000Z',
          endedAt: '2026-10-24T02:30:00.000Z',
        }),
        false,
      ],
    ]);
  });

  it("refuses time with no length, in the future, too long, or for someone else's step", () => {
    const checked = checkProjectAnswer(
      answer(
        change({ action: 'log_time', projectId: 'hall', minutes: 0 }),
        change({ action: 'log_time', projectId: 'hall', date: '2026-10-25', minutes: 30 }),
        change({ action: 'log_time', projectId: 'hall', startTime: '18:00', minutes: 30 }),
        change({ action: 'log_time', projectId: 'hall', minutes: 25 * 60 }),
        change({ action: 'log_time', projectId: 'hall', stepId: 's-rack', minutes: 30 }),
        change({ action: 'log_time', projectId: 'hall', memberId: 'stranger', minutes: 30 }),
      ),
      facts,
    );
    expect(checked.proposals).toEqual([]);
    expect(checked.notUnderstood).toEqual([
      'Paint the hall: say how long it took.',
      "Paint the hall: time can't be logged on a day still to come.",
      'Paint the hall: that start is still to come.',
      'Paint the hall: one entry can be 24 hours at most. Give each day separately.',
      'Paint the hall: that step is not in this project.',
      'Paint the hall: the person named is not in this household.',
    ]);
  });

  it('revises a pending card, and a second change to a project replaces its pending one', () => {
    const drafts = readProjectDrafts(
      [
        { id: 'd-new', kind: 'create_project', body: { name: 'Shed', steps: [{ name: 'Dig' }] } },
        { id: 'd-lab', kind: 'update_project', projectId: 'homelab', updates: { logNote: 'x' } },
        { id: 'd-other', kind: 'update_project', projectId: 'not-ours', updates: {} },
        { id: 'd-chore', kind: 'create', body: { name: 'A chore' } },
      ],
      facts,
    );
    expect(drafts.pending.map((d) => d.id)).toEqual(['d-new', 'd-lab']);
    expect(drafts.forModel[0]).toMatchObject({
      id: 'd-new',
      action: 'create_project',
      name: 'Shed',
    });

    const checked = checkProjectAnswer(
      answer(
        change({ name: 'Build a shed', replaces: 'd-new' }),
        change({ action: 'update_project', projectId: 'homelab', logNote: 'Better note.' }),
        change({ name: 'Another', replaces: 'nonsense' }),
      ),
      facts,
      drafts.pending,
    );
    expect(checked.proposals.map((p) => p.replaces)).toEqual(['d-new', 'd-lab', null]);
  });
});
