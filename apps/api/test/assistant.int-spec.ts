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
    'replaces',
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
    'doneOn',
  ];
  const numbers = [
    'estimatedMinutes',
    'intervalCount',
    'dayOfMonth',
    'nthWeek',
    'nthWeekday',
    'minutesTaken',
  ];
  const lists = ['tagIds', 'weekdays', 'months', 'rotationMemberIds', 'subtasks', 'doneBy'];
  return {
    action: 'create',
    ...Object.fromEntries(text.map((k) => [k, ''])),
    ...Object.fromEntries(numbers.map((k) => [k, 0])),
    ...Object.fromEntries(lists.map((k) => [k, []])),
    ...overrides,
  };
}

/** One message from the person, as the start of a conversation. */
const said = (text: string, extra: Record<string, unknown> = {}) => ({
  messages: [{ role: 'user', text }],
  ...extra,
});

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
    await anonymous(t).post('/assistant/messages', said('add vacuuming')).expect(401);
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
      reply: 'There is no one called Sam in the household.',
    };

    const res = await tim.client
      .post(
        '/assistant/messages',
        said(
          '  Gutters in April and October, me. Timberly and I take turns vacuuming. Sam does dishes.  ',
        ),
      )
      .expect(200);

    // What the model was given.
    const request = ai.requests[0];
    expect(request?.input).toContain(
      '<conversation>\n<person>\nGutters in April and October, me. Timberly and I take turns vacuuming. Sam does dishes.\n</person>\n</conversation>',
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
    expect(res.body.reply).toBe('There is no one called Sam in the household.');
    expect(res.body.notUnderstood).toEqual([]);
    expect(res.body.proposals).toEqual([
      expect.objectContaining({
        kind: 'create',
        heard: 'gutters in April and October',
        replaces: null,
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
      reply: '',
      changes: [change({ action: 'update', choreId: theirs.id, name: 'Mine now', heard: 'bins' })],
    };
    const res = await tim.client
      .post(
        '/assistant/messages',
        said('rename the bins', {
          focusChoreId: theirs.id,
          drafts: [{ id: 'd1', kind: 'update', choreId: theirs.id, changes: { name: 'Mine' } }],
        }),
      )
      .expect(200);
    expect(ai.lastHousehold()).toMatchObject({ chores: [], focusChoreId: null, pending: [] });
    expect(res.body).toEqual({
      reply: 'I could not do that.',
      proposals: [],
      notUnderstood: ['Could not find the chore to change: "bins".'],
      suggestions: [],
    });
  });

  it('carries the conversation, the open chore, and pending proposals, and revises them', async () => {
    const vacuum = await createChore(tim, { name: 'Vacuum' });
    ai.answer = {
      reply: 'Made it 25 minutes.',
      changes: [change({ action: 'update', choreId: vacuum.id, estimatedMinutes: 25 })],
      suggestions: ['I did it today', 'Timberly does it'],
    };
    const res = await tim.client
      .post('/assistant/messages', {
        messages: [
          { role: 'user', text: 'this takes 20 minutes' },
          { role: 'assistant', text: 'Set it to 20 minutes.' },
          { role: 'user', text: 'actually 25' },
        ],
        focusChoreId: vacuum.id,
        drafts: [
          { id: 'draft-1', kind: 'update', choreId: vacuum.id, changes: { estimatedMinutes: 20 } },
        ],
      })
      .expect(200);

    expect(ai.requests[0]?.input).toContain(
      '<person>\nthis takes 20 minutes\n</person>\n<assistant>\nSet it to 20 minutes.\n</assistant>\n<person>\nactually 25\n</person>',
    );
    expect(ai.lastHousehold()).toMatchObject({
      focusChoreId: vacuum.id,
      pending: [{ id: 'draft-1', action: 'update', choreId: vacuum.id, estimatedMinutes: 20 }],
    });
    expect(res.body).toMatchObject({
      reply: 'Made it 25 minutes.',
      suggestions: ['I did it today', 'Timberly does it'],
      proposals: [{ kind: 'update', replaces: 'draft-1', changes: { estimatedMinutes: 25 } }],
    });
  });

  it('proposes chores as done, by whoever did them, and the card checks off as it stands', async () => {
    const timberly = await home.addMember('Timberly');
    const dishes = await createChore(tim, {
      name: 'Do the dishes',
      assignmentKind: 'ROTATING',
      rotationMemberIds: [tim.id, timberly.id],
    });
    ai.answer = {
      reply: 'Here are the dishes to mark done by Timberly. That was your turn.',
      changes: [
        change({
          action: 'complete',
          choreId: dishes.id,
          doneBy: [timberly.id],
          heard: 'Timberly did the dishes',
        }),
      ],
    };
    const res = await tim.client
      .post('/assistant/messages', said('Timberly did the dishes'))
      .expect(200);

    // The model is told whose turn it is and when it was last done.
    expect(ai.lastHousehold().chores).toEqual([
      expect.objectContaining({ id: dishes.id, turnMemberId: tim.id, lastDoneOn: null }),
    ]);
    const [card] = res.body.proposals;
    expect(card).toMatchObject({
      kind: 'complete',
      choreId: dishes.id,
      body: { doneBy: [timberly.id], doneOn: '2026-10-07', actualMinutes: null },
      current: { id: dishes.id, state: { turnMemberId: tim.id } },
    });
    // Nothing was checked off yet.
    expect(await t.prisma.completion.count()).toBe(0);

    const done = await tim.client
      .post(`/chores/${dishes.id}/completions`, {
        ...card.body,
        occurrenceDueOn: card.current.state.dueOn,
      })
      .expect(201);
    expect(done.body.completion).toMatchObject({
      participantIds: [timberly.id],
      doneOn: '2026-10-07',
    });
    // Timberly did it on Tim's turn: the turn passes to whoever follows Timberly, which is Tim.
    expect(done.body.chore.state.turnMemberId).toBe(tim.id);
  });

  it('checks the conversation before calling the model', async () => {
    const post = (body: unknown) => tim.client.post('/assistant/messages', body);
    await post(said('   ')).expect(400);
    await post(said('x'.repeat(4001))).expect(400);
    await post({ ...said('hi'), extra: true }).expect(400);
    await post({ messages: [] }).expect(400);
    await post({
      messages: [
        { role: 'user', text: 'hi' },
        { role: 'assistant', text: 'Hello' },
      ],
    }).expect(400);
    await post({ messages: [{ role: 'system', text: 'hi' }] }).expect(400);
    await post({ ...said('hi'), drafts: ['not an object'] }).expect(400);
    const long = Array.from({ length: 10 }, () => ({ role: 'user', text: 'x'.repeat(3500) }));
    await post({ messages: long }).expect(400);
    expect(ai.requests).toHaveLength(0);
  });

  it('explains provider failures without passing on their details', async () => {
    ai.failWith = new AiProviderError('TRANSIENT', 'Anthropic is busy (529)');
    let res = await tim.client.post('/assistant/messages', said('add dusting')).expect(503);
    expect(res.body.message).toBe('The assistant is busy right now. Try again in a minute.');

    ai.failWith = new AiProviderError('REJECTED', 'Anthropic turned the request down: credit');
    res = await tim.client.post('/assistant/messages', said('add dusting')).expect(503);
    expect(res.body.message).toMatch(/usually because its account is out of credit/);

    ai.failWith = new AiProviderError('NO_ANSWER', 'The answer was not JSON');
    res = await tim.client.post('/assistant/messages', said('add dusting')).expect(502);
    expect(res.body.message).toBe(
      'The assistant could not make sense of that. Try saying it another way.',
    );
  });

  describe('about projects', () => {
    /** One projects change as the model writes it: every key present, empty when not said. */
    const projectChange = (overrides: Record<string, unknown>) => ({
      action: 'create_project',
      ...Object.fromEntries(
        [
          'replaces',
          'projectId',
          'heard',
          'name',
          'notes',
          'status',
          'areaId',
          'newAreaName',
          'parentProjectId',
          'targetOn',
          'logNote',
          'stepId',
          'memberId',
          'date',
          'startTime',
        ].map((k) => [k, '']),
      ),
      ...Object.fromEntries(
        ['tagIds', 'newTagNames', 'steps', 'stepChanges', 'supplies'].map((k) => [k, []]),
      ),
      minutes: 0,
      ...overrides,
    });

    it('uses its own instructions, sends the projects and the open one, and saves nothing', async () => {
      const homelab = (
        await tim.client
          .post('/projects', {
            name: 'Set up the homelab',
            notes: 'A mini PC.',
            steps: [{ name: 'Wire the rack', estimatedMinutes: 120 }],
          })
          .expect(201)
      ).body;
      await createChore(tim, { name: 'Vacuum' });
      ai.answer = {
        reply: 'Here is a plan, and the time.',
        suggestions: ['Add estimates'],
        changes: [
          projectChange({
            name: 'Build the Chores app',
            parentProjectId: homelab.id,
            steps: [{ name: 'Write the API', notes: '', estimatedMinutes: 600 }],
          }),
          projectChange({
            action: 'update_project',
            projectId: homelab.id,
            stepChanges: [
              {
                stepId: homelab.steps[0].id,
                name: '',
                notes: '',
                estimatedMinutes: 0,
                done: 'done',
              },
            ],
            logNote: 'The rack is wired.',
          }),
          projectChange({
            action: 'log_time',
            projectId: homelab.id,
            stepId: homelab.steps[0].id,
            minutes: 90,
          }),
        ],
      };

      const res = await tim.client
        .post(
          '/assistant/messages',
          said('plan the chores app, and I finished the rack in an hour and a half', {
            scope: 'projects',
            focusProjectId: homelab.id,
          }),
        )
        .expect(200);

      const request = ai.requests.at(-1);
      expect(request?.instructions).toContain("household's Projects app");
      expect(request?.schema).toHaveProperty('properties.changes');
      const household = ai.lastHousehold();
      expect(household).toMatchObject({
        today: '2026-10-07',
        timeNow: '10:00',
        projects: [expect.objectContaining({ id: homelab.id, name: 'Set up the homelab' })],
        focusProject: {
          id: homelab.id,
          notes: 'A mini PC.',
          steps: [expect.objectContaining({ name: 'Wire the rack', done: false })],
        },
      });
      // Chores are not part of a projects conversation.
      expect(household).not.toHaveProperty('chores');

      expect(res.body.proposals.map((p: { kind: string }) => p.kind)).toEqual([
        'create_project',
        'update_project',
        'log_time',
      ]);
      expect(res.body.proposals[1].current).toMatchObject({ id: homelab.id, stepCount: 1 });
      expect(res.body.proposals[2]).toMatchObject({
        projectName: 'Set up the homelab',
        stepName: 'Wire the rack',
        timeGuessed: true,
        body: {
          memberId: tim.id,
          startedAt: '2026-10-07T13:30:00.000Z',
          endedAt: '2026-10-07T15:00:00.000Z',
        },
      });
      expect(res.body.suggestions).toEqual(['Add estimates']);
      // Nothing was saved.
      expect((await tim.client.get('/projects').expect(200)).body).toHaveLength(1);
      expect(await t.prisma.timeEntry.count()).toBe(0);
    });

    it('a saved card goes through the usual endpoints', async () => {
      const hall = (await tim.client.post('/projects', { name: 'Paint the hall' }).expect(201))
        .body;
      ai.answer = {
        reply: 'Logged.',
        suggestions: [],
        changes: [projectChange({ action: 'log_time', projectId: hall.id, minutes: 45 })],
      };
      const res = await tim.client
        .post('/assistant/messages', said('45 minutes on the hall', { scope: 'projects' }))
        .expect(200);
      await tim.client.post('/time-entries', res.body.proposals[0].body).expect(201);
      const detail = (await tim.client.get(`/projects/${hall.id}`).expect(200)).body;
      expect(detail.trackedMinutes).toBe(45);
    });

    it('never sees or names another household’s projects', async () => {
      const other = await createHousehold(t, { name: 'Other' });
      const theirs = (
        await other.admin.client.post('/projects', { name: 'Their secret project' }).expect(201)
      ).body;
      ai.answer = {
        reply: 'OK.',
        suggestions: [],
        changes: [
          projectChange({ action: 'log_time', projectId: theirs.id, minutes: 30 }),
          projectChange({ action: 'update_project', projectId: theirs.id, logNote: 'Mine now' }),
          projectChange({ name: 'Inside theirs', parentProjectId: theirs.id }),
        ],
      };
      const res = await tim.client
        .post(
          '/assistant/messages',
          said('log it', { scope: 'projects', focusProjectId: theirs.id }),
        )
        .expect(200);
      expect(res.body.proposals).toEqual([]);
      expect(res.body.notUnderstood).toHaveLength(3);
      const household = JSON.stringify(ai.lastHousehold());
      expect(household).not.toContain('Their secret project');
      expect(household).not.toContain(theirs.id);
    });

    it('rejects a scope it does not know', async () => {
      await tim.client
        .post('/assistant/messages', said('hello', { scope: 'everything' }))
        .expect(400);
    });
  });

  it('limits how often one member can ask in an hour', async () => {
    const timberly = await home.addMember('Timberly');
    for (let i = 0; i < 30; i++) {
      await tim.client.post('/assistant/messages', said('add dusting')).expect(200);
    }
    const res = await tim.client.post('/assistant/messages', said('add dusting')).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    // Someone else in the household is counted separately.
    await timberly.client.post('/assistant/messages', said('add dusting')).expect(200);
    // An hour later it is allowed again.
    t.clock.advance(60 * 60 * 1000);
    await tim.client.post('/assistant/messages', said('add dusting')).expect(200);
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
    const res = await admin.client.post('/assistant/messages', said('add dusting')).expect(409);
    expect(res.body.message).toBe('The assistant is not set up on this server.');
  });
});
