import { createTestApp, type TestApp } from './support/app.js';
import {
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

describe('activity: check-off, skip, snooze', () => {
  let t: TestApp;
  let home: TestHousehold;
  let tim: TestMember;
  let timberly: TestMember;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
    home = await createHousehold(t);
    tim = home.admin;
    timberly = await home.addMember('Timberly');
  });

  const getChore = async (id: string) => (await tim.client.get(`/chores/${id}`).expect(200)).body;
  const complete = (member: TestMember, id: string, body: Record<string, unknown> = {}) =>
    member.client.post(`/chores/${id}/completions`, body);

  describe('check-off', () => {
    it('records the signed-in person by default and moves the chore to its next date', async () => {
      const chore = await createChore(tim, { estimatedMinutes: 20 });
      const res = await complete(timberly, chore.id).expect(201);

      expect(res.body.completion).toMatchObject({
        choreId: chore.id,
        choreName: 'Vacuum living room',
        doneOn: '2026-10-07',
        occurrenceDueOn: '2026-10-05',
        estimatedMinutes: 20,
        actualMinutes: null,
        participantIds: [timberly.id],
        loggedByMemberId: timberly.id,
      });
      expect(res.body.chore.state).toMatchObject({
        dueOn: '2026-10-14',
        status: 'UPCOMING',
        lastDoneOn: '2026-10-07',
        lastDoneBy: [timberly.id],
      });
    });

    it('can be logged for someone else, keeping who logged it', async () => {
      const chore = await createChore(tim);
      const res = await complete(tim, chore.id, { doneBy: [timberly.id] }).expect(201);
      expect(res.body.completion).toMatchObject({
        participantIds: [timberly.id],
        loggedByMemberId: tim.id,
      });
    });

    it('can be logged for a member who does not sign in', async () => {
      const kid = await home.addNameOnly('Kid');
      const chore = await createChore(tim, { assignmentKind: 'FIXED', ownerMemberId: kid.id });
      const res = await complete(tim, chore.id, { doneBy: [kid.id] }).expect(201);
      expect(res.body.completion.participantIds).toEqual([kid.id]);
      expect(res.body.completion.loggedByMemberId).toBe(tim.id);
    });

    it('can be done together', async () => {
      const chore = await createChore(tim);
      const res = await complete(tim, chore.id, { doneBy: [tim.id, timberly.id] }).expect(201);
      expect(res.body.completion.participantIds.sort()).toEqual([tim.id, timberly.id].sort());
      expect(res.body.chore.state.lastDoneBy.sort()).toEqual([tim.id, timberly.id].sort());
    });

    it('can be backdated, and counts from that date', async () => {
      const chore = await createChore(tim);
      const res = await complete(tim, chore.id, { doneOn: '2026-10-06' }).expect(201);
      expect(res.body.completion.doneOn).toBe('2026-10-06');
      expect(res.body.chore.state.dueOn).toBe('2026-10-13');
    });

    it('refuses a future date, and a date before the last time it was done', async () => {
      const chore = await createChore(tim);
      const future = await complete(tim, chore.id, { doneOn: '2026-10-08' }).expect(400);
      expect(future.body.details[0].field).toBe('doneOn');

      await complete(tim, chore.id, { doneOn: '2026-10-06' }).expect(201);
      await complete(tim, chore.id, { doneOn: '2026-10-05' }).expect(400);
      await complete(tim, chore.id, { doneOn: '2026-10-06' }).expect(201);
    });

    it('keeps actual minutes separate from the estimate', async () => {
      const chore = await createChore(tim, { estimatedMinutes: 20 });
      const res = await complete(tim, chore.id, { actualMinutes: 35 }).expect(201);
      expect(res.body.completion).toMatchObject({ estimatedMinutes: 20, actualMinutes: 35 });
    });

    it('records the estimate as it stood, so later edits do not rewrite history', async () => {
      const chore = await createChore(tim, { estimatedMinutes: 20 });
      const first = await complete(tim, chore.id).expect(201);
      await tim.client.patch(`/chores/${chore.id}`, { estimatedMinutes: 45 }).expect(200);
      const history = await tim.client.get(`/chores/${chore.id}/completions`).expect(200);
      expect(history.body.items[0].id).toBe(first.body.completion.id);
      expect(history.body.items[0].estimatedMinutes).toBe(20);
    });

    it('uses the sum of subtask minutes as the estimate', async () => {
      const chore = await createChore(tim, {
        estimatedMinutes: 60,
        subtasks: [
          { name: 'Toilet', estimatedMinutes: 10 },
          { name: 'Sink', estimatedMinutes: 5 },
        ],
      });
      const res = await complete(tim, chore.id).expect(201);
      expect(res.body.completion.estimatedMinutes).toBe(15);
    });

    it('clears every subtask tick, whether or not all were ticked', async () => {
      const chore = await createChore(tim, { subtasks: [{ name: 'Toilet' }, { name: 'Sink' }] });
      await tim.client.put(`/subtasks/${chore.subtasks[0].id}/tick`).expect(200);
      const res = await complete(tim, chore.id).expect(201);
      expect(res.body.chore.subtasksTicked).toBe(0);
      const detail = await getChore(chore.id);
      expect(detail.subtasks.every((s: { ticked: boolean }) => !s.ticked)).toBe(true);
    });

    it('refuses a second check-off of the same occurrence', async () => {
      const chore = await createChore(tim);
      const dueOn = chore.state.dueOn;
      await complete(tim, chore.id, { occurrenceDueOn: dueOn }).expect(201);
      // Timberly's phone still shows the old occurrence when she taps Done.
      const second = await complete(timberly, chore.id, { occurrenceDueOn: dueOn }).expect(409);
      expect(second.body.code).toBe('CONFLICT');
      expect(await t.prisma.completion.count()).toBe(1);
    });

    it('two check-offs at the same moment record one completion', async () => {
      const chore = await createChore(tim);
      const body = { occurrenceDueOn: chore.state.dueOn };
      const results = await Promise.all([
        complete(tim, chore.id, body),
        complete(timberly, chore.id, body),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await t.prisma.completion.count()).toBe(1);
    });

    it('finishes a one-time task, which cannot be done twice', async () => {
      const task = await createChore(tim, { repeatKind: 'ONE_TIME', startDate: '2026-10-17' });
      const res = await complete(tim, task.id).expect(201);
      expect(res.body.chore.state).toMatchObject({ status: 'FINISHED', dueOn: null });
      await complete(tim, task.id).expect(409);
    });

    it('an as-needed chore can be done any number of times and never has a due date', async () => {
      const chore = await createChore(tim, {
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      const first = await complete(tim, chore.id).expect(201);
      expect(first.body.completion.occurrenceDueOn).toBeNull();
      const second = await complete(timberly, chore.id).expect(201);
      expect(second.body.chore.state).toMatchObject({
        status: 'NO_DATE',
        dueOn: null,
        lastDoneBy: [timberly.id],
      });
    });

    it('refuses an archived chore, a stranger, and a deactivated member', async () => {
      const other = await createHousehold(t);
      const sam = await home.addMember('Sam');
      await tim.client.delete(`/members/${sam.id}`).expect(204);
      const chore = await createChore(tim);

      await complete(tim, chore.id, { doneBy: [other.admin.id] }).expect(404);
      await complete(tim, chore.id, { doneBy: [sam.id] }).expect(404);
      await complete(tim, chore.id, { doneBy: [] }).expect(400);

      await tim.client.delete(`/chores/${chore.id}`).expect(204);
      await complete(tim, chore.id).expect(409);
      expect(await t.prisma.completion.count()).toBe(0);
    });
  });

  describe('undo and edit', () => {
    it('undo restores the due date and the turn', async () => {
      const chore = await createChore(tim, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      const done = await complete(tim, chore.id).expect(201);
      expect(done.body.chore.state).toMatchObject({
        dueOn: '2026-10-14',
        turnMemberId: timberly.id,
      });

      // Either person can undo it.
      const undone = await timberly.client
        .delete(`/completions/${done.body.completion.id}`)
        .expect(200);
      expect(undone.body.state).toMatchObject({
        dueOn: '2026-10-05',
        turnMemberId: tim.id,
        lastDoneOn: null,
      });
      await timberly.client.delete(`/completions/${done.body.completion.id}`).expect(404);
    });

    it('changes the date and actual minutes of a completion', async () => {
      const chore = await createChore(tim);
      const done = await complete(tim, chore.id).expect(201);
      const res = await tim.client
        .patch(`/completions/${done.body.completion.id}`, {
          doneOn: '2026-10-06',
          actualMinutes: 25,
        })
        .expect(200);
      expect(res.body).toMatchObject({ doneOn: '2026-10-06', actualMinutes: 25 });
      expect((await getChore(chore.id)).state.dueOn).toBe('2026-10-13');

      const cleared = await tim.client
        .patch(`/completions/${done.body.completion.id}`, { actualMinutes: null })
        .expect(200);
      expect(cleared.body).toMatchObject({ doneOn: '2026-10-06', actualMinutes: null });
    });

    it('keeps completions in order when a date is edited', async () => {
      const chore = await createChore(tim);
      const first = await complete(tim, chore.id, { doneOn: '2026-10-05' }).expect(201);
      const second = await complete(tim, chore.id, { doneOn: '2026-10-07' }).expect(201);

      await tim.client
        .patch(`/completions/${first.body.completion.id}`, { doneOn: '2026-10-08' })
        .expect(400);
      await tim.client
        .patch(`/completions/${second.body.completion.id}`, { doneOn: '2026-10-04' })
        .expect(400);
      await tim.client
        .patch(`/completions/${first.body.completion.id}`, { doneOn: '2026-10-06' })
        .expect(200);
      await tim.client
        .patch(`/completions/${second.body.completion.id}`, { doneOn: '2026-10-09' })
        .expect(400);
    });

    it('pages through history, newest first', async () => {
      const chore = await createChore(tim, { intervalUnit: 'DAY', startDate: '2026-10-01' });
      for (let day = 1; day <= 5; day++) {
        t.clock.set(`2026-10-0${day}`);
        await complete(tim, chore.id).expect(201);
      }
      const page1 = await tim.client.get(`/chores/${chore.id}/completions?limit=2`).expect(200);
      expect(page1.body.items.map((c: { doneOn: string }) => c.doneOn)).toEqual([
        '2026-10-05',
        '2026-10-04',
      ]);
      expect(page1.body.nextCursor).not.toBeNull();

      const page2 = await tim.client
        .get(`/chores/${chore.id}/completions?limit=2&cursor=${page1.body.nextCursor}`)
        .expect(200);
      expect(page2.body.items.map((c: { doneOn: string }) => c.doneOn)).toEqual([
        '2026-10-03',
        '2026-10-02',
      ]);

      const page3 = await tim.client
        .get(`/chores/${chore.id}/completions?limit=2&cursor=${page2.body.nextCursor}`)
        .expect(200);
      expect(page3.body.items.map((c: { doneOn: string }) => c.doneOn)).toEqual(['2026-10-01']);
      expect(page3.body.nextCursor).toBeNull();

      const detail = await getChore(chore.id);
      expect(detail.recentCompletions).toHaveLength(5);
    });
  });

  describe('skip', () => {
    it('drops the occurrence, counts from the skipped due date, and keeps the turn', async () => {
      const chore = await createChore(tim, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      const res = await tim.client.post(`/chores/${chore.id}/skip`).expect(200);
      expect(res.body.state).toMatchObject({ dueOn: '2026-10-12', turnMemberId: tim.id });
      expect(await t.prisma.completion.count()).toBe(0);
    });

    it('can be undone, until the chore is done again', async () => {
      const chore = await createChore(tim);
      await tim.client.post(`/chores/${chore.id}/skip`).expect(200);
      const undone = await tim.client.delete(`/chores/${chore.id}/skip`).expect(200);
      expect(undone.body.state.dueOn).toBe('2026-10-05');
      await tim.client.delete(`/chores/${chore.id}/skip`).expect(409);

      await tim.client.post(`/chores/${chore.id}/skip`).expect(200);
      t.clock.set('2026-10-08');
      await complete(tim, chore.id).expect(201);
      await tim.client.delete(`/chores/${chore.id}/skip`).expect(409);
    });

    it('cannot skip a chore with no due date, or a one-time task', async () => {
      const asNeeded = await createChore(tim, {
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      await tim.client.post(`/chores/${asNeeded.id}/skip`).expect(409);
      const oneTime = await createChore(tim, { repeatKind: 'ONE_TIME' });
      await tim.client.post(`/chores/${oneTime.id}/skip`).expect(409);
    });

    it('a chore overdue for weeks produces one next occurrence when skipped', async () => {
      const chore = await createChore(tim, {
        recurrenceBasis: 'DUE_DATE',
        startDate: '2026-09-07',
      });
      expect(chore.state).toMatchObject({ dueOn: '2026-09-07', status: 'OVERDUE' });
      const res = await tim.client.post(`/chores/${chore.id}/skip`).expect(200);
      expect(res.body.state.dueOn).toBe('2026-10-12');
    });
  });

  describe('snooze', () => {
    it('moves the effective date of this occurrence only', async () => {
      const chore = await createChore(tim, { recurrenceBasis: 'DUE_DATE' });
      const res = await tim.client
        .put(`/chores/${chore.id}/snooze`, { until: '2026-10-09' })
        .expect(200);
      expect(res.body.state).toMatchObject({
        dueOn: '2026-10-05',
        effectiveDueOn: '2026-10-09',
        snoozedUntil: '2026-10-09',
        status: 'UPCOMING',
      });

      t.clock.set('2026-10-09');
      const done = await complete(tim, chore.id).expect(201);
      expect(done.body.chore.state).toMatchObject({
        dueOn: '2026-10-12',
        effectiveDueOn: '2026-10-12',
        snoozedUntil: null,
      });
    });

    it('can be changed and removed', async () => {
      const chore = await createChore(tim);
      await tim.client.put(`/chores/${chore.id}/snooze`, { until: '2026-10-09' }).expect(200);
      const changed = await tim.client
        .put(`/chores/${chore.id}/snooze`, { until: '2026-10-10' })
        .expect(200);
      expect(changed.body.state.effectiveDueOn).toBe('2026-10-10');
      expect(await t.prisma.choreSnooze.count()).toBe(1);

      const removed = await tim.client.delete(`/chores/${chore.id}/snooze`).expect(200);
      expect(removed.body.state).toMatchObject({
        effectiveDueOn: '2026-10-05',
        snoozedUntil: null,
      });
    });

    it('needs a date after the due date and not in the past', async () => {
      const upcoming = await createChore(tim, { startDate: '2026-10-12' });
      await tim.client.put(`/chores/${upcoming.id}/snooze`, { until: '2026-10-12' }).expect(400);
      await tim.client.put(`/chores/${upcoming.id}/snooze`, { until: '2026-10-13' }).expect(200);

      const overdue = await createChore(tim, { startDate: '2026-10-01' });
      await tim.client.put(`/chores/${overdue.id}/snooze`, { until: '2026-10-03' }).expect(400);
      await tim.client.put(`/chores/${overdue.id}/snooze`, { until: '2026-10-07' }).expect(200);
      await tim.client.put(`/chores/${overdue.id}/snooze`, { until: 'tomorrow' }).expect(400);
    });

    it('does not change whose turn it is', async () => {
      const chore = await createChore(tim, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [timberly.id, tim.id],
      });
      const res = await tim.client
        .put(`/chores/${chore.id}/snooze`, { until: '2026-10-09' })
        .expect(200);
      expect(res.body.state.turnMemberId).toBe(timberly.id);
    });
  });

  describe('rotation', () => {
    it('in turn: alternates between two people, whoever logs it', async () => {
      const chore = await createChore(tim, {
        intervalUnit: 'DAY',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      // Tim's turn, but Timberly does it: Tim is up next.
      let res = await complete(timberly, chore.id).expect(201);
      expect(res.body.chore.state.turnMemberId).toBe(tim.id);
      // Timberly logs it for Tim: Timberly is up next.
      t.clock.set('2026-10-08');
      res = await complete(timberly, chore.id, { doneBy: [tim.id] }).expect(201);
      expect(res.body.chore.state.turnMemberId).toBe(timberly.id);
    });

    it('in turn: done together passes on as if the turn-holder did it alone', async () => {
      const sam = await home.addMember('Sam');
      const chore = await createChore(tim, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id, sam.id],
      });
      const res = await complete(tim, chore.id, { doneBy: [tim.id, sam.id] }).expect(201);
      expect(res.body.chore.state.turnMemberId).toBe(timberly.id);
    });

    it('in turn: a chosen subset of the household takes turns', async () => {
      const sam = await home.addMember('Sam');
      const chore = await createChore(tim, {
        intervalUnit: 'DAY',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [timberly.id, sam.id],
      });
      // Tim is not in the rotation. When he does it, the turn passes on from Timberly.
      const res = await complete(tim, chore.id).expect(201);
      expect(res.body.chore.state.turnMemberId).toBe(sam.id);
    });

    it('fewest done: goes to whoever has done it least, with ties to the earlier member', async () => {
      const chore = await createChore(tim, {
        intervalUnit: 'DAY',
        assignmentKind: 'ROTATING',
        rotationRule: 'FEWEST_DONE',
        rotationMemberIds: [tim.id, timberly.id],
      });
      expect(chore.state.turnMemberId).toBe(tim.id);

      // Tim does it three days running.
      for (const day of ['07', '08', '09']) {
        t.clock.set(`2026-10-${day}`);
        await complete(tim, chore.id).expect(201);
      }
      expect((await getChore(chore.id)).state.turnMemberId).toBe(timberly.id);

      // Timberly catches up one at a time and stays up until they are level.
      t.clock.set('2026-10-10');
      await complete(timberly, chore.id).expect(201);
      expect((await getChore(chore.id)).state.turnMemberId).toBe(timberly.id);
      t.clock.set('2026-10-11');
      await complete(timberly, chore.id).expect(201);
      t.clock.set('2026-10-12');
      const level = await complete(timberly, chore.id).expect(201);
      expect(level.body.chore.state.turnMemberId).toBe(tim.id);
    });

    it('fewest done: a new member does not inherit every turn', async () => {
      const chore = await createChore(tim, {
        intervalUnit: 'DAY',
        assignmentKind: 'ROTATING',
        rotationRule: 'FEWEST_DONE',
        rotationMemberIds: [tim.id, timberly.id],
      });
      for (const [day, who] of [
        ['07', tim],
        ['08', timberly],
        ['09', tim],
        ['10', timberly],
      ] as const) {
        t.clock.set(`2026-10-${day}`);
        await complete(who, chore.id).expect(201);
      }
      // Sam joins. Counting starts again from now, so the first turn follows the order.
      const sam = await home.addMember('Sam');
      t.clock.set('2026-10-11');
      await tim.client
        .put(`/chores/${chore.id}/rotation`, {
          memberIds: [tim.id, timberly.id, sam.id],
          rule: 'FEWEST_DONE',
        })
        .expect(200);
      expect((await getChore(chore.id)).state.turnMemberId).toBe(tim.id);
      await complete(tim, chore.id).expect(201);
      expect((await getChore(chore.id)).state.turnMemberId).toBe(timberly.id);
    });
  });

  describe('away mode', () => {
    it('a rotating chore passes over the member who is away', async () => {
      const sam = await home.addMember('Sam');
      const chore = await createChore(tim, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id, sam.id],
      });
      const done = await complete(tim, chore.id).expect(201);
      expect(done.body.chore.state).toMatchObject({
        dueOn: '2026-10-14',
        turnMemberId: timberly.id,
        awaySkipped: [],
      });

      await timberly.client
        .post('/away-periods', { startsOn: '2026-10-10', endsOn: '2026-10-20' })
        .expect(201);
      expect((await getChore(chore.id)).state).toMatchObject({
        dueOn: '2026-10-14',
        effectiveDueOn: '2026-10-14',
        turnMemberId: sam.id,
        status: 'UPCOMING',
        // Says why it is not Timberly's turn.
        awaySkipped: [{ memberId: timberly.id, awayUntil: '2026-10-20' }],
      });
    });

    it('a fixed chore waits until the day after its owner returns', async () => {
      const chore = await createChore(tim, {
        startDate: '2026-10-12',
        assignmentKind: 'FIXED',
        ownerMemberId: timberly.id,
      });
      const away = await timberly.client
        .post('/away-periods', { startsOn: '2026-10-10', endsOn: '2026-10-20' })
        .expect(201);
      expect((await getChore(chore.id)).state).toMatchObject({
        dueOn: '2026-10-12',
        effectiveDueOn: '2026-10-21',
        status: 'PAUSED',
        turnMemberId: timberly.id,
        ownerAwayUntil: '2026-10-20',
      });

      await timberly.client.delete(`/away-periods/${away.body.id}`).expect(204);
      expect((await getChore(chore.id)).state).toMatchObject({
        effectiveDueOn: '2026-10-12',
        status: 'UPCOMING',
        ownerAwayUntil: null,
      });
    });
  });

  describe('schedule suggestions', () => {
    async function doneEvery(choreId: string, dates: string[]) {
      for (const date of dates) {
        t.clock.set(date);
        await complete(tim, choreId).expect(201);
      }
    }
    const every10 = ['2026-08-01', '2026-08-11', '2026-08-21', '2026-08-31', '2026-09-10'];

    it('suggests a new interval when the history disagrees, and applies it only when accepted', async () => {
      const chore = await createChore(tim, { startDate: '2026-08-01' });
      await doneEvery(chore.id, every10.slice(0, 4));
      expect((await getChore(chore.id)).state.suggestion).toBeNull();

      await doneEvery(chore.id, every10.slice(4));
      const withSuggestion = await getChore(chore.id);
      expect(withSuggestion.state.suggestion).toEqual({
        intervalCount: 10,
        intervalUnit: 'DAY',
        medianDays: 10,
      });
      expect(withSuggestion.intervalCount).toBe(1);
      // The list carries it too.
      const list = (await tim.client.get('/chores').expect(200)).body;
      expect(list[0].state.suggestion.medianDays).toBe(10);

      const accepted = await tim.client.post(`/chores/${chore.id}/suggestion/accept`).expect(200);
      expect(accepted.body).toMatchObject({ intervalCount: 10, intervalUnit: 'DAY' });
      expect(accepted.body.state.suggestion).toBeNull();
      expect(accepted.body.state.dueOn).toBe('2026-09-20');
      await tim.client.post(`/chores/${chore.id}/suggestion/accept`).expect(409);
    });

    it('a dismissed suggestion stays away until five more completions exist', async () => {
      const chore = await createChore(tim, { startDate: '2026-08-01' });
      await doneEvery(chore.id, every10);
      t.clock.set('2026-09-10T18:00:00.000Z');
      const dismissed = await tim.client.post(`/chores/${chore.id}/suggestion/dismiss`).expect(200);
      expect(dismissed.body.state.suggestion).toBeNull();
      expect(dismissed.body.intervalCount).toBe(1);

      await doneEvery(chore.id, ['2026-09-20', '2026-09-30', '2026-10-10', '2026-10-20']);
      expect((await getChore(chore.id)).state.suggestion).toBeNull();
      await doneEvery(chore.id, ['2026-10-30']);
      expect((await getChore(chore.id)).state.suggestion).not.toBeNull();
    });
  });
});
