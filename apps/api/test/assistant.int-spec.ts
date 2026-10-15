import { AI_PROVIDER, AiProviderError } from '../src/modules/assistant/ai-provider.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  anonymous,
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';
import { FakeAi } from './support/fake-ai.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

/** One change as the model writes it: every key present, empty when not said. */
function change(overrides: Record<string, unknown>): Record<string, unknown> {
  const text = [
    'choreId',
    'heard',
    'name',
    'notes',
    'areaId',
    'startDate',
    'repeatKind',
    'intervalUnit',
    'recurrenceBasis',
    'assignmentKind',
    'ownerMemberId',
    'rotationRule',
  ];
  const numbers = ['estimatedMinutes', 'intervalCount', 'dayOfMonth', 'nthWeek', 'nthWeekday'];
  const lists = ['tagIds', 'weekdays', 'months', 'rotationMemberIds', 'subtasks'];
  return {
    action: 'create',
    ...Object.fromEntries(text.map((k) => [k, ''])),
    ...Object.fromEntries(numbers.map((k) => [k, 0])),
    ...Object.fromEntries(lists.map((k) => [k, []])),
    ...overrides,
  };
}

describe('Assistant', () => {
  let t: TestApp;
  const ai = new FakeAi();
  let home: TestHousehold;
  let tim: TestMember;

  beforeAll(async () => {
    t = await createTestApp({ overrides: [{ provide: AI_PROVIDER, useValue: ai }] });
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
    ai.reset();
    home = await createHousehold(t);
    tim = home.admin;
  });

  it('says it is available, to signed-in members only', async () => {
    expect((await tim.client.get('/assistant').expect(200)).body).toEqual({ available: true });
    await anonymous(t).get('/assistant').expect(401);
    await anonymous(t).post('/assistant/proposals', { text: 'add vacuuming' }).expect(401);
  });

  it('sends the household and the words, and returns checked proposals without saving them', async () => {
    const timberly = await home.addMember('Timberly');
    const vacuum = await createChore(tim, { name: 'Vacuum' });
    ai.answer = {
      changes: [
        change({
          name: 'Clean the gutters',
          heard: 'gutters in April and October',
          repeatKind: 'INTERVAL',
          intervalCount: 1,
          intervalUnit: 'YEAR',
          months: [4, 10],
          assignmentKind: 'FIXED',
          ownerMemberId: tim.id,
        }),
        change({
          action: 'update',
          choreId: vacuum.id,
          heard: 'Timberly and I take turns vacuuming',
          rotationMemberIds: [timberly.id, tim.id],
        }),
      ],
      notUnderstood: ['There is no one called Sam in the household.'],
    };

    const res = await tim.client
      .post('/assistant/proposals', {
        text: '  Gutters in April and October, me. Timberly and I take turns vacuuming. Sam does dishes.  ',
      })
      .expect(200);

    // What the model was given.
    const request = ai.requests[0];
    expect(request?.input).toContain(
      '<words>\nGutters in April and October, me. Timberly and I take turns vacuuming. Sam does dishes.\n</words>',
    );
    expect(ai.lastHousehold()).toMatchObject({
      today: '2026-10-07',
      weekday: 'Wednesday',
      timezone: 'America/Chicago',
      speaker: { id: tim.id, name: 'Tim' },
      members: [
        { id: tim.id, name: 'Tim' },
        { id: timberly.id, name: 'Timberly' },
      ],
      chores: [expect.objectContaining({ id: vacuum.id, name: 'Vacuum', repeatKind: 'INTERVAL' })],
    });

    // What came back.
    expect(res.body.notUnderstood).toEqual(['There is no one called Sam in the household.']);
    expect(res.body.proposals).toEqual([
      expect.objectContaining({
        kind: 'create',
        heard: 'gutters in April and October',
        body: expect.objectContaining({
          name: 'Clean the gutters',
          startDate: '2026-10-07',
          months: [4, 10],
          assignmentKind: 'FIXED',
          ownerMemberId: tim.id,
        }),
      }),
      expect.objectContaining({
        kind: 'update',
        choreId: vacuum.id,
        changes: expect.objectContaining({
          assignmentKind: 'ROTATING',
          rotationMemberIds: [timberly.id, tim.id],
        }),
        current: expect.objectContaining({ id: vacuum.id, assignmentKind: 'ANYONE' }),
      }),
    ]);

    // Nothing was saved.
    const chores = (await tim.client.get('/chores').expect(200)).body as { name: string }[];
    expect(chores.map((c) => c.name)).toEqual(['Vacuum']);

    // Each proposal saves through the usual endpoints as it stands.
    const [create, update] = res.body.proposals;
    await tim.client.post('/chores', create.body).expect(201);
    const updated = (await tim.client.patch(`/chores/${vacuum.id}`, update.changes).expect(200))
      .body;
    expect(updated.rotation.map((r: { memberId: string }) => r.memberId)).toEqual([
      timberly.id,
      tim.id,
    ]);
  });

  it('never shows or changes another household’s chores', async () => {
    const neighbours = await createHousehold(t);
    const theirs = await createChore(neighbours.admin, { name: 'Their bins' });
    ai.answer = {
      changes: [change({ action: 'update', choreId: theirs.id, name: 'Mine now', heard: 'bins' })],
      notUnderstood: [],
    };
    const res = await tim.client
      .post('/assistant/proposals', { text: 'rename the bins' })
      .expect(200);
    expect(ai.lastHousehold().chores).toEqual([]);
    expect(res.body).toEqual({
      proposals: [],
      notUnderstood: ['Could not find the chore to change: "bins".'],
    });
  });

  it('checks the words before calling the model', async () => {
    await tim.client.post('/assistant/proposals', { text: '   ' }).expect(400);
    await tim.client.post('/assistant/proposals', { text: 'x'.repeat(4001) }).expect(400);
    await tim.client.post('/assistant/proposals', { text: 'hi', extra: true }).expect(400);
    expect(ai.requests).toHaveLength(0);
  });

  it('explains provider failures without passing on their details', async () => {
    ai.failWith = new AiProviderError('TRANSIENT', 'Anthropic is busy (529)');
    let res = await tim.client.post('/assistant/proposals', { text: 'add dusting' }).expect(503);
    expect(res.body.message).toBe('The assistant is busy right now. Try again in a minute.');

    ai.failWith = new AiProviderError('NO_ANSWER', 'The answer was not JSON');
    res = await tim.client.post('/assistant/proposals', { text: 'add dusting' }).expect(502);
    expect(res.body.message).toBe(
      'The assistant could not make sense of that. Try saying it another way.',
    );
  });

  it('limits how often one member can ask in an hour', async () => {
    const timberly = await home.addMember('Timberly');
    for (let i = 0; i < 30; i++) {
      await tim.client.post('/assistant/proposals', { text: 'add dusting' }).expect(200);
    }
    const res = await tim.client.post('/assistant/proposals', { text: 'add dusting' }).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    // Someone else in the household is counted separately.
    await timberly.client.post('/assistant/proposals', { text: 'add dusting' }).expect(200);
    // An hour later it is allowed again.
    t.clock.advance(60 * 60 * 1000);
    await tim.client.post('/assistant/proposals', { text: 'add dusting' }).expect(200);
  });
});

describe('Assistant, with no provider configured', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it('says it is not available and refuses requests', async () => {
    await t.resetDb();
    const { admin } = await createHousehold(t);
    expect((await admin.client.get('/assistant').expect(200)).body).toEqual({ available: false });
    const res = await admin.client
      .post('/assistant/proposals', { text: 'add dusting' })
      .expect(409);
    expect(res.body.message).toBe('The assistant is not set up on this server.');
  });
});
