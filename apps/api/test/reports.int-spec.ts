import { createTestApp, type TestApp } from './support/app.js';
import {
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

describe('reports', () => {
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

  const daily = (extra: Record<string, unknown>) => ({
    intervalUnit: 'DAY',
    startDate: '2026-10-01',
    ...extra,
  });
  const done = (member: TestMember, choreId: string, body: Record<string, unknown> = {}) =>
    member.client.post(`/chores/${choreId}/completions`, body).expect(201);
  const byMember = <T extends { memberId: string }>(rows: T[]) =>
    Object.fromEntries(rows.map((r) => [r.memberId, r])) as Record<string, T>;

  /**
   * A week of completions to add up by hand:
   *   Oct 5  Tim     Vacuum   est 20, no actual
   *   Oct 6  Timberly  Vacuum   est 20, actual 30
   *   Oct 6  both    Bathroom est 40, no actual      (20 each)
   *   Oct 7  Tim     Bathroom est 40, actual 50
   * Tim: 3 completions, estimated 20 + 20 + 40 = 80, actual 20 + 20 + 50 = 90.
   * Timberly: 2 completions, estimated 20 + 20 = 40, actual 30 + 20 = 50.
   */
  async function aWeek() {
    const areas = (await tim.client.get('/areas').expect(200)).body;
    const tags = (await tim.client.get('/tags').expect(200)).body;
    const vacuumTag = tags.find((x: { name: string }) => x.name === 'vacuum');
    const vacuum = await createChore(
      tim,
      daily({ name: 'Vacuum', estimatedMinutes: 20, areaId: areas[3].id, tagIds: [vacuumTag.id] }),
    );
    const bathroom = await createChore(
      tim,
      daily({ name: 'Bathroom', estimatedMinutes: 40, areaId: areas[1].id }),
    );

    t.clock.set('2026-10-05');
    await done(tim, vacuum.id);
    t.clock.set('2026-10-06');
    await done(timberly, vacuum.id, { actualMinutes: 30 });
    await done(tim, bathroom.id, { doneBy: [tim.id, timberly.id] });
    t.clock.set('2026-10-07');
    await done(tim, bathroom.id, { actualMinutes: 50 });
    return { vacuum, bathroom, areas, vacuumTag };
  }

  const week = 'from=2026-10-05&to=2026-10-11';

  describe('history', () => {
    it('adds up chores done, estimated minutes, and actual minutes per person', async () => {
      await aWeek();
      const report = (await tim.client.get(`/reports/history?${week}&groupBy=chore`).expect(200))
        .body;
      expect(report).toMatchObject({ from: '2026-10-05', to: '2026-10-11', groupBy: 'chore' });
      const members = byMember<{ memberId: string; [k: string]: unknown }>(report.members);

      expect(members[tim.id]).toMatchObject({
        choresDone: 3,
        estimatedMinutes: 80,
        actualMinutes: 90,
        usesEstimate: true,
      });
      expect(members[timberly.id]).toMatchObject({
        choresDone: 2,
        estimatedMinutes: 40,
        actualMinutes: 50,
        usesEstimate: true,
      });
    });

    it('breaks the figures down by chore, area, or tag', async () => {
      const { areas } = await aWeek();
      const groupsOf = async (groupBy: string, memberId: string) => {
        const report = (
          await tim.client.get(`/reports/history?${week}&groupBy=${groupBy}`).expect(200)
        ).body;
        return byMember<{
          memberId: string;
          groups: { label: string; key: string | null; [k: string]: unknown }[];
        }>(report.members)[memberId]?.groups;
      };

      const byChore = await groupsOf('chore', tim.id);
      expect(byChore).toEqual([
        expect.objectContaining({
          label: 'Bathroom',
          choresDone: 2,
          estimatedMinutes: 60,
          actualMinutes: 70,
          usesEstimate: true,
        }),
        expect.objectContaining({
          label: 'Vacuum',
          choresDone: 1,
          estimatedMinutes: 20,
          actualMinutes: 20,
          usesEstimate: true,
        }),
      ]);

      const byArea = await groupsOf('area', timberly.id);
      expect(byArea?.map((g) => [g.label, g.actualMinutes])).toEqual([
        ['Living room', 30],
        ['Bathroom', 20],
      ]);
      expect(byArea?.[0]?.key).toBe(areas[3].id);
      // Timberly's vacuuming has an actual time, so that group is fully measured.
      expect(byArea?.[0]?.usesEstimate).toBe(false);

      const byTag = await groupsOf('tag', tim.id);
      expect(byTag?.map((g) => [g.label, g.choresDone])).toEqual([
        ['No tag', 2],
        ['vacuum', 1],
      ]);
    });

    it('counts who did the chore, not who logged it', async () => {
      const chore = await createChore(tim, daily({ estimatedMinutes: 15 }));
      await done(tim, chore.id, { doneBy: [timberly.id] });
      const report = (await tim.client.get(`/reports/history?${week}`).expect(200)).body;
      const members = byMember<{ memberId: string; choresDone: number }>(report.members);
      expect(members[tim.id]?.choresDone).toBe(0);
      expect(members[timberly.id]?.choresDone).toBe(1);
    });

    it('includes only the chosen period, and keeps past figures when an estimate changes', async () => {
      const { vacuum } = await aWeek();
      await tim.client.patch(`/chores/${vacuum.id}`, { estimatedMinutes: 99 }).expect(200);

      const oneDay = (
        await tim.client.get('/reports/history?from=2026-10-05&to=2026-10-05').expect(200)
      ).body;
      const members = byMember<{ memberId: string; choresDone: number; estimatedMinutes: number }>(
        oneDay.members,
      );
      expect(members[tim.id]).toMatchObject({ choresDone: 1, estimatedMinutes: 20 });
      expect(members[timberly.id]).toMatchObject({ choresDone: 0, estimatedMinutes: 0 });
    });

    it('includes a name-only member and a deactivated member who did something', async () => {
      const kid = await home.addNameOnly('Kid');
      const sam = await home.addMember('Sam');
      const chore = await createChore(tim, daily({ estimatedMinutes: 10 }));
      t.clock.set('2026-10-05');
      await done(tim, chore.id, { doneBy: [kid.id] });
      t.clock.set('2026-10-06');
      await done(sam, chore.id);
      await tim.client.delete(`/members/${sam.id}`).expect(204);

      const report = (await tim.client.get(`/reports/history?${week}`).expect(200)).body;
      const members = byMember<{ memberId: string; choresDone: number }>(report.members);
      expect(members[kid.id]?.choresDone).toBe(1);
      expect(members[sam.id]?.choresDone).toBe(1);
    });

    it('validates the period', async () => {
      await tim.client.get('/reports/history').expect(400);
      await tim.client.get('/reports/history?from=2026-10-11&to=2026-10-05').expect(400);
      await tim.client.get(`/reports/history?${week}&groupBy=colour`).expect(400);
    });
  });

  describe('chores and projects together', () => {
    /**
     * The week of chores above, plus project time:
     *   Oct 6  Tim     Homelab: Rack   90 min   (step tagged "dust", area Bathroom)
     *   Oct 7  Timberly  Homelab         30 min   (project area Whole home)
     *   Oct 8  Tim     Chores app      60 min   (inside Homelab)
     *   Oct 8  Timberly  Garden          15 min
     * And one chore in the Chores app project, done by Tim on Oct 7: est 10.
     */
    async function withProjects() {
      const week = await aWeek();
      const tags = (await tim.client.get('/tags').expect(200)).body;
      const dust = tags.find((x: { name: string }) => x.name === 'dust');
      const homelab = (
        await tim.client
          .post('/projects', {
            name: 'Homelab',
            areaId: week.areas[5].id,
            steps: [{ name: 'Rack', areaId: week.areas[1].id, tagIds: [dust.id] }],
          })
          .expect(201)
      ).body;
      const app = (
        await tim.client
          .post('/projects', { name: 'Chores app', parentProjectId: homelab.id })
          .expect(201)
      ).body;
      const garden = (await tim.client.post('/projects', { name: 'Garden' }).expect(201)).body;
      const log = (
        member: TestMember,
        projectId: string,
        stepId: string | null,
        startedAt: string,
        minutes: number,
      ) =>
        member.client
          .post('/time-entries', {
            projectId,
            stepId,
            startedAt,
            endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
          })
          .expect(201);
      t.clock.set('2026-10-09');
      await log(tim, homelab.id, homelab.steps[0].id, '2026-10-06T15:00:00Z', 90);
      await log(timberly, homelab.id, null, '2026-10-07T15:00:00Z', 30);
      await log(tim, app.id, null, '2026-10-08T15:00:00Z', 60);
      await log(timberly, garden.id, null, '2026-10-08T15:00:00Z', 15);
      const appChore = await createChore(
        tim,
        daily({ name: 'Write the README', estimatedMinutes: 10, projectId: app.id }),
      );
      t.clock.set('2026-10-07');
      await done(tim, appChore.id);
      return { ...week, homelab, app, garden, dust };
    }

    const history = async (query: string) =>
      (await tim.client.get(`/reports/history?${week}&${query}`).expect(200)).body;

    it('adds project time beside chore time, counting each minute once', async () => {
      await withProjects();
      const report = await history('groupBy=chore');
      expect(report.filters).toEqual({
        source: 'all',
        memberIds: [],
        areaIds: [],
        tagIds: [],
        projectIds: [],
      });
      const members = byMember<{ memberId: string; [k: string]: unknown }>(report.members);
      // Chores: Tim 90 + 10, Timberly 50. Projects: Tim 150, Timberly 45.
      expect(members[tim.id]).toMatchObject({
        choresDone: 4,
        timeEntries: 2,
        choreMinutes: 100,
        projectMinutes: 150,
        actualMinutes: 250,
      });
      expect(members[timberly.id]).toMatchObject({
        choresDone: 2,
        timeEntries: 2,
        choreMinutes: 50,
        projectMinutes: 45,
      });
      // The bathroom done together counts once in the household's total.
      expect(report.total).toMatchObject({
        choresDone: 5,
        timeEntries: 4,
        actualMinutes: 345,
        choreMinutes: 150,
        projectMinutes: 195,
      });
      expect(report.overlapping).toBe(false);
    });

    it('shows chores or projects alone', async () => {
      await withProjects();
      expect((await history('source=chores')).total).toMatchObject({
        actualMinutes: 150,
        timeEntries: 0,
      });
      expect((await history('source=projects')).total).toMatchObject({
        actualMinutes: 195,
        choresDone: 0,
      });
    });

    it('narrows to people, areas, tags, and projects with what is inside them', async () => {
      const { areas, homelab, app, dust } = await withProjects();
      const mine = await history(`members=${tim.id}`);
      expect(mine.members.map((m: { memberId: string }) => m.memberId)).toEqual([tim.id]);
      // Tim's half of the bathroom they did together, not Timberly's.
      expect(mine.total.actualMinutes).toBe(250);

      // The Rack step's own area is the bathroom, where the bathroom chores are too.
      const bathroom = await history(`areas=${areas[1].id}`);
      expect(bathroom.total).toMatchObject({ projectMinutes: 90, choreMinutes: 90 });
      expect((await history(`tags=${dust.id}&source=projects`)).total.actualMinutes).toBe(90);

      // Homelab counts the Chores app inside it, and the chore that belongs to it.
      const lab = await history(`projects=${homelab.id}&groupBy=project`);
      expect(lab.total).toMatchObject({ projectMinutes: 180, choreMinutes: 10 });
      const groups = (memberId: string) =>
        byMember<{ memberId: string; groups: { label: string; actualMinutes: number }[] }>(
          lab.members,
        )[memberId]?.groups.map((g) => [g.label, g.actualMinutes]);
      // One project chosen: its own time, and each project inside it.
      expect(groups(tim.id)).toEqual([
        ['Homelab', 90],
        ['Chores app', 70],
      ]);
      expect(groups(timberly.id)).toEqual([['Homelab', 30]]);
      expect((await history(`projects=${app.id}`)).total.actualMinutes).toBe(70);
    });

    it('groups by project under the top of each tree, with chores outside any project apart', async () => {
      await withProjects();
      const report = await history('groupBy=project');
      const tims = byMember<{
        memberId: string;
        groups: { label: string; key: string | null; actualMinutes: number }[];
      }>(report.members)[tim.id];
      expect(tims?.groups.map((g) => [g.label, g.actualMinutes])).toEqual([
        ['Homelab', 160],
        ['No project', 90],
      ]);
      expect(tims?.groups[1]?.key).toBeNull();
    });

    it('shows time over the period by day, week, or month', async () => {
      await withProjects();
      const byDay = await history('groupBy=day&source=projects');
      const timberlys = byMember<{
        memberId: string;
        groups: { key: string; actualMinutes: number }[];
      }>(byDay.members)[timberly.id];
      expect(timberlys?.groups.map((g) => [g.key, g.actualMinutes])).toEqual([
        ['2026-10-07', 30],
        ['2026-10-08', 15],
      ]);
      // Weeks starting on Sunday put October 5 to 8 in the week of the 4th.
      const byWeek = await history('groupBy=week&weekStart=7');
      expect(
        byMember<{ memberId: string; groups: { key: string }[] }>(byWeek.members)[
          tim.id
        ]?.groups.map((g) => g.key),
      ).toEqual(['2026-10-04']);
      await tim.client.get(`/reports/history?${week}&weekStart=0`).expect(400);
      await tim.client.get(`/reports/history?${week}&source=everything`).expect(400);
    });

    it('a running timer counts up to now', async () => {
      const project = (await tim.client.post('/projects', { name: 'Shed' }).expect(201)).body;
      t.clock.set('2026-10-07T15:00:00Z');
      await tim.client.post('/timers', { projectId: project.id }).expect(201);
      t.clock.set('2026-10-07T15:40:00Z');
      expect((await history('source=projects')).total.actualMinutes).toBeCloseTo(40, 0);
    });

    it('the fair share counts chores alone unless asked to count projects', async () => {
      await withProjects();
      const split = (await tim.client.get(`/reports/split?${week}`).expect(200)).body;
      expect(split).toMatchObject({ source: 'chores', totalMinutes: 150 });
      const all = (await tim.client.get(`/reports/split?${week}&source=all`).expect(200)).body;
      expect(all.totalMinutes).toBe(345);
    });
  });

  describe('split', () => {
    it("shows each person's share of the minutes beside their target", async () => {
      await aWeek();
      await tim.client
        .put('/household/target-split', {
          shares: [
            { memberId: tim.id, targetSharePct: 50 },
            { memberId: timberly.id, targetSharePct: 50 },
          ],
        })
        .expect(200);

      const report = (await tim.client.get(`/reports/split?${week}`).expect(200)).body;
      expect(report.totalMinutes).toBe(140);
      const members = byMember<{ memberId: string; [k: string]: unknown }>(report.members);
      // 90 of 140 and 50 of 140.
      expect(members[tim.id]).toEqual({
        memberId: tim.id,
        minutes: 90,
        sharePct: 64.3,
        targetSharePct: 50,
      });
      expect(members[timberly.id]).toEqual({
        memberId: timberly.id,
        minutes: 50,
        sharePct: 35.7,
        targetSharePct: 50,
      });
    });

    it('reports zeros when nothing was done', async () => {
      const report = (await tim.client.get(`/reports/split?${week}`).expect(200)).body;
      expect(report.totalMinutes).toBe(0);
      expect(report.members.every((m: { sharePct: number }) => m.sharePct === 0)).toBe(true);
    });
  });

  describe('workload', () => {
    it('lists each person\'s upcoming chores with total minutes, and "anyone" chores separately', async () => {
      await createChore(tim, {
        name: 'Weekly rotating',
        estimatedMinutes: 20,
        startDate: '2026-10-08',
        recurrenceBasis: 'DUE_DATE',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      await createChore(tim, {
        name: 'Tim overdue',
        estimatedMinutes: 15,
        startDate: '2026-10-01',
        intervalUnit: 'MONTH',
        assignmentKind: 'FIXED',
        ownerMemberId: tim.id,
      });
      await createChore(tim, {
        name: 'Anyone',
        estimatedMinutes: 5,
        startDate: '2026-10-10',
        intervalUnit: 'MONTH',
      });
      await createChore(tim, { name: 'Later', estimatedMinutes: 60, startDate: '2026-12-01' });

      const week7 = (await tim.client.get('/reports/workload').expect(200)).body;
      expect(week7).toMatchObject({ from: '2026-10-07', to: '2026-10-13', days: 7 });
      const members7 = byMember<{
        memberId: string;
        count: number;
        totalMinutes: number;
        items: { choreName: string; date: string; overdue: boolean }[];
      }>(week7.members);
      expect(members7[tim.id]?.items).toEqual([
        expect.objectContaining({ choreName: 'Tim overdue', date: '2026-10-01', overdue: true }),
        expect.objectContaining({
          choreName: 'Weekly rotating',
          date: '2026-10-08',
          overdue: false,
        }),
      ]);
      expect(members7[tim.id]).toMatchObject({ count: 2, totalMinutes: 35 });
      expect(members7[timberly.id]).toMatchObject({ count: 0, totalMinutes: 0 });
      expect(week7.anyone).toMatchObject({ count: 1, totalMinutes: 5 });

      // Over 30 days the rotating chore comes round four times, alternating.
      const month = (await tim.client.get('/reports/workload?days=30').expect(200)).body;
      expect(month.to).toBe('2026-11-05');
      const members30 = byMember<{
        memberId: string;
        count: number;
        totalMinutes: number;
        items: { choreName: string; date: string }[];
      }>(month.members);
      const rotating = (id: string) =>
        members30[id]?.items.filter((i) => i.choreName === 'Weekly rotating').map((i) => i.date);
      expect(rotating(tim.id)).toEqual(['2026-10-08', '2026-10-22', '2026-11-05']);
      expect(rotating(timberly.id)).toEqual(['2026-10-15', '2026-10-29']);
      expect(members30[timberly.id]).toMatchObject({ count: 2, totalMinutes: 40 });
    });

    it('accepts only 7 or 30 days', async () => {
      await tim.client.get('/reports/workload?days=14').expect(400);
    });
  });
});
