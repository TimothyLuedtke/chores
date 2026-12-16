import type { ChoreDto } from '@chores/shared';
import { ANSWER_SCHEMA } from './answer-schema.js';
import { checkAnswer, readDrafts, type HouseholdFacts } from './proposals.js';

const TIM = 'member-tim';
const TIMBERLY = 'member-timberly';

function chore(overrides: Partial<ChoreDto> = {}): ChoreDto {
  return {
    id: 'chore-vacuum',
    name: 'Vacuum',
    notes: null,
    estimatedMinutes: 20,
    ownEstimatedMinutes: 20,
    areaId: null,
    projectId: null,
    tagIds: [],
    onCalendar: false,
    archivedAt: null,
    createdAt: '2026-10-01T12:00:00.000Z',
    startDate: '2026-10-03',
    repeatKind: 'WEEKDAYS',
    intervalCount: null,
    intervalUnit: null,
    recurrenceBasis: null,
    weekdays: [6],
    dayOfMonth: null,
    nthWeek: null,
    nthWeekday: null,
    months: [],
    assignmentKind: 'ANYONE',
    ownerMemberId: null,
    rotationRule: null,
    rotation: [],
    subtaskCount: 0,
    subtasksTicked: 0,
    frequency: 'WEEKLY',
    state: {
      status: 'UPCOMING',
      turnMemberId: null,
      lastDoneOn: '2026-10-10',
    } as ChoreDto['state'],
    ...overrides,
  };
}

const facts: HouseholdFacts = {
  today: '2026-10-14',
  speakerId: TIM,
  memberIds: new Set([TIM, TIMBERLY]),
  areaIds: new Set(['area-kitchen']),
  tagIds: new Set(['tag-weekly']),
  areaByName: new Map([['kitchen', 'area-kitchen']]),
  tagByName: new Map([['weekly', 'tag-weekly']]),
  chores: new Map([
    ['chore-vacuum', chore()],
    [
      'chore-bins',
      chore({
        id: 'chore-bins',
        name: 'Take out the bins',
        assignmentKind: 'ROTATING',
        state: {
          status: 'DUE_TODAY',
          turnMemberId: TIMBERLY,
          lastDoneOn: '2026-10-07',
        } as ChoreDto['state'],
      }),
    ],
    [
      'chore-paint',
      chore({
        id: 'chore-paint',
        name: 'Paint the fence',
        repeatKind: 'ONE_TIME',
        state: {
          status: 'FINISHED',
          turnMemberId: null,
          lastDoneOn: '2026-10-01',
        } as ChoreDto['state'],
      }),
    ],
  ]),
};

/** One change as the model writes it: every key present, empty when not said. */
function change(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    action: 'create',
    replaces: '',
    choreId: '',
    heard: '',
    name: '',
    notes: '',
    estimatedMinutes: 0,
    areaId: '',
    tagIds: [],
    newAreaName: '',
    newTagNames: [],
    startDate: '',
    repeatKind: '',
    intervalCount: 0,
    intervalUnit: '',
    recurrenceBasis: '',
    weekdays: [],
    dayOfMonth: 0,
    nthWeek: 0,
    nthWeekday: 0,
    months: [],
    assignmentKind: '',
    ownerMemberId: '',
    rotationRule: '',
    rotationMemberIds: [],
    subtasks: [],
    doneBy: [],
    doneOn: '',
    minutesTaken: 0,
    ...overrides,
  };
}

const answer = (...changes: Record<string, unknown>[]) => ({ reply: 'Done.', changes });

describe('checking the model’s answer', () => {
  describe('new chores', () => {
    it('fills in today, as needed, and open to anyone when nothing else is said', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(change({ name: 'Clean the oven', heard: 'clean the oven sometime' })),
        facts,
      );
      expect(notUnderstood).toEqual([]);
      expect(proposals).toHaveLength(1);
      expect(proposals[0]).toMatchObject({
        kind: 'create',
        heard: 'clean the oven sometime',
        body: {
          name: 'Clean the oven',
          startDate: '2026-10-14',
          repeatKind: 'AS_NEEDED',
          assignmentKind: 'ANYONE',
          ownerMemberId: null,
          tagIds: [],
        },
      });
    });

    it('keeps a schedule and a rotation, and clears the fields the schedule does not use', () => {
      const { proposals } = checkAnswer(
        answer(
          change({
            name: 'Take out the bins',
            repeatKind: 'WEEKDAYS',
            weekdays: [4, 1],
            intervalCount: 3,
            assignmentKind: 'ROTATING',
            rotationMemberIds: [TIMBERLY, TIM],
            subtasks: ['Recycling', 'Rubbish'],
          }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({
        kind: 'create',
        body: {
          repeatKind: 'WEEKDAYS',
          weekdays: [1, 4],
          intervalCount: null,
          assignmentKind: 'ROTATING',
          rotationRule: 'IN_TURN',
          rotationMemberIds: [TIMBERLY, TIM],
          subtasks: [{ name: 'Recycling' }, { name: 'Rubbish' }],
        },
      });
    });

    it('drops areas, tags, and turn-takers that are not in the household', () => {
      const { proposals } = checkAnswer(
        answer(
          change({
            name: 'Wipe counters',
            areaId: 'area-elsewhere',
            tagIds: ['tag-weekly', 'tag-made-up', 'tag-weekly'],
            assignmentKind: 'ROTATING',
            rotationMemberIds: ['member-stranger'],
          }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({
        body: { areaId: null, tagIds: ['tag-weekly'], assignmentKind: 'ANYONE' },
      });
    });

    it('says so when the person named is not in the household', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(change({ name: 'Mow', assignmentKind: 'FIXED', ownerMemberId: 'member-stranger' })),
        facts,
      );
      expect(proposals).toEqual([]);
      expect(notUnderstood).toEqual(['Mow: the person named is not in this household.']);
    });

    it('turns a schedule that would not save into a note', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(
          change({ name: 'Descale kettle', repeatKind: 'INTERVAL', intervalCount: 2 }),
          change({
            name: 'Water plants',
            repeatKind: 'INTERVAL',
            intervalCount: 5000,
            intervalUnit: 'DAY',
          }),
          change({ heard: 'the thing' }),
        ),
        facts,
      );
      expect(proposals).toEqual([]);
      expect(notUnderstood).toEqual([
        'Descale kettle: Choose days, weeks, months, or years',
        'Water plants: intervalCount must not be greater than 999',
        'A new chore had no name: "the thing".',
      ]);
    });
  });

  describe('changes to existing chores', () => {
    it('sends the whole schedule when any part of it changes', () => {
      const { proposals } = checkAnswer(
        answer(change({ action: 'update', choreId: 'chore-vacuum', weekdays: [7] })),
        facts,
      );
      expect(proposals).toEqual([
        expect.objectContaining({
          kind: 'update',
          choreId: 'chore-vacuum',
          changes: {
            startDate: '2026-10-03',
            repeatKind: 'WEEKDAYS',
            intervalCount: null,
            intervalUnit: null,
            recurrenceBasis: null,
            weekdays: [7],
            dayOfMonth: null,
            nthWeek: null,
            nthWeekday: null,
            months: [],
          },
        }),
      ]);
    });

    it('makes a chore rotate when people are told to take turns', () => {
      const { proposals } = checkAnswer(
        answer(
          change({ action: 'update', choreId: 'chore-vacuum', rotationMemberIds: [TIM, TIMBERLY] }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({
        changes: {
          assignmentKind: 'ROTATING',
          ownerMemberId: null,
          rotationRule: 'IN_TURN',
          rotationMemberIds: [TIM, TIMBERLY],
        },
      });
    });

    it('leaves out what already matches, and proposes nothing when nothing changes', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(
          change({
            action: 'update',
            choreId: 'chore-vacuum',
            name: 'Vacuum',
            weekdays: [6],
            estimatedMinutes: 20,
            assignmentKind: 'ANYONE',
          }),
        ),
        facts,
      );
      expect(proposals).toEqual([]);
      expect(notUnderstood).toEqual([]);
    });

    it('only changes chores in this household, and each one once', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(
          change({
            action: 'update',
            choreId: 'chore-next-door',
            name: 'Mine now',
            heard: 'their bins',
          }),
          change({ action: 'update', choreId: 'chore-vacuum', estimatedMinutes: 30 }),
          change({ action: 'update', choreId: 'chore-vacuum', estimatedMinutes: 45 }),
        ),
        facts,
      );
      expect(notUnderstood).toEqual(['Could not find the chore to change: "their bins".']);
      expect(proposals).toHaveLength(1);
      expect(proposals[0]).toMatchObject({ changes: { estimatedMinutes: 30 } });
    });

    it('never archives a chore, whatever the answer says', () => {
      const { proposals } = checkAnswer(
        answer(
          change({ action: 'update', choreId: 'chore-vacuum', name: 'Hoover', archived: true }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({ changes: { name: 'Hoover' } });
      expect(proposals[0]).not.toHaveProperty('changes.archived');
    });
  });

  describe('chores someone says are done', () => {
    const done = (overrides: Record<string, unknown>) =>
      change({ action: 'complete', choreId: 'chore-bins', ...overrides });

    it('records who actually did it, even on someone else’s turn, and today by default', () => {
      const { proposals } = checkAnswer(answer(done({ doneBy: [TIM] })), facts);
      expect(proposals).toEqual([
        expect.objectContaining({
          kind: 'complete',
          choreId: 'chore-bins',
          body: { doneBy: [TIM], doneOn: '2026-10-14', actualMinutes: null },
        }),
      ]);
    });

    it('takes the speaker when nobody is named, and keeps together, an earlier day, and minutes', () => {
      expect(checkAnswer(answer(done({})), facts).proposals[0]).toMatchObject({
        body: { doneBy: [TIM] },
      });
      expect(
        checkAnswer(
          answer(
            done({ doneBy: [TIMBERLY, TIM, TIMBERLY], doneOn: '2026-10-13', minutesTaken: 15 }),
          ),
          facts,
        ).proposals[0],
      ).toMatchObject({
        body: { doneBy: [TIMBERLY, TIM], doneOn: '2026-10-13', actualMinutes: 15 },
      });
    });

    it('turns what would not save into a note', () => {
      const { proposals, notUnderstood } = checkAnswer(
        answer(
          done({ doneBy: ['member-stranger'] }),
          done({ choreId: 'chore-vacuum', doneOn: '2026-10-15' }),
          done({ choreId: 'chore-vacuum', doneOn: '2026-10-09' }),
          done({ choreId: 'chore-vacuum', doneOn: 'last week' }),
          done({ choreId: 'chore-paint' }),
          done({ choreId: 'chore-next-door', heard: 'their lawn' }),
        ),
        facts,
      );
      expect(proposals).toEqual([]);
      expect(notUnderstood).toEqual([
        'Take out the bins: someone named is not in this household.',
        "Vacuum can't be marked done on a day still to come.",
        'Vacuum: that day is before the last time it was done.',
        'Vacuum: the day it was done is not a date.',
        'Paint the fence is already finished.',
        'Could not find the chore that was done: "their lawn".',
      ]);
    });

    it('can change a chore and mark it done in one answer, but marks each chore done once', () => {
      const { proposals } = checkAnswer(
        answer(
          done({}),
          done({ doneBy: [TIMBERLY] }),
          change({ action: 'update', choreId: 'chore-bins', estimatedMinutes: 10 }),
        ),
        facts,
      );
      expect(proposals.map((p) => p.kind)).toEqual(['complete', 'update']);
    });

    it('replaces a pending check-off of the same chore, and shows drafts to the model', () => {
      const pending = [{ id: 'draft-bins', kind: 'complete' as const, choreId: 'chore-bins' }];
      expect(
        checkAnswer(answer(done({ doneBy: [TIMBERLY] })), facts, pending).proposals[0],
      ).toMatchObject({ replaces: 'draft-bins', body: { doneBy: [TIMBERLY] } });
      expect(
        readDrafts(
          [
            {
              id: 'draft-bins',
              kind: 'complete',
              choreId: 'chore-bins',
              body: { doneBy: [TIM], doneOn: '2026-10-14', actualMinutes: 5 },
            },
          ],
          facts,
        ).forModel,
      ).toEqual([
        {
          id: 'draft-bins',
          action: 'complete',
          choreId: 'chore-bins',
          doneBy: [TIM],
          doneOn: '2026-10-14',
          minutesTaken: 5,
        },
      ]);
    });
  });

  describe('areas and tags', () => {
    it('proposes a new area and tags when none fit, and uses ones that already exist', () => {
      const { proposals } = checkAnswer(
        answer(
          change({
            name: 'Vacuum the dining room',
            newAreaName: 'Dining room',
            tagIds: ['tag-weekly'],
            newTagNames: ['vacuum', 'Weekly', 'vacuum'],
          }),
          change({ name: 'Wipe the counters', newAreaName: 'KITCHEN' }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({
        kind: 'create',
        body: { areaId: null, tagIds: ['tag-weekly'] },
        newAreaName: 'Dining room',
        newTagNames: ['vacuum'],
      });
      // A "new" name that is already there is the one that is there.
      expect(proposals[1]).toMatchObject({
        body: { areaId: 'area-kitchen' },
        newAreaName: null,
        newTagNames: [],
      });
    });

    it('prefers a chosen area to a new one, and keeps to three short new tags', () => {
      const { proposals } = checkAnswer(
        answer(
          change({
            name: 'Mop',
            areaId: 'area-kitchen',
            newAreaName: 'Utility room',
            newTagNames: ['mop', 'floors', 'wet', 'extra', 'x'.repeat(61)],
          }),
        ),
        facts,
      );
      expect(proposals[0]).toMatchObject({
        body: { areaId: 'area-kitchen' },
        newAreaName: null,
        newTagNames: ['mop', 'floors', 'wet'],
      });
    });

    it('organizes a chore with only a new area or tags, keeping the tags it has', () => {
      const tagged = new Map(facts.chores);
      tagged.set('chore-vacuum', chore({ tagIds: ['tag-weekly'] }));
      const { proposals } = checkAnswer(
        answer(
          change({
            action: 'update',
            choreId: 'chore-vacuum',
            newAreaName: 'Hallway',
            newTagNames: ['vacuum'],
          }),
        ),
        { ...facts, chores: tagged },
      );
      expect(proposals).toEqual([
        expect.objectContaining({
          kind: 'update',
          changes: { tagIds: ['tag-weekly'] },
          newAreaName: 'Hallway',
          newTagNames: ['vacuum'],
        }),
      ]);
    });

    it('shows the model the new names on drafts still waiting to be saved', () => {
      expect(
        readDrafts(
          [
            {
              id: 'draft-oven',
              kind: 'create',
              body: { name: 'Clean the oven' },
              newAreaName: 'Utility room',
              newTagNames: ['scrub', 7],
            },
          ],
          facts,
        ).forModel,
      ).toEqual([
        expect.objectContaining({
          id: 'draft-oven',
          name: 'Clean the oven',
          newAreaName: 'Utility room',
          newTagNames: ['scrub'],
        }),
      ]);
    });
  });

  describe('revising proposals still waiting to be saved', () => {
    const pending = [
      { id: 'draft-oven', kind: 'create' as const, choreId: null },
      { id: 'draft-vacuum', kind: 'update' as const, choreId: 'chore-vacuum' },
    ];

    it('takes the place of the pending proposal it names', () => {
      const { proposals } = checkAnswer(
        answer(
          change({
            name: 'Clean the oven',
            repeatKind: 'INTERVAL',
            intervalCount: 3,
            intervalUnit: 'MONTH',
            replaces: 'draft-oven',
          }),
        ),
        facts,
        pending,
      );
      expect(proposals[0]).toMatchObject({ kind: 'create', replaces: 'draft-oven' });
    });

    it('ignores a name that is not pending, and replaces each one at most once', () => {
      const { proposals } = checkAnswer(
        answer(
          change({ name: 'Mop', replaces: 'draft-made-up' }),
          change({ name: 'Clean the oven', replaces: 'draft-oven' }),
          change({ name: 'Clean the hob', replaces: 'draft-oven' }),
        ),
        facts,
        pending,
      );
      expect(proposals.map((p) => p.replaces)).toEqual([null, 'draft-oven', null]);
    });

    it('always replaces the pending change to the same chore', () => {
      const { proposals } = checkAnswer(
        answer(change({ action: 'update', choreId: 'chore-vacuum', estimatedMinutes: 25 })),
        facts,
        pending,
      );
      expect(proposals[0]).toMatchObject({ kind: 'update', replaces: 'draft-vacuum' });
    });

    it('shows the model only the known fields of drafts in this household', () => {
      const { pending: read, forModel } = readDrafts(
        [
          {
            id: 'd1',
            kind: 'create',
            body: { name: 'Mop', weekdays: [1], secret: 'x', subtasks: [{ name: 'Bucket' }, 7] },
          },
          { id: 'd2', kind: 'update', choreId: 'chore-vacuum', changes: { estimatedMinutes: 25 } },
          { id: 'd3', kind: 'update', choreId: 'chore-next-door', changes: { name: 'Mine' } },
          { id: 'd1', kind: 'create', body: { name: 'Duplicate' } },
          { kind: 'create', body: { name: 'No id' } },
          'nonsense',
        ],
        facts,
      );
      expect(read).toEqual([
        { id: 'd1', kind: 'create', choreId: null },
        { id: 'd2', kind: 'update', choreId: 'chore-vacuum' },
      ]);
      expect(forModel).toEqual([
        { id: 'd1', action: 'create', name: 'Mop', weekdays: [1], subtasks: ['Bucket'] },
        { id: 'd2', action: 'update', choreId: 'chore-vacuum', estimatedMinutes: 25 },
      ]);
    });
  });

  it('keeps the model’s reply, and survives an answer of the wrong shape', () => {
    expect(
      checkAnswer({ reply: '  Removing chores has to be done in the app. ', changes: [] }, facts)
        .reply,
    ).toBe('Removing chores has to be done in the app.');
    expect(checkAnswer('nonsense', facts)).toEqual({
      reply: '',
      proposals: [],
      notUnderstood: ['The answer could not be read.'],
      suggestions: [],
    });
    expect(checkAnswer({ reply: 7, changes: 'lots', suggestions: 'yes' }, facts)).toEqual({
      reply: '',
      proposals: [],
      notUnderstood: [],
      suggestions: [],
    });
  });

  it('keeps up to three short, different suggestions for what to say next', () => {
    const { suggestions } = checkAnswer(
      {
        reply: 'Here is a chore to add.',
        changes: [],
        suggestions: [
          ' I did it today ',
          '',
          'I did it today',
          'x'.repeat(81),
          7,
          'Timberly does it',
          'Make it weekly instead',
          'One too many',
        ],
      },
      facts,
    );
    expect(suggestions).toEqual(['I did it today', 'Timberly does it', 'Make it weekly instead']);
  });

  it('asks for an answer shape structured outputs can compile', () => {
    // No unions (the API allows only 16 per request) and no optional keys.
    expect(JSON.stringify(ANSWER_SCHEMA)).not.toMatch(/anyOf|"type":\[/);
    const objects: Record<string, unknown>[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object') {
        const record = node as Record<string, unknown>;
        if (record.type === 'object') objects.push(record);
        Object.values(record).forEach(walk);
      }
    };
    walk(ANSWER_SCHEMA);
    expect(objects).toHaveLength(2);
    for (const object of objects) {
      expect(object.additionalProperties).toBe(false);
      expect([...(object.required as string[])].sort()).toEqual(
        Object.keys(object.properties as object).sort(),
      );
    }
  });
});
