import { createTestApp, type TestApp } from './support/app.js';
import { choreBody, createChore, createHousehold, type TestHousehold } from './support/factory.js';

// Today is Wednesday October 7, 2026 in the test household's time zone.

describe('chores', () => {
  let t: TestApp;
  let home: TestHousehold;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
    home = await createHousehold(t);
  });

  describe('creating', () => {
    it('creates an interval chore, defaulting to counting from completion', async () => {
      const chore = await createChore(home.admin, {
        estimatedMinutes: 20,
        notes: ' Under the sofa too ',
      });
      expect(chore).toMatchObject({
        name: 'Vacuum living room',
        notes: 'Under the sofa too',
        estimatedMinutes: 20,
        ownEstimatedMinutes: 20,
        repeatKind: 'INTERVAL',
        intervalCount: 1,
        intervalUnit: 'WEEK',
        recurrenceBasis: 'COMPLETION_DATE',
        weekdays: [],
        months: [],
        assignmentKind: 'ANYONE',
        ownerMemberId: null,
        rotation: [],
        onCalendar: false,
        frequency: 'WEEKLY',
        archivedAt: null,
        subtasks: [],
        recentCompletions: [],
      });
      expect(chore.state).toMatchObject({
        dueOn: '2026-10-05',
        effectiveDueOn: '2026-10-05',
        status: 'OVERDUE',
        turnMemberId: null,
        lastDoneOn: null,
        lastDoneBy: [],
      });
    });

    it('creates each fixed-schedule pattern', async () => {
      const weekdays = await createChore(home.admin, {
        name: 'Trash night',
        repeatKind: 'WEEKDAYS',
        weekdays: [4, 1],
        startDate: '2026-10-07',
      });
      expect(weekdays.weekdays).toEqual([1, 4]);
      expect(weekdays.intervalCount).toBeNull();
      expect(weekdays.state.dueOn).toBe('2026-10-08');
      expect(weekdays.frequency).toBe('WEEKLY');

      const dayOfMonth = await createChore(home.admin, {
        name: 'Pay rent',
        repeatKind: 'DAY_OF_MONTH',
        dayOfMonth: 1,
        startDate: '2026-10-07',
      });
      expect(dayOfMonth.state.dueOn).toBe('2026-11-01');
      expect(dayOfMonth.onCalendar).toBe(true);
      expect(dayOfMonth.frequency).toBe('MONTHLY');

      const nth = await createChore(home.admin, {
        name: 'Deep clean',
        repeatKind: 'NTH_WEEKDAY',
        nthWeek: 1,
        nthWeekday: 6,
        months: [10, 4],
        startDate: '2026-10-07',
      });
      expect(nth.months).toEqual([4, 10]);
      expect(nth.state.dueOn).toBe('2027-04-03');
      expect(nth.frequency).toBe('RARELY');
    });

    it('creates as-needed and one-time chores', async () => {
      const asNeeded = await createChore(home.admin, {
        name: 'Descale the kettle',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      expect(asNeeded.state).toMatchObject({ status: 'NO_DATE', dueOn: null, urgency: null });
      expect(asNeeded.frequency).toBeNull();

      const oneTime = await createChore(home.admin, {
        name: 'Sort the shelves',
        repeatKind: 'ONE_TIME',
        startDate: '2026-10-17',
      });
      expect(oneTime.state).toMatchObject({ status: 'UPCOMING', dueOn: '2026-10-17' });
      expect(oneTime.onCalendar).toBe(true);
      expect(oneTime.frequency).toBe('ONE_TIME');
      // Fields the kind does not use are cleared, even though they were sent.
      expect(oneTime.intervalCount).toBeNull();
    });

    it('creates fixed and rotating chores', async () => {
      const timberly = await home.addMember('Timberly');
      const fixed = await createChore(home.admin, {
        assignmentKind: 'FIXED',
        ownerMemberId: timberly.id,
      });
      expect(fixed.state.turnMemberId).toBe(timberly.id);

      const rotating = await createChore(home.admin, {
        assignmentKind: 'ROTATING',
        rotationMemberIds: [timberly.id, home.admin.id],
      });
      expect(rotating).toMatchObject({
        rotationRule: 'IN_TURN',
        ownerMemberId: timberly.id,
        rotation: [
          { memberId: timberly.id, position: 0 },
          { memberId: home.admin.id, position: 1 },
        ],
      });
      expect(rotating.state.turnMemberId).toBe(timberly.id);
    });

    it('creates a chore with area, project, tags, and subtasks', async () => {
      const [kitchen] = (await home.admin.client.get('/areas').expect(200)).body;
      const tags = (await home.admin.client.get('/tags').expect(200)).body;
      const project = (
        await home.admin.client.post('/projects', { name: 'Spring clean' }).expect(201)
      ).body;
      const chore = await createChore(home.admin, {
        name: 'Clean the bathroom',
        estimatedMinutes: 60,
        areaId: kitchen.id,
        projectId: project.id,
        tagIds: [tags[0].id, tags[1].id],
        subtasks: [
          { name: 'Clean the toilet', estimatedMinutes: 10, notes: 'Brush is under the sink' },
          { name: 'Clean the sink', estimatedMinutes: 5 },
          { name: 'Empty the bin' },
        ],
      });
      expect(chore.areaId).toBe(kitchen.id);
      expect(chore.projectId).toBe(project.id);
      expect(chore.tagIds).toEqual([tags[0].id, tags[1].id].sort());
      expect(chore.subtasks.map((s: { name: string }) => s.name)).toEqual([
        'Clean the toilet',
        'Clean the sink',
        'Empty the bin',
      ]);
      expect(chore.subtasks[0]).toMatchObject({
        position: 0,
        ticked: false,
        notes: 'Brush is under the sink',
      });
      // The estimate is the sum of the subtasks that have minutes, not the chore's own 60.
      expect(chore.estimatedMinutes).toBe(15);
      expect(chore.ownEstimatedMinutes).toBe(60);
      expect(chore.subtaskCount).toBe(3);
    });

    it('lets the "on calendar" default be overridden', async () => {
      const on = await createChore(home.admin, { onCalendar: true });
      expect(on.onCalendar).toBe(true);
      const off = await createChore(home.admin, { repeatKind: 'ONE_TIME', onCalendar: false });
      expect(off.onCalendar).toBe(false);
    });
  });

  describe('validation', () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['an empty name', { name: '  ' }, 'name'],
      ['a date that does not exist', { startDate: '2026-02-30' }, 'startDate'],
      ['an unknown repeat kind', { repeatKind: 'FORTNIGHTLY' }, 'repeatKind'],
      ['an interval with no count', { intervalCount: null }, 'intervalCount'],
      ['an interval of zero', { intervalCount: 0 }, 'intervalCount'],
      ['weekdays with none picked', { repeatKind: 'WEEKDAYS', weekdays: [] }, 'weekdays'],
      ['a weekday of 8', { repeatKind: 'WEEKDAYS', weekdays: [8] }, 'weekdays'],
      ['day 32 of the month', { repeatKind: 'DAY_OF_MONTH', dayOfMonth: 32 }, 'dayOfMonth'],
      ['a fifth week', { repeatKind: 'NTH_WEEKDAY', nthWeek: 5, nthWeekday: 1 }, 'nthWeek'],
      ['month 13', { months: [13] }, 'months'],
      ['a fixed chore with no owner', { assignmentKind: 'FIXED' }, 'ownerMemberId'],
      [
        'a rotation with no members',
        { assignmentKind: 'ROTATING', rotationMemberIds: [] },
        'rotationMemberIds',
      ],
      ['negative minutes', { estimatedMinutes: -5 }, 'estimatedMinutes'],
      ['an unknown field', { householdId: 'x' }, 'householdId'],
    ];

    it.each(cases)('rejects %s', async (_label, overrides, field) => {
      const res = await home.admin.client.post('/chores', choreBody(overrides)).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(field);
      expect(await t.prisma.chore.count()).toBe(0);
    });

    it('refuses an area, tag, project, or member from another household', async () => {
      const other = await createHousehold(t);
      const [otherArea] = (await other.admin.client.get('/areas').expect(200)).body;
      const [otherTag] = (await other.admin.client.get('/tags').expect(200)).body;
      const otherProject = (
        await other.admin.client.post('/projects', { name: 'Theirs' }).expect(201)
      ).body;

      await home.admin.client.post('/chores', choreBody({ areaId: otherArea.id })).expect(404);
      await home.admin.client.post('/chores', choreBody({ tagIds: [otherTag.id] })).expect(404);
      await home.admin.client
        .post('/chores', choreBody({ projectId: otherProject.id }))
        .expect(404);
      await home.admin.client
        .post('/chores', choreBody({ assignmentKind: 'FIXED', ownerMemberId: other.admin.id }))
        .expect(404);
      await home.admin.client
        .post(
          '/chores',
          choreBody({
            assignmentKind: 'ROTATING',
            rotationMemberIds: [home.admin.id, other.admin.id],
          }),
        )
        .expect(404);
      expect(await t.prisma.chore.count()).toBe(0);
    });
  });

  describe('updating', () => {
    it('changes only the fields that are sent', async () => {
      const chore = await createChore(home.admin, { estimatedMinutes: 20, notes: 'Notes' });
      const res = await home.admin.client
        .patch(`/chores/${chore.id}`, { name: 'Hoover' })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Hoover',
        estimatedMinutes: 20,
        notes: 'Notes',
        intervalCount: 1,
        intervalUnit: 'WEEK',
      });
    });

    it('clears a field sent as null', async () => {
      const [kitchen] = (await home.admin.client.get('/areas').expect(200)).body;
      const chore = await createChore(home.admin, {
        estimatedMinutes: 20,
        notes: 'Notes',
        areaId: kitchen.id,
      });
      const res = await home.admin.client
        .patch(`/chores/${chore.id}`, { estimatedMinutes: null, notes: null, areaId: null })
        .expect(200);
      expect(res.body).toMatchObject({ estimatedMinutes: null, notes: null, areaId: null });
    });

    it('checks the chore as it will be after the change', async () => {
      const chore = await createChore(home.admin);
      // Switching to weekdays without picking any days is refused.
      const bad = await home.admin.client
        .patch(`/chores/${chore.id}`, { repeatKind: 'WEEKDAYS' })
        .expect(400);
      expect(bad.body.details[0].field).toBe('weekdays');

      const ok = await home.admin.client
        .patch(`/chores/${chore.id}`, { repeatKind: 'WEEKDAYS', weekdays: [2] })
        .expect(200);
      expect(ok.body).toMatchObject({
        repeatKind: 'WEEKDAYS',
        weekdays: [2],
        intervalCount: null,
        intervalUnit: null,
        recurrenceBasis: null,
      });
    });

    it('changes the interval and recurrence basis', async () => {
      const chore = await createChore(home.admin);
      const res = await home.admin.client
        .patch(`/chores/${chore.id}`, {
          intervalCount: 3,
          intervalUnit: 'MONTH',
          recurrenceBasis: 'DUE_DATE',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        intervalCount: 3,
        intervalUnit: 'MONTH',
        recurrenceBasis: 'DUE_DATE',
        frequency: 'RARELY',
      });
    });

    it('replaces tags', async () => {
      const tags = (await home.admin.client.get('/tags').expect(200)).body;
      const chore = await createChore(home.admin, { tagIds: [tags[0].id] });
      const res = await home.admin.client
        .patch(`/chores/${chore.id}`, { tagIds: [tags[1].id, tags[2].id] })
        .expect(200);
      expect(res.body.tagIds).toEqual([tags[1].id, tags[2].id].sort());
      const none = await home.admin.client.patch(`/chores/${chore.id}`, { tagIds: [] }).expect(200);
      expect(none.body.tagIds).toEqual([]);
    });

    it('moves between assignment kinds, keeping the rotation list consistent', async () => {
      const timberly = await home.addMember('Timberly');
      const chore = await createChore(home.admin);

      const needsMembers = await home.admin.client
        .patch(`/chores/${chore.id}`, { assignmentKind: 'ROTATING' })
        .expect(400);
      expect(needsMembers.body.details[0].field).toBe('rotationMemberIds');

      const rotating = await home.admin.client
        .patch(`/chores/${chore.id}`, {
          assignmentKind: 'ROTATING',
          rotationRule: 'FEWEST_DONE',
          rotationMemberIds: [home.admin.id, timberly.id],
        })
        .expect(200);
      expect(rotating.body.rotation).toHaveLength(2);
      expect(rotating.body.rotationRule).toBe('FEWEST_DONE');

      // Changing only the rule keeps the stored members.
      const ruleOnly = await home.admin.client
        .patch(`/chores/${chore.id}`, { rotationRule: 'IN_TURN' })
        .expect(200);
      expect(ruleOnly.body.rotation).toHaveLength(2);
      expect(ruleOnly.body.rotationRule).toBe('IN_TURN');

      const fixed = await home.admin.client
        .patch(`/chores/${chore.id}`, { assignmentKind: 'FIXED', ownerMemberId: timberly.id })
        .expect(200);
      expect(fixed.body).toMatchObject({
        rotation: [],
        rotationRule: null,
        ownerMemberId: timberly.id,
      });

      const anyone = await home.admin.client
        .patch(`/chores/${chore.id}`, { assignmentKind: 'ANYONE' })
        .expect(200);
      expect(anyone.body).toMatchObject({ rotation: [], ownerMemberId: null });
    });

    it('sets the rotation in one call', async () => {
      const timberly = await home.addMember('Timberly');
      const sam = await home.addMember('Sam');
      const chore = await createChore(home.admin);
      const res = await home.admin.client
        .put(`/chores/${chore.id}/rotation`, {
          memberIds: [sam.id, timberly.id],
          rule: 'FEWEST_DONE',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        assignmentKind: 'ROTATING',
        rotationRule: 'FEWEST_DONE',
        ownerMemberId: sam.id,
        rotation: [
          { memberId: sam.id, position: 0 },
          { memberId: timberly.id, position: 1 },
        ],
      });
      await home.admin.client
        .put(`/chores/${chore.id}/rotation`, { memberIds: [], rule: 'IN_TURN' })
        .expect(400);
    });

    it('a new start date later than the history restarts the schedule', async () => {
      const chore = await createChore(home.admin);
      await home.admin.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
      const res = await home.admin.client
        .patch(`/chores/${chore.id}`, { startDate: '2026-12-01' })
        .expect(200);
      expect(res.body.state.dueOn).toBe('2026-12-01');
    });

    it('archives and restores', async () => {
      const chore = await createChore(home.admin);
      await home.admin.client.delete(`/chores/${chore.id}`).expect(204);
      expect((await home.admin.client.get('/chores').expect(200)).body).toHaveLength(0);
      const archived = (await home.admin.client.get('/chores?archived=true').expect(200)).body;
      expect(archived).toHaveLength(1);
      expect(archived[0].archivedAt).not.toBeNull();

      const restored = await home.admin.client
        .patch(`/chores/${chore.id}`, { archived: false })
        .expect(200);
      expect(restored.body.archivedAt).toBeNull();
      expect((await home.admin.client.get('/chores').expect(200)).body).toHaveLength(1);
    });

    it('returns 404 for a chore that does not exist', async () => {
      await home.admin.client.get('/chores/nope').expect(404);
      await home.admin.client.patch('/chores/nope', { name: 'x' }).expect(404);
      await home.admin.client.delete('/chores/nope').expect(404);
    });
  });

  describe('subtasks', () => {
    it('adds, changes, reorders, and removes subtasks', async () => {
      const chore = await createChore(home.admin, { name: 'Clean the bathroom' });
      const toilet = (
        await home.admin.client
          .post(`/chores/${chore.id}/subtasks`, { name: 'Toilet', estimatedMinutes: 10 })
          .expect(201)
      ).body;
      const sink = (
        await home.admin.client.post(`/chores/${chore.id}/subtasks`, { name: 'Sink' }).expect(201)
      ).body;
      const floor = (
        await home.admin.client
          .post(`/chores/${chore.id}/subtasks`, { name: 'Floor', estimatedMinutes: 15 })
          .expect(201)
      ).body;
      expect([toilet.position, sink.position, floor.position]).toEqual([0, 1, 2]);

      const changed = await home.admin.client
        .patch(`/subtasks/${sink.id}`, {
          name: 'Sink and mirror',
          estimatedMinutes: 5,
          notes: 'Glass cleaner',
        })
        .expect(200);
      expect(changed.body).toMatchObject({
        name: 'Sink and mirror',
        estimatedMinutes: 5,
        notes: 'Glass cleaner',
      });

      const reordered = await home.admin.client
        .put(`/chores/${chore.id}/subtasks/order`, { subtaskIds: [floor.id, toilet.id, sink.id] })
        .expect(200);
      expect(reordered.body.map((s: { name: string }) => s.name)).toEqual([
        'Floor',
        'Toilet',
        'Sink and mirror',
      ]);

      await home.admin.client
        .put(`/chores/${chore.id}/subtasks/order`, { subtaskIds: [floor.id, toilet.id] })
        .expect(400);

      await home.admin.client.delete(`/subtasks/${toilet.id}`).expect(204);
      const detail = (await home.admin.client.get(`/chores/${chore.id}`).expect(200)).body;
      expect(detail.subtasks).toHaveLength(2);
      expect(detail.estimatedMinutes).toBe(20);
    });

    it('ticks and unticks, recording who ticked', async () => {
      const timberly = await home.addMember('Timberly');
      const chore = await createChore(home.admin, {
        subtasks: [{ name: 'Toilet' }, { name: 'Sink' }],
      });
      const [toilet] = chore.subtasks;

      const ticked = await timberly.client.put(`/subtasks/${toilet.id}/tick`).expect(200);
      expect(ticked.body).toMatchObject({ ticked: true, tickedByMemberId: timberly.id });
      const list = (await home.admin.client.get('/chores').expect(200)).body;
      expect(list[0]).toMatchObject({ subtaskCount: 2, subtasksTicked: 1 });

      const unticked = await timberly.client.delete(`/subtasks/${toilet.id}/tick`).expect(200);
      expect(unticked.body).toMatchObject({
        ticked: false,
        tickedAt: null,
        tickedByMemberId: null,
      });
    });

    it('a subtask has no subtasks, schedule, or assignment of its own', async () => {
      const chore = await createChore(home.admin);
      const res = await home.admin.client
        .post(`/chores/${chore.id}/subtasks`, { name: 'Toilet', subtasks: [{ name: 'Rim' }] })
        .expect(400);
      expect(res.body.details[0].field).toBe('subtasks');
      await home.admin.client
        .post(`/chores/${chore.id}/subtasks`, { name: 'Toilet', ownerMemberId: home.admin.id })
        .expect(400);
    });
  });

  describe('listing', () => {
    async function seed() {
      const timberly = await home.addMember('Timberly');
      const areas = (await home.admin.client.get('/areas').expect(200)).body;
      const tags = (await home.admin.client.get('/tags').expect(200)).body;
      const kitchen = areas[0];
      const bathroom = areas[1];
      const vacuum = tags.find((x: { name: string }) => x.name === 'vacuum');
      const a = await createChore(home.admin, {
        name: 'Alpha',
        startDate: '2026-10-09',
        estimatedMinutes: 30,
        areaId: bathroom.id,
        assignmentKind: 'FIXED',
        ownerMemberId: timberly.id,
      });
      const b = await createChore(home.admin, {
        name: 'Bravo',
        startDate: '2026-10-01',
        estimatedMinutes: 10,
        areaId: kitchen.id,
        tagIds: [vacuum.id],
        assignmentKind: 'FIXED',
        ownerMemberId: home.admin.id,
      });
      const c = await createChore(home.admin, {
        name: 'Charlie',
        startDate: '2026-10-07',
        estimatedMinutes: 20,
      });
      const d = await createChore(home.admin, {
        name: 'Delta',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      return { timberly, kitchen, bathroom, vacuum, a, b, c, d };
    }

    const names = (body: { name: string }[]) => body.map((c) => c.name);

    it('sorts by due date by default, with undated chores last', async () => {
      await seed();
      const res = await home.admin.client.get('/chores').expect(200);
      expect(names(res.body)).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta']);
      const desc = await home.admin.client.get('/chores?order=desc').expect(200);
      expect(names(desc.body)).toEqual(['Alpha', 'Charlie', 'Bravo', 'Delta']);
    });

    it('sorts by urgency, minutes, name, person, and area', async () => {
      await seed();
      const get = async (query: string) =>
        names((await home.admin.client.get(`/chores?${query}`).expect(200)).body);
      expect(await get('sort=urgency')).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta']);
      expect(await get('sort=minutes')).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta']);
      expect(await get('sort=minutes&order=desc')).toEqual(['Alpha', 'Charlie', 'Bravo', 'Delta']);
      expect(await get('sort=name&order=desc')).toEqual(['Delta', 'Charlie', 'Bravo', 'Alpha']);
      // By person: Timberly, then Tim, then the chores with no one.
      expect(await get('sort=person')).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
      // By area: Kitchen comes before Bathroom in the household's order.
      expect(await get('sort=area')).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta']);
    });

    it('sorts by last done, with never-done chores last', async () => {
      const { a, c } = await seed();
      t.clock.set('2026-10-08');
      await home.admin.client.post(`/chores/${c.id}/completions`, {}).expect(201);
      t.clock.set('2026-10-09');
      await home.admin.client.post(`/chores/${a.id}/completions`, {}).expect(201);
      const res = await home.admin.client.get('/chores?sort=lastDone&order=desc').expect(200);
      expect(names(res.body)).toEqual(['Alpha', 'Charlie', 'Bravo', 'Delta']);
    });

    it('filters by person, area, tag, status, and repeat kind', async () => {
      const { timberly, kitchen, vacuum } = await seed();
      const get = async (query: string) =>
        names((await home.admin.client.get(`/chores?${query}`).expect(200)).body);
      expect(await get('assignee=me')).toEqual(['Bravo']);
      expect(await get(`assignee=${timberly.id}`)).toEqual(['Alpha']);
      expect(await get('assignee=anyone')).toEqual(['Charlie', 'Delta']);
      expect(await get(`areaId=${kitchen.id}`)).toEqual(['Bravo']);
      expect(await get(`tagId=${vacuum.id}`)).toEqual(['Bravo']);
      expect(await get('status=OVERDUE')).toEqual(['Bravo']);
      expect(await get('status=DUE_TODAY')).toEqual(['Charlie']);
      expect(await get('status=UPCOMING')).toEqual(['Alpha']);
      expect(await get('repeatKind=AS_NEEDED')).toEqual(['Delta']);
    });

    it('filters by project', async () => {
      const project = (await home.admin.client.post('/projects', { name: 'Garage' }).expect(201))
        .body;
      await createChore(home.admin, { name: 'In', repeatKind: 'ONE_TIME', projectId: project.id });
      await createChore(home.admin, { name: 'Out' });
      const res = await home.admin.client.get(`/chores?projectId=${project.id}`).expect(200);
      expect(names(res.body)).toEqual(['In']);
    });

    it('rejects an unknown sort or status', async () => {
      await home.admin.client.get('/chores?sort=colour').expect(400);
      await home.admin.client.get('/chores?status=LATE').expect(400);
    });
  });
});
