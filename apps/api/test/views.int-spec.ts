import { createTestApp, type TestApp } from './support/app.js';
import {
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

describe('views and calendar', () => {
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

  const names = (chores: { name: string }[]) => chores.map((c) => c.name);
  const fixedTo = (member: TestMember, extra: Record<string, unknown> = {}) => ({
    assignmentKind: 'FIXED',
    ownerMemberId: member.id,
    ...extra,
  });

  describe('today', () => {
    it("shows the caller's due and overdue chores, plus the ones open to anyone", async () => {
      await createChore(tim, fixedTo(tim, { name: 'Tim overdue', startDate: '2026-10-05' }));
      await createChore(tim, fixedTo(tim, { name: 'Tim today', startDate: '2026-10-07' }));
      await createChore(tim, fixedTo(tim, { name: 'Tim tomorrow', startDate: '2026-10-08' }));
      await createChore(
        tim,
        fixedTo(timberly, { name: 'Timberly today', startDate: '2026-10-07' }),
      );
      await createChore(tim, { name: 'Anyone today', startDate: '2026-10-07' });
      await createChore(tim, { name: 'Anyone later', startDate: '2026-10-20' });
      await createChore(tim, {
        name: 'As needed',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });

      const mine = (await tim.client.get('/views/today').expect(200)).body;
      expect(mine.today).toBe('2026-10-07');
      expect(names(mine.mine)).toEqual(['Tim overdue', 'Tim today']);
      expect(names(mine.anyone)).toEqual(['Anyone today']);

      const hers = (await timberly.client.get('/views/today').expect(200)).body;
      expect(names(hers.mine)).toEqual(['Timberly today']);
      expect(names(hers.anyone)).toEqual(['Anyone today']);
    });

    it('shows everyone the due chores of a member who does not sign in', async () => {
      const robin = await home.addNameOnly('Robin');
      await createChore(tim, {
        name: 'Feed the cat',
        startDate: '2026-10-07',
        assignmentKind: 'FIXED',
        ownerMemberId: robin.id,
      });
      await createChore(tim, {
        name: 'Tidy the toys',
        startDate: '2026-10-09',
        assignmentKind: 'FIXED',
        ownerMemberId: robin.id,
      });
      await createChore(
        tim,
        fixedTo(timberly, { name: 'Timberly today', startDate: '2026-10-07' }),
      );

      for (const member of [tim, timberly]) {
        const view = (await member.client.get('/views/today').expect(200)).body;
        // Robin cannot open a Today list of their own, so it shows for both parents.
        expect(names(view.forOthers)).toEqual(['Feed the cat']);
        expect(view.forOthers[0].state.turnMemberId).toBe(robin.id);
      }
      // A chore that is another signed-in member's stays off my list.
      const mine = (await tim.client.get('/views/today').expect(200)).body;
      expect(names(mine.mine)).toEqual([]);
      expect(names(mine.anyone)).toEqual([]);
    });

    it('a chore leaves Today once it is done, and a rotating chore moves to the other person', async () => {
      const chore = await createChore(tim, {
        name: 'Dishes',
        intervalUnit: 'DAY',
        startDate: '2026-10-07',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      expect(names((await tim.client.get('/views/today').expect(200)).body.mine)).toEqual([
        'Dishes',
      ]);
      await tim.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
      expect((await tim.client.get('/views/today').expect(200)).body.mine).toEqual([]);

      t.clock.set('2026-10-08');
      expect((await tim.client.get('/views/today').expect(200)).body.mine).toEqual([]);
      expect(names((await timberly.client.get('/views/today').expect(200)).body.mine)).toEqual([
        'Dishes',
      ]);
    });

    it('leaves out snoozed and paused chores until their new date', async () => {
      const snoozed = await createChore(
        tim,
        fixedTo(tim, { name: 'Snoozed', startDate: '2026-10-07' }),
      );
      await tim.client.put(`/chores/${snoozed.id}/snooze`, { until: '2026-10-09' }).expect(200);
      await createChore(tim, fixedTo(timberly, { name: 'Paused', startDate: '2026-10-07' }));
      await timberly.client
        .post('/away-periods', { startsOn: '2026-10-06', endsOn: '2026-10-08' })
        .expect(201);

      expect((await tim.client.get('/views/today').expect(200)).body.mine).toEqual([]);
      expect((await timberly.client.get('/views/today').expect(200)).body.mine).toEqual([]);

      t.clock.set('2026-10-09');
      expect(names((await tim.client.get('/views/today').expect(200)).body.mine)).toEqual([
        'Snoozed',
      ]);
      expect(names((await timberly.client.get('/views/today').expect(200)).body.mine)).toEqual([
        'Paused',
      ]);
    });
  });

  describe('areas', () => {
    it('gives each area an urgency level and lists its chores, most urgent first', async () => {
      const areas = (await tim.client.get('/areas').expect(200)).body;
      const kitchen = areas[0];
      const bathroom = areas[1];
      // Weekly chores: one overdue (capped at 1), one due today (1), one 2 days into 7.
      await createChore(tim, { name: 'Overdue', areaId: kitchen.id, startDate: '2026-10-01' });
      await createChore(tim, { name: 'Due today', areaId: kitchen.id, startDate: '2026-10-07' });
      const fresh = await createChore(tim, {
        name: 'Fresh',
        areaId: kitchen.id,
        startDate: '2026-10-05',
      });
      await tim.client
        .post(`/chores/${fresh.id}/completions`, { doneOn: '2026-10-05' })
        .expect(201);
      await createChore(tim, { name: 'No area', startDate: '2026-10-20' });
      await createChore(tim, {
        name: 'As needed',
        areaId: bathroom.id,
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });

      const view = (await tim.client.get('/views/areas').expect(200)).body;
      expect(view.map((v: { area: { name: string } | null }) => v.area?.name ?? null)).toEqual([
        'Kitchen',
        'Bathroom',
        'Bedroom',
        'Living room',
        'Laundry',
        'Whole home',
        null,
      ]);

      const k = view[0];
      expect(names(k.chores)).toEqual(['Overdue', 'Due today', 'Fresh']);
      expect(k.overdueCount).toBe(1);
      // (1 + 1 + 2/7) / 3
      expect(k.urgency).toBeCloseTo((1 + 1 + 2 / 7) / 3, 2);

      const b = view[1];
      expect(names(b.chores)).toEqual(['As needed']);
      expect(b.urgency).toBeNull();
      expect(view[2]).toMatchObject({ chores: [], urgency: null, overdueCount: 0 });
      expect(names(view[6].chores)).toEqual(['No area']);
    });

    it('leaves out finished one-time tasks and archived chores', async () => {
      const [kitchen] = (await tim.client.get('/areas').expect(200)).body;
      const task = await createChore(tim, {
        name: 'Task',
        areaId: kitchen.id,
        repeatKind: 'ONE_TIME',
      });
      await tim.client.post(`/chores/${task.id}/completions`, {}).expect(201);
      const gone = await createChore(tim, { name: 'Gone', areaId: kitchen.id });
      await tim.client.delete(`/chores/${gone.id}`).expect(204);
      const view = (await tim.client.get('/views/areas').expect(200)).body;
      expect(view[0].chores).toEqual([]);
    });
  });

  describe('tags', () => {
    it('groups chores due soon by tag, with a chore under each of its tags', async () => {
      const tags = (await tim.client.get('/tags').expect(200)).body;
      const dust = tags.find((x: { name: string }) => x.name === 'dust');
      const vacuum = tags.find((x: { name: string }) => x.name === 'vacuum');
      await createChore(tim, {
        name: 'Both',
        tagIds: [dust.id, vacuum.id],
        startDate: '2026-10-09',
      });
      await createChore(tim, {
        name: 'Vacuum only',
        tagIds: [vacuum.id],
        startDate: '2026-10-05',
      });
      await createChore(tim, {
        name: 'Vacuum far off',
        tagIds: [vacuum.id],
        startDate: '2026-11-20',
      });
      await createChore(tim, { name: 'Untagged', startDate: '2026-10-14' });

      const view = (await tim.client.get('/views/tags').expect(200)).body;
      expect(view.map((v: { tag: { name: string } | null }) => v.tag?.name ?? null)).toEqual([
        'dust',
        'vacuum',
        null,
      ]);
      expect(names(view[0].chores)).toEqual(['Both']);
      expect(names(view[1].chores)).toEqual(['Vacuum only', 'Both']);
      expect(names(view[2].chores)).toEqual(['Untagged']);

      const wider = (await tim.client.get('/views/tags?days=60').expect(200)).body;
      expect(names(wider[1].chores)).toEqual(['Vacuum only', 'Both', 'Vacuum far off']);
    });
  });

  describe('as needed', () => {
    it('lists the chores with no due date', async () => {
      await createChore(tim, { name: 'Weekly' });
      await createChore(tim, {
        name: 'Kettle',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      await createChore(tim, {
        name: 'Bins',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });
      const view = (await tim.client.get('/views/as-needed').expect(200)).body;
      expect(names(view)).toEqual(['Bins', 'Kettle']);
    });
  });

  describe('calendar', () => {
    const feed = async (member: TestMember, query: string) =>
      (await member.client.get(`/calendar?${query}`).expect(200)).body;
    const brief = (entries: { date: string; choreName: string; kind: string }[]) =>
      entries.map((e) => `${e.date} ${e.choreName} ${e.kind}`);
    const october = 'from=2026-10-01&to=2026-10-31';

    it('shows each chore on its effective due date', async () => {
      await createChore(tim, fixedTo(tim, { name: 'Overdue', startDate: '2026-10-05' }));
      await createChore(tim, fixedTo(timberly, { name: 'Upcoming', startDate: '2026-10-12' }));
      await createChore(tim, { name: 'Next month', startDate: '2026-11-03' });
      await createChore(tim, {
        name: 'Never',
        repeatKind: 'AS_NEEDED',
        intervalCount: null,
        intervalUnit: null,
      });

      const res = await feed(tim, october);
      expect(res).toMatchObject({ from: '2026-10-01', to: '2026-10-31', today: '2026-10-07' });
      expect(brief(res.entries)).toEqual(['2026-10-05 Overdue DUE', '2026-10-12 Upcoming DUE']);
      expect(res.entries[0]).toMatchObject({
        status: 'OVERDUE',
        memberIds: [tim.id],
        frequency: 'WEEKLY',
      });
      expect(res.entries[1]).toMatchObject({ status: 'UPCOMING', memberIds: [timberly.id] });
    });

    it('adds projected repeats only when asked', async () => {
      await createChore(tim, {
        name: 'Weekly',
        startDate: '2026-10-12',
        recurrenceBasis: 'DUE_DATE',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      expect(brief((await feed(tim, october)).entries)).toEqual(['2026-10-12 Weekly DUE']);

      const withProjected = await feed(tim, `${october}&showProjected=true`);
      expect(brief(withProjected.entries)).toEqual([
        '2026-10-12 Weekly DUE',
        '2026-10-19 Weekly PROJECTED',
        '2026-10-26 Weekly PROJECTED',
      ]);
      // The projected turns alternate.
      expect(withProjected.entries.map((e: { memberIds: string[] }) => e.memberIds[0])).toEqual([
        tim.id,
        timberly.id,
        tim.id,
      ]);
    });

    it('adds completed chores only when asked, showing who did them', async () => {
      const chore = await createChore(tim, {
        name: 'Weekly',
        startDate: '2026-10-05',
        estimatedMinutes: 20,
      });
      const done = await timberly.client
        .post(`/chores/${chore.id}/completions`, { doneOn: '2026-10-06', actualMinutes: 30 })
        .expect(201);

      expect(brief((await feed(tim, october)).entries)).toEqual(['2026-10-13 Weekly DUE']);
      const withCompleted = await feed(tim, `${october}&showCompleted=true`);
      expect(brief(withCompleted.entries)).toEqual([
        '2026-10-06 Weekly COMPLETED',
        '2026-10-13 Weekly DUE',
      ]);
      expect(withCompleted.entries[0]).toMatchObject({
        memberIds: [timberly.id],
        completionId: done.body.completion.id,
        estimatedMinutes: 30,
      });
    });

    it('filters by whose, keeping "anyone" chores for everyone', async () => {
      await createChore(tim, fixedTo(tim, { name: 'Tim', startDate: '2026-10-12' }));
      await createChore(tim, fixedTo(timberly, { name: 'Timberly', startDate: '2026-10-12' }));
      await createChore(tim, { name: 'Anyone', startDate: '2026-10-12' });
      const namesOf = async (member: TestMember, query: string) =>
        (await feed(member, `${october}&${query}`)).entries.map(
          (e: { choreName: string }) => e.choreName,
        );

      expect(await namesOf(tim, 'whose=everyone')).toEqual(['Anyone', 'Tim', 'Timberly']);
      expect(await namesOf(tim, 'whose=me')).toEqual(['Anyone', 'Tim']);
      expect(await namesOf(timberly, 'whose=me')).toEqual(['Anyone', 'Timberly']);
      expect(await namesOf(tim, `whose=${timberly.id}`)).toEqual(['Anyone', 'Timberly']);
    });

    it('filters by frequency, time frame, area, tag, project, and minutes', async () => {
      const areas = (await tim.client.get('/areas').expect(200)).body;
      const tags = (await tim.client.get('/tags').expect(200)).body;
      const project = (await tim.client.post('/projects', { name: 'Garage' }).expect(201)).body;
      await createChore(tim, {
        name: 'Daily',
        intervalUnit: 'DAY',
        startDate: '2026-10-07',
        estimatedMinutes: 5,
      });
      await createChore(tim, {
        name: 'Weekly',
        startDate: '2026-10-05',
        estimatedMinutes: 20,
        areaId: areas[0].id,
        tagIds: [tags[0].id],
      });
      await createChore(tim, {
        name: 'Monthly',
        intervalUnit: 'MONTH',
        startDate: '2026-10-25',
        estimatedMinutes: 45,
        areaId: areas[1].id,
      });
      await createChore(tim, {
        name: 'Task',
        repeatKind: 'ONE_TIME',
        startDate: '2026-10-17',
        projectId: project.id,
      });
      const namesOf = async (query: string) =>
        (await feed(tim, `${october}&${query}`)).entries.map(
          (e: { choreName: string }) => e.choreName,
        );

      expect(await namesOf('')).toEqual(['Weekly', 'Daily', 'Task', 'Monthly']);
      expect(await namesOf('hideFrequencies=DAILY')).toEqual(['Weekly', 'Task', 'Monthly']);
      expect(await namesOf('hideFrequencies=DAILY,WEEKLY,ONE_TIME')).toEqual(['Monthly']);
      expect(await namesOf('timeframe=OVERDUE')).toEqual(['Weekly']);
      expect(await namesOf('timeframe=NEXT_7')).toEqual(['Weekly', 'Daily']);
      expect(await namesOf('timeframe=NEXT_30')).toEqual(['Weekly', 'Daily', 'Task', 'Monthly']);
      expect(await namesOf(`areaIds=${areas[0].id}`)).toEqual(['Weekly']);
      expect(await namesOf(`areaIds=${areas[0].id},${areas[1].id}`)).toEqual(['Weekly', 'Monthly']);
      expect(await namesOf(`tagIds=${tags[0].id}`)).toEqual(['Weekly']);
      expect(await namesOf(`projectIds=${project.id}`)).toEqual(['Task']);
      expect(await namesOf('minMinutes=20')).toEqual(['Weekly', 'Monthly']);
    });

    it('shows project steps planned for days, filtered like chores, beside them or alone', async () => {
      await createChore(tim, fixedTo(tim, { name: 'Vacuum', startDate: '2026-10-09' }));
      const areas = (await tim.client.get('/areas').expect(200)).body as { id: string }[];
      const tags = (await tim.client.get('/tags').expect(200)).body as { id: string }[];
      const parent = (await tim.client.post('/projects', { name: 'House' }).expect(201)).body;
      const hall = (
        await tim.client
          .post('/projects', {
            name: 'Paint the hall',
            parentProjectId: parent.id,
            areaId: areas[0]?.id,
            tagIds: [tags[0]?.id],
            steps: [
              { name: 'Tape', plannedOn: '2026-10-05', memberIds: [timberly.id] },
              {
                name: 'Paint',
                plannedOn: '2026-10-10',
                estimatedMinutes: 90,
                areaId: areas[1]?.id,
              },
              { name: 'Clean up', plannedOn: '2026-10-11' },
              { name: 'Someday' },
            ],
          })
          .expect(201)
      ).body;
      await tim.client.patch(`/project-steps/${hall.steps[2].id}`, { done: true }).expect(200);
      // Not shown: templates, archived projects, and a done project's unfinished steps.
      await tim.client.post(`/projects/${hall.id}/copy`, { asTemplate: true }).expect(201);
      const shelved = (
        await tim.client
          .post('/projects', {
            name: 'Shelved',
            steps: [{ name: 'Shelf', plannedOn: '2026-10-12' }],
          })
          .expect(201)
      ).body;
      await tim.client.patch(`/projects/${shelved.id}`, { archived: true }).expect(200);
      await tim.client
        .post('/projects', {
          name: 'Finished',
          status: 'DONE',
          steps: [{ name: 'Leftover', plannedOn: '2026-10-13' }],
        })
        .expect(201);

      const stepsOf = (body: { steps: { date: string; stepName: string; done: boolean }[] }) =>
        body.steps.map((s) => `${s.date} ${s.stepName}${s.done ? ' done' : ''}`);
      const all = await feed(tim, october);
      expect(brief(all.entries)).toEqual(['2026-10-09 Vacuum DUE']);
      expect(stepsOf(all)).toEqual(['2026-10-05 Tape', '2026-10-10 Paint']);
      expect(all.steps[0]).toMatchObject({
        projectName: 'Paint the hall',
        projectId: hall.id,
        memberIds: [timberly.id],
        // Its project's area and tags, having none of its own.
        areaId: areas[0]?.id,
        tagIds: [tags[0]?.id],
      });
      expect(all.steps[1]).toMatchObject({ areaId: areas[1]?.id, estimatedMinutes: 90 });

      expect(stepsOf(await feed(tim, `${october}&showCompleted=true`))).toEqual([
        '2026-10-05 Tape',
        '2026-10-10 Paint',
        '2026-10-11 Clean up done',
      ]);
      // Chores only, or projects only.
      const choresOnly = await feed(tim, `${october}&source=chores`);
      expect([brief(choresOnly.entries), choresOnly.steps]).toEqual([
        ['2026-10-09 Vacuum DUE'],
        [],
      ]);
      const projectsOnly = await feed(tim, `${october}&source=projects`);
      expect([projectsOnly.entries, stepsOf(projectsOnly)]).toEqual([
        [],
        ['2026-10-05 Tape', '2026-10-10 Paint'],
      ]);
      // The same filters as chores: whose, area, project and the ones inside it, minutes, timeframe.
      expect(stepsOf(await feed(tim, `${october}&whose=me`))).toEqual(['2026-10-10 Paint']);
      expect(stepsOf(await feed(timberly, `${october}&whose=me`))).toEqual([
        '2026-10-05 Tape',
        '2026-10-10 Paint',
      ]);
      expect(stepsOf(await feed(tim, `${october}&areaIds=${areas[1]?.id}`))).toEqual([
        '2026-10-10 Paint',
      ]);
      expect(stepsOf(await feed(tim, `${october}&projectIds=${parent.id}`))).toEqual([
        '2026-10-05 Tape',
        '2026-10-10 Paint',
      ]);
      expect(stepsOf(await feed(tim, `${october}&minMinutes=60`))).toEqual(['2026-10-10 Paint']);
      expect(stepsOf(await feed(tim, `${october}&timeframe=OVERDUE`))).toEqual(['2026-10-05 Tape']);
      await tim.client.get(`/calendar?${october}&source=garden`).expect(400);
    });

    it('validates the range and the filters', async () => {
      await tim.client.get('/calendar').expect(400);
      await tim.client.get('/calendar?from=2026-10-31&to=2026-10-01').expect(400);
      await tim.client.get('/calendar?from=2026-01-01&to=2028-01-01').expect(400);
      await tim.client.get(`/calendar?${october}&hideFrequencies=HOURLY`).expect(400);
      await tim.client.get(`/calendar?${october}&timeframe=SOMEDAY`).expect(400);
    });

    it('saves filters per person, starting from the defaults', async () => {
      const defaults = (await tim.client.get('/me/calendar-filter').expect(200)).body;
      expect(defaults).toEqual({
        source: 'all',
        whose: 'everyone',
        showCompleted: false,
        showProjected: false,
        hideFrequencies: [],
        timeframe: 'ALL',
        areaIds: [],
        tagIds: [],
        projectIds: [],
        minMinutes: null,
      });

      const saved = await tim.client
        .put('/me/calendar-filter', {
          whose: 'me',
          hideFrequencies: ['DAILY'],
          showProjected: true,
          minMinutes: 10,
        })
        .expect(200);
      expect(saved.body).toMatchObject({
        whose: 'me',
        hideFrequencies: ['DAILY'],
        showProjected: true,
        minMinutes: 10,
      });
      expect((await tim.client.get('/me/calendar-filter').expect(200)).body).toEqual(saved.body);
      // Timberly's are untouched.
      expect((await timberly.client.get('/me/calendar-filter').expect(200)).body).toEqual(defaults);

      await tim.client.put('/me/calendar-filter', { timeframe: 'SOMEDAY' }).expect(400);
    });
  });
});
