import { TimeService } from '../src/modules/time/time.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import { createHousehold, type TestHousehold, type TestMember } from './support/factory.js';

const HOUR = 60 * 60 * 1000;

describe('timers and time entries', () => {
  let t: TestApp;
  let home: TestHousehold;
  let tim: TestMember;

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
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function createProject(body: Record<string, unknown>): Promise<any> {
    return (await tim.client.post('/projects', body).expect(201)).body;
  }

  async function running(member: TestMember = tim) {
    return (await member.client.get('/timers').expect(200)).body;
  }

  it('a timer starts on the server clock, counts up, and stops', async () => {
    const project = await createProject({ name: 'Homelab', steps: [{ name: 'Rack' }] });
    t.clock.set('2026-10-07T15:00:00Z');
    const res = await tim.client
      .post('/timers', { projectId: project.id, stepId: project.steps[0].id })
      .expect(201);
    expect(res.body.stopped).toBeNull();
    expect(res.body.started).toMatchObject({
      projectId: project.id,
      stepId: project.steps[0].id,
      memberId: tim.id,
      running: true,
      endedAt: null,
      source: 'TIMER',
    });
    expect(res.body.started.startedAt).toMatch(/^2026-10-07T15:00/);

    // A planned project goes in progress when work starts.
    const detail = await tim.client.get(`/projects/${project.id}`).expect(200);
    expect(detail.body).toMatchObject({ status: 'IN_PROGRESS', startedOn: '2026-10-07' });

    t.clock.set('2026-10-07T15:30:00Z');
    const timers = await running();
    expect(timers.now).toMatch(/^2026-10-07T15:30/);
    expect(timers.running).toHaveLength(1);
    expect(timers.running[0].minutes).toBeCloseTo(30, 0);

    t.clock.set('2026-10-07T16:15:00Z');
    const stopped = await tim.client.post('/timers/stop', {}).expect(200);
    expect(stopped.body).toMatchObject({ running: false, needsReview: false });
    expect(stopped.body.minutes).toBeCloseTo(75, 0);
    expect((await running()).running).toEqual([]);
    await tim.client.post('/timers/stop', {}).expect(409);
  });

  it('starting another timer switches to it at the same moment', async () => {
    const homelab = await createProject({ name: 'Homelab' });
    const garden = await createProject({ name: 'Garden' });
    const first = (await tim.client.post('/timers', { projectId: homelab.id }).expect(201)).body;
    t.clock.advance(20 * 60 * 1000);
    const second = await tim.client.post('/timers', { projectId: garden.id }).expect(201);
    expect(second.body.stopped.id).toBe(first.started.id);
    expect(second.body.stopped.endedAt).toBe(second.body.started.startedAt);
    expect((await running()).running.map((e: { projectId: string }) => e.projectId)).toEqual([
      garden.id,
    ]);
  });

  it('each person has a timer of their own, seen by everyone', async () => {
    const timberly = await home.addMember('Timberly');
    const project = await createProject({ name: 'Paint the hall' });
    await tim.client.post('/timers', { projectId: project.id }).expect(201);
    await timberly.client.post('/timers', { projectId: project.id }).expect(201);
    const timers = await running(timberly);
    expect(timers.running.map((e: { memberId: string }) => e.memberId).sort()).toEqual(
      [tim.id, timberly.id].sort(),
    );
    await timberly.client.post('/timers/stop', {}).expect(200);
    expect((await running()).running.map((e: { memberId: string }) => e.memberId)).toEqual([
      tim.id,
    ]);
  });

  it('two devices starting at once still leave one running timer', async () => {
    const project = await createProject({ name: 'Homelab' });
    const results = await Promise.all(
      Array.from({ length: 4 }, () => tim.client.post('/timers', { projectId: project.id })),
    );
    for (const res of results) expect([201, 409]).toContain(res.status);
    expect((await running()).running).toHaveLength(1);

    // The database refuses a second running entry however it is written.
    await expect(
      t.prisma.timeEntry.create({
        data: {
          householdId: home.id,
          projectId: project.id,
          memberId: tim.id,
          startedAt: new Date('2026-10-01T10:00:00Z'),
          source: 'TIMER',
        },
      }),
    ).rejects.toThrow();
  });

  it('devices starting a moment apart take turns, without a server error', async () => {
    // Starts that overlap only partly used to deadlock now and then, so this takes many rounds.
    for (let round = 0; round < 40; round++) {
      const project = await createProject({ name: `Project ${round}` });
      const statuses = await Promise.all(
        Array.from({ length: 6 }, async () => {
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 25));
          return (await tim.client.post('/timers', { projectId: project.id })).status;
        }),
      );
      for (const status of statuses) expect([201, 409]).toContain(status);
      expect((await running()).running).toHaveLength(1);
      await tim.client.post('/timers/stop', {}).expect(200);
    }
  });

  it('stopping at a time you say, within reason', async () => {
    const project = await createProject({ name: 'Homelab' });
    t.clock.set('2026-10-07T15:00:00Z');
    await tim.client.post('/timers', { projectId: project.id }).expect(201);
    t.clock.set('2026-10-07T18:00:00Z');
    await tim.client.post('/timers/stop', { endedAt: '2026-10-07T19:00:00Z' }).expect(400);
    await tim.client.post('/timers/stop', { endedAt: '2026-10-07T14:00:00Z' }).expect(400);
    await tim.client.post('/timers/stop', { endedAt: '2026-10-07T17:40' }).expect(400);
    const res = await tim.client
      .post('/timers/stop', { endedAt: '2026-10-07T12:40:00-05:00' })
      .expect(200);
    expect(res.body).toMatchObject({ endedAt: '2026-10-07T17:40:00.000Z', minutes: 160 });
  });

  it('a timer left running stops at 12 hours and asks to be corrected', async () => {
    const project = await createProject({ name: 'Homelab' });
    t.clock.set('2026-10-07T15:00:00Z');
    const started = (await tim.client.post('/timers', { projectId: project.id }).expect(201)).body
      .started;

    t.clock.set('2026-10-07T23:00:00Z');
    const time = t.app.get(TimeService);
    expect(await time.stopForgotten()).toBe(0);
    t.clock.set('2026-10-08T05:00:00Z');
    expect(await time.stopForgotten()).toBe(1);

    const entries = await tim.client
      .get(`/time-entries?from=2026-10-07&to=2026-10-08&projectId=${project.id}`)
      .expect(200);
    expect(entries.body[0].endedAt).toMatch(/^2026-10-08T03:00:00/);
    expect(entries.body[0]).toMatchObject({
      id: started.id,
      needsReview: true,
      minutes: 720,
    });

    const fixed = await tim.client
      .patch(`/time-entries/${started.id}`, { endedAt: '2026-10-07T18:00:00Z' })
      .expect(200);
    expect(fixed.body).toMatchObject({ needsReview: false, minutes: 180 });
    expect(fixed.body.editedAt).not.toBeNull();
  });

  it('stopping a forgotten timer by hand also stops it at 12 hours', async () => {
    const project = await createProject({ name: 'Homelab' });
    await tim.client.post('/timers', { projectId: project.id }).expect(201);
    t.clock.advance(15 * HOUR);
    const res = await tim.client.post('/timers/stop', {}).expect(200);
    expect(res.body).toMatchObject({ needsReview: true, minutes: 720 });
  });

  it('time can be entered by hand, for yourself or someone else, without overlaps', async () => {
    const timberly = await home.addMember('Timberly');
    const project = await createProject({ name: 'Homelab', steps: [{ name: 'Rack' }] });
    const res = await tim.client
      .post('/time-entries', {
        projectId: project.id,
        stepId: project.steps[0].id,
        startedAt: '2026-10-05T14:00:00Z',
        endedAt: '2026-10-05T16:30:00Z',
        note: 'Cable management',
      })
      .expect(201);
    expect(res.body).toMatchObject({ source: 'MANUAL', minutes: 150, memberId: tim.id });

    // Overlapping your own time is refused; someone else's is fine.
    const clash = await tim.client
      .post('/time-entries', {
        projectId: project.id,
        startedAt: '2026-10-05T16:00:00Z',
        endedAt: '2026-10-05T17:00:00Z',
      })
      .expect(409);
    expect(clash.body.message).toContain('Homelab');
    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        memberId: timberly.id,
        startedAt: '2026-10-05T16:00:00Z',
        endedAt: '2026-10-05T17:00:00Z',
      })
      .expect(201);
    // Touching end to start is not an overlap.
    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        startedAt: '2026-10-05T16:30:00Z',
        endedAt: '2026-10-05T17:00:00Z',
      })
      .expect(201);

    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        startedAt: '2026-10-01T00:00:00Z',
        endedAt: '2026-10-02T01:00:00Z',
      })
      .expect(400);
    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        startedAt: '2026-10-08T10:00:00Z',
        endedAt: '2026-10-08T11:00:00Z',
      })
      .expect(400);
    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        memberId: 'nobody',
        startedAt: '2026-10-04T10:00:00Z',
        endedAt: '2026-10-04T11:00:00Z',
      })
      .expect(404);
  });

  it('a running timer cannot be started over time already logged', async () => {
    const project = await createProject({ name: 'Homelab' });
    await tim.client.post('/timers', { projectId: project.id }).expect(201);
    t.clock.advance(HOUR);
    await tim.client
      .post('/time-entries', {
        projectId: project.id,
        startedAt: new Date(t.clock.now().getTime() - 30 * 60 * 1000).toISOString(),
        endedAt: new Date(t.clock.now().getTime() - 10 * 60 * 1000).toISOString(),
      })
      .expect(409);
  });

  it('an entry can be moved to another step or project, and a running one ended', async () => {
    const homelab = await createProject({ name: 'Homelab', steps: [{ name: 'Rack' }] });
    const garden = await createProject({ name: 'Garden', steps: [{ name: 'Dig' }] });
    const entry = (
      await tim.client
        .post('/time-entries', {
          projectId: homelab.id,
          stepId: homelab.steps[0].id,
          startedAt: '2026-10-05T14:00:00Z',
          endedAt: '2026-10-05T15:00:00Z',
        })
        .expect(201)
    ).body;

    await tim.client.patch(`/time-entries/${entry.id}`, { stepId: garden.steps[0].id }).expect(404);
    const moved = await tim.client
      .patch(`/time-entries/${entry.id}`, { projectId: garden.id })
      .expect(200);
    expect(moved.body).toMatchObject({ projectId: garden.id, stepId: null });

    const timer = (await tim.client.post('/timers', { projectId: homelab.id }).expect(201)).body
      .started;
    t.clock.advance(2 * HOUR);
    const earlier = new Date(t.clock.now().getTime() - 3 * HOUR).toISOString();
    const restarted = await tim.client
      .patch(`/time-entries/${timer.id}`, { startedAt: earlier })
      .expect(200);
    expect(restarted.body.running).toBe(true);
    expect(restarted.body.minutes).toBeCloseTo(180, 0);
    const ended = await tim.client
      .patch(`/time-entries/${timer.id}`, { endedAt: t.clock.now().toISOString() })
      .expect(200);
    expect(ended.body.running).toBe(false);

    await tim.client.delete(`/time-entries/${timer.id}`).expect(204);
    await tim.client.delete(`/time-entries/${timer.id}`).expect(404);
  });

  it("lists entries by the household's own dates, newest first, with filters", async () => {
    const timberly = await home.addMember('Timberly');
    const project = await createProject({ name: 'Homelab' });
    const other = await createProject({ name: 'Garden' });
    const add = (member: TestMember, projectId: string, start: string, end: string) =>
      member.client
        .post('/time-entries', { projectId, startedAt: start, endedAt: end })
        .expect(201);
    // 10 p.m. in Chicago on the 4th is 3 a.m. UTC on the 5th.
    await add(tim, project.id, '2026-10-05T03:00:00Z', '2026-10-05T04:00:00Z');
    await add(tim, project.id, '2026-10-05T15:00:00Z', '2026-10-05T16:00:00Z');
    await add(timberly, other.id, '2026-10-06T15:00:00Z', '2026-10-06T16:00:00Z');

    const fourth = await tim.client.get('/time-entries?from=2026-10-04&to=2026-10-04').expect(200);
    expect(fourth.body.map((e: { startedAt: string }) => e.startedAt)).toEqual([
      '2026-10-05T03:00:00.000Z',
    ]);
    const all = await tim.client.get('/time-entries?from=2026-10-01&to=2026-10-07').expect(200);
    expect(all.body.map((e: { startedAt: string }) => e.startedAt)).toEqual([
      '2026-10-06T15:00:00.000Z',
      '2026-10-05T15:00:00.000Z',
      '2026-10-05T03:00:00.000Z',
    ]);
    const hers = await tim.client
      .get(`/time-entries?from=2026-10-01&to=2026-10-07&memberId=${timberly.id}`)
      .expect(200);
    expect(hers.body).toHaveLength(1);
    const garden = await tim.client
      .get(`/time-entries?from=2026-10-01&to=2026-10-07&projectId=${other.id}`)
      .expect(200);
    expect(garden.body).toHaveLength(1);

    await tim.client.get('/time-entries?from=2026-10-07&to=2026-10-01').expect(400);
    await tim.client.get('/time-entries?from=2025-01-01&to=2026-10-07').expect(400);
  });

  it('projects and steps show their tracked time, and parents add up their parts', async () => {
    const homelab = await createProject({ name: 'Homelab', steps: [{ name: 'Rack' }] });
    const chores = await createProject({
      name: 'Chores app',
      parentProjectId: homelab.id,
      steps: [{ name: 'API' }],
    });
    const log = (projectId: string, stepId: string | null, start: string, end: string) =>
      tim.client
        .post('/time-entries', { projectId, stepId, startedAt: start, endedAt: end })
        .expect(201);
    await log(homelab.id, homelab.steps[0].id, '2026-10-01T10:00:00Z', '2026-10-01T11:00:00Z');
    await log(homelab.id, null, '2026-10-01T12:00:00Z', '2026-10-01T12:30:00Z');
    await log(chores.id, chores.steps[0].id, '2026-10-02T10:00:00Z', '2026-10-02T12:00:00Z');
    // A running timer counts up to now.
    t.clock.set('2026-10-07T15:00:00Z');
    await tim.client.post('/timers', { projectId: chores.id }).expect(201);
    t.clock.set('2026-10-07T15:15:00Z');

    const detail = (await tim.client.get(`/projects/${homelab.id}`).expect(200)).body;
    expect(detail).toMatchObject({ trackedMinutes: 90, totalTrackedMinutes: 225 });
    expect(detail.steps[0].trackedMinutes).toBe(60);
    const list = (await tim.client.get('/projects').expect(200)).body;
    const child = list.find((p: { id: string }) => p.id === chores.id);
    expect(child).toMatchObject({ trackedMinutes: 135, totalTrackedMinutes: 135 });

    // Removing a step keeps its time on the project.
    await tim.client.delete(`/project-steps/${homelab.steps[0].id}`).expect(204);
    const after = (await tim.client.get(`/projects/${homelab.id}`).expect(200)).body;
    expect(after.trackedMinutes).toBe(90);
  });

  it('time on the project as a whole can be shared out between its steps afterwards', async () => {
    const hall = await createProject({
      name: 'Paint the hall',
      steps: [{ name: 'Tape the edges' }, { name: 'First coat' }, { name: 'Second coat' }],
    });
    const other = await createProject({ name: 'Garden', steps: [{ name: 'Dig' }] });
    const [tape, first] = hall.steps;
    t.clock.set('2026-10-07T13:00:00Z');
    const timer = (await tim.client.post('/timers', { projectId: hall.id }).expect(201)).body
      .started;

    // Not while it runs.
    await tim.client
      .post(`/time-entries/${timer.id}/split`, { parts: [{ stepId: tape.id, minutes: 10 }] })
      .expect(409);
    t.clock.set('2026-10-07T15:00:00Z');
    await tim.client.post('/timers/stop', {}).expect(200);

    await tim.client
      .post(`/time-entries/${timer.id}/split`, {
        parts: [{ stepId: other.steps[0].id, minutes: 10 }],
      })
      .expect(404);
    await tim.client
      .post(`/time-entries/${timer.id}/split`, { parts: [{ stepId: tape.id, minutes: 200 }] })
      .expect(400);

    const res = await tim.client
      .post(`/time-entries/${timer.id}/split`, {
        parts: [
          { stepId: tape.id, minutes: 30 },
          { stepId: first.id, minutes: 60 },
        ],
      })
      .expect(201);
    expect(
      res.body.map((e: { stepName: string | null; minutes: number }) => [e.stepName, e.minutes]),
    ).toEqual([
      ['Tape the edges', 30],
      ['First coat', 60],
      [null, 30],
    ]);
    expect(res.body[0].startedAt).toMatch(/^2026-10-07T13:00/);
    expect(res.body[2].endedAt).toMatch(/^2026-10-07T15:00/);
    // The original entry is gone: its time lives on in the three.
    expect(await t.prisma.timeEntry.findUnique({ where: { id: timer.id } })).toBeNull();

    const detail = (await tim.client.get(`/projects/${hall.id}`).expect(200)).body;
    expect(detail.trackedMinutes).toBeCloseTo(120, 0);
    expect(
      detail.steps.map((s: { trackedMinutes: number }) => Math.round(s.trackedMinutes)),
    ).toEqual([30, 60, 0]);
  });

  it('removing a member stops their timer', async () => {
    const timberly = await home.addMember('Timberly');
    const project = await createProject({ name: 'Homelab' });
    await timberly.client.post('/timers', { projectId: project.id }).expect(201);
    t.clock.advance(HOUR);
    await tim.client.delete(`/members/${timberly.id}`).expect(204);
    expect((await running()).running).toEqual([]);
  });

  it('checks what a timer is started on', async () => {
    const project = await createProject({ name: 'Homelab' });
    const other = await createProject({ name: 'Garden', steps: [{ name: 'Dig' }] });
    await tim.client.post('/timers', { projectId: 'nope' }).expect(404);
    await tim.client
      .post('/timers', { projectId: project.id, stepId: other.steps[0].id })
      .expect(404);
    await tim.client.post('/timers', {}).expect(400);
    expect((await running()).running).toEqual([]);
  });
});
