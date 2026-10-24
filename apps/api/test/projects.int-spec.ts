import { createTestApp, type TestApp } from './support/app.js';
import { choreBody, createChore, createHousehold, type TestHousehold } from './support/factory.js';

describe('projects', () => {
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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function createProject(body: Record<string, unknown>): Promise<any> {
    const res = await home.admin.client.post('/projects', body);
    if (res.status !== 201) {
      throw new Error(`Creating a project failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body;
  }

  async function listIds() {
    const areas = (await home.admin.client.get('/areas').expect(200)).body;
    const tags = (await home.admin.client.get('/tags').expect(200)).body;
    return { area: areas[0].id as string, tag: tags[0].id as string, tag2: tags[1].id as string };
  }

  it('a project is made with its steps and supplies, and adds up what is planned', async () => {
    const { area, tag } = await listIds();
    const project = await createProject({
      name: ' Set up the homelab ',
      notes: 'A mini PC under the desk.',
      areaId: area,
      tagIds: [tag],
      targetOn: '2026-12-01',
      steps: [
        { name: 'Install Ubuntu', estimatedMinutes: 60 },
        { name: 'Wire the network', estimatedMinutes: 90, tagIds: [tag] },
        { name: 'Celebrate' },
      ],
      supplies: [{ name: '8 TB drive', quantity: '4', costCents: 15999 }],
    });

    expect(project).toMatchObject({
      name: 'Set up the homelab',
      notes: 'A mini PC under the desk.',
      status: 'PLANNED',
      areaId: area,
      tagIds: [tag],
      targetOn: '2026-12-01',
      startedOn: null,
      stepCount: 3,
      stepsDone: 0,
      plannedMinutes: 150,
      parentProjectId: null,
      relatedProjectIds: [],
      chores: [],
      log: [],
    });
    expect(
      project.steps.map((s: { name: string; position: number }) => [s.name, s.position]),
    ).toEqual([
      ['Install Ubuntu', 0],
      ['Wire the network', 1],
      ['Celebrate', 2],
    ]);
    expect(project.steps[1].tagIds).toEqual([tag]);
    expect(project.supplies[0]).toMatchObject({
      name: '8 TB drive',
      quantity: '4',
      costCents: 15999,
      have: false,
    });

    const list = await home.admin.client.get('/projects').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).not.toHaveProperty('steps');
    expect(list.body[0]).toMatchObject({ id: project.id, plannedMinutes: 150 });
  });

  it('status fills in the start and finish dates, which can be changed', async () => {
    const project = await createProject({ name: 'Paint the hall' });
    const started = await home.admin.client
      .patch(`/projects/${project.id}`, { status: 'IN_PROGRESS' })
      .expect(200);
    expect(started.body).toMatchObject({ startedOn: '2026-10-07', finishedOn: null });

    t.clock.set('2026-10-12');
    const done = await home.admin.client
      .patch(`/projects/${project.id}`, { status: 'DONE' })
      .expect(200);
    expect(done.body).toMatchObject({ startedOn: '2026-10-07', finishedOn: '2026-10-12' });

    const fixed = await home.admin.client
      .patch(`/projects/${project.id}`, { startedOn: '2026-10-05' })
      .expect(200);
    expect(fixed.body).toMatchObject({ startedOn: '2026-10-05', finishedOn: '2026-10-12' });

    const backwards = await home.admin.client
      .patch(`/projects/${project.id}`, { finishedOn: '2026-10-01' })
      .expect(400);
    expect(backwards.body.details[0].field).toBe('finishedOn');
  });

  it('projects sit inside one another, without loops or endless depth', async () => {
    const homelab = await createProject({ name: 'Set up the homelab' });
    const chores = await createProject({
      name: 'Build the Chores app',
      parentProjectId: homelab.id,
    });
    const projects = await createProject({ name: 'Add Projects', parentProjectId: chores.id });
    expect(projects.parentProjectId).toBe(chores.id);

    const loop = await home.admin.client
      .patch(`/projects/${homelab.id}`, { parentProjectId: projects.id })
      .expect(400);
    expect(loop.body.details[0].field).toBe('parentProjectId');
    await home.admin.client
      .patch(`/projects/${homelab.id}`, { parentProjectId: homelab.id })
      .expect(400);

    // Six levels at most, counting the top.
    let parent = projects.id;
    for (const name of ['Four', 'Five', 'Six']) {
      parent = (await createProject({ name, parentProjectId: parent })).id;
    }
    await home.admin.client
      .post('/projects', { name: 'Seven', parentProjectId: parent })
      .expect(400);

    // Standing alone again.
    const alone = await home.admin.client
      .patch(`/projects/${chores.id}`, { parentProjectId: null })
      .expect(200);
    expect(alone.body.parentProjectId).toBeNull();
  });

  it("a step can become a project of its own, inside the step's project", async () => {
    const { area, tag } = await listIds();
    const homelab = await createProject({
      name: 'Set up the homelab',
      areaId: area,
      tagIds: [tag],
      steps: [{ name: 'Build the Chores app', notes: 'NestJS and React', estimatedMinutes: 600 }],
    });
    const stepId = homelab.steps[0].id;

    const res = await home.admin.client.post(`/project-steps/${stepId}/sub-project`).expect(201);
    expect(res.body).toMatchObject({
      name: 'Build the Chores app',
      notes: 'NestJS and React',
      parentProjectId: homelab.id,
      parentStepId: stepId,
      areaId: area,
      tagIds: [tag],
      status: 'PLANNED',
    });
    const after = await home.admin.client.get(`/projects/${homelab.id}`).expect(200);
    expect(after.body.steps[0]).toMatchObject({ subProjectId: res.body.id, estimatedMinutes: 600 });

    await home.admin.client.post(`/project-steps/${stepId}/sub-project`).expect(409);

    // Moving the child out of the homelab unlinks the step.
    await home.admin.client
      .patch(`/projects/${res.body.id}`, { parentProjectId: null })
      .expect(200);
    const unlinked = await home.admin.client.get(`/projects/${homelab.id}`).expect(200);
    expect(unlinked.body.steps[0].subProjectId).toBeNull();

    // An existing project with no parent can fill the step, and moves inside.
    const linked = await home.admin.client
      .patch(`/project-steps/${stepId}`, { subProjectId: res.body.id })
      .expect(200);
    expect(linked.body.subProjectId).toBe(res.body.id);
    const moved = await home.admin.client.get(`/projects/${res.body.id}`).expect(200);
    expect(moved.body).toMatchObject({ parentProjectId: homelab.id, parentStepId: stepId });

    // A project inside something else cannot.
    const garden = await createProject({ name: 'Garden' });
    const shed = await createProject({ name: 'Build a shed', parentProjectId: garden.id });
    const other = await home.admin.client
      .post(`/projects/${homelab.id}/steps`, { name: 'Another' })
      .expect(201);
    await home.admin.client
      .patch(`/project-steps/${other.body.id}`, { subProjectId: shed.id })
      .expect(400);
    // Nor one that already fills a step.
    await home.admin.client
      .patch(`/project-steps/${other.body.id}`, { subProjectId: res.body.id })
      .expect(409);
  });

  it('steps are added, changed, ticked, reordered, and removed', async () => {
    const { tag, tag2 } = await listIds();
    const project = await createProject({ name: 'Garage', steps: [{ name: 'Empty it' }] });
    const added = await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'Sweep', estimatedMinutes: 20, tagIds: [tag] })
      .expect(201);
    expect(added.body).toMatchObject({ name: 'Sweep', position: 1, done: false });

    t.clock.set('2026-10-08T18:00:00Z');
    const ticked = await home.admin.client
      .patch(`/project-steps/${added.body.id}`, {
        done: true,
        notes: 'Under the bench too',
        tagIds: [tag2],
      })
      .expect(200);
    expect(ticked.body.doneAt).toMatch(/^2026-10-08T18:00/);
    expect(ticked.body).toMatchObject({
      done: true,
      doneByMemberId: home.admin.id,
      notes: 'Under the bench too',
      tagIds: [tag2],
    });
    // Ticking again keeps the first time.
    t.clock.set('2026-10-09');
    const again = await home.admin.client
      .patch(`/project-steps/${added.body.id}`, { done: true })
      .expect(200);
    expect(again.body.doneAt).toBe(ticked.body.doneAt);

    const reordered = await home.admin.client
      .put(`/projects/${project.id}/steps/order`, {
        stepIds: [added.body.id, project.steps[0].id],
      })
      .expect(200);
    expect(reordered.body.map((s: { name: string }) => s.name)).toEqual(['Sweep', 'Empty it']);
    await home.admin.client
      .put(`/projects/${project.id}/steps/order`, { stepIds: [added.body.id] })
      .expect(400);

    const summary = (await home.admin.client.get('/projects').expect(200)).body[0];
    expect(summary).toMatchObject({ stepCount: 2, stepsDone: 1, plannedMinutes: 20 });

    await home.admin.client.delete(`/project-steps/${added.body.id}`).expect(204);
    await home.admin.client.delete(`/project-steps/${added.body.id}`).expect(404);
  });

  it('the edit form saves the steps with the project: renamed, re-estimated, reordered, added, and removed', async () => {
    const project = await createProject({
      name: 'Paint the hall',
      steps: [
        { name: 'Tape', estimatedMinutes: 20, notes: 'Blue tape' },
        { name: 'Paint', estimatedMinutes: 60 },
        { name: 'Clean up' },
      ],
    });
    const [tape, paint, clean] = project.steps;
    await home.admin.client.patch(`/project-steps/${tape.id}`, { done: true }).expect(200);
    await home.admin.client
      .post('/time-entries', {
        projectId: project.id,
        stepId: clean.id,
        startedAt: '2026-10-05T14:00:00Z',
        endedAt: '2026-10-05T14:30:00Z',
      })
      .expect(201);
    // Someone else adds a step while the form is open.
    const meanwhile = await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'Buy paint' })
      .expect(201);

    const res = await home.admin.client
      .patch(`/projects/${project.id}`, {
        name: 'Paint the front hall',
        steps: [
          { id: paint.id, name: 'First coat', estimatedMinutes: 45 },
          { name: 'Second coat', estimatedMinutes: 45 },
          { id: tape.id, name: 'Tape the edges' },
        ],
        removeStepIds: [clean.id],
      })
      .expect(200);
    expect(res.body.name).toBe('Paint the front hall');
    expect(
      res.body.steps.map((s: { name: string; position: number; estimatedMinutes: number }) => [
        s.name,
        s.position,
        s.estimatedMinutes,
      ]),
    ).toEqual([
      ['First coat', 0, 45],
      ['Second coat', 1, 45],
      // Left out of the estimate, it keeps its own; and its notes and tick.
      ['Tape the edges', 2, 20],
      ['Buy paint', 3, null],
    ]);
    expect(res.body.steps[2]).toMatchObject({ id: tape.id, notes: 'Blue tape', done: true });
    expect(res.body.steps[3].id).toBe(meanwhile.body.id);
    // The removed step's time stays with the project.
    expect(res.body.trackedMinutes).toBe(30);

    // Mistakes are refused, and nothing changes.
    for (const body of [
      {
        steps: [
          { id: paint.id, name: 'A' },
          { id: paint.id, name: 'B' },
        ],
      },
      { steps: [{ id: paint.id, name: 'A' }], removeStepIds: [paint.id] },
      { steps: [{ name: '' }] },
      { steps: [{ name: 'A', estimatedMinutes: -5 }] },
    ]) {
      await home.admin.client.patch(`/projects/${project.id}`, body).expect(400);
    }
    await home.admin.client
      .patch(`/projects/${project.id}`, { steps: [{ id: clean.id, name: 'Gone' }] })
      .expect(404);
    const other = await createProject({ name: 'Garden', steps: [{ name: 'Dig' }] });
    await home.admin.client
      .patch(`/projects/${project.id}`, { steps: [{ id: other.steps[0].id, name: 'Mine now' }] })
      .expect(404);
    // Removing another project's step does nothing to it.
    await home.admin.client
      .patch(`/projects/${project.id}`, { removeStepIds: [other.steps[0].id] })
      .expect(200);
    const garden = await home.admin.client.get(`/projects/${other.id}`).expect(200);
    expect(garden.body.steps).toHaveLength(1);
    const after = await home.admin.client.get(`/projects/${project.id}`).expect(200);
    expect(after.body.steps.map((s: { name: string }) => s.name)).toEqual([
      'First coat',
      'Second coat',
      'Tape the edges',
      'Buy paint',
    ]);
  });

  it('steps can be planned for a day, set, changed, and cleared', async () => {
    const project = await createProject({
      name: 'Paint the hall',
      steps: [{ name: 'Tape', plannedOn: '2026-10-25' }, { name: 'Paint' }],
    });
    expect(project.steps.map((s: { plannedOn: string | null }) => s.plannedOn)).toEqual([
      '2026-10-25',
      null,
    ]);
    const [tape, paint] = project.steps;
    const added = await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'Clean up', plannedOn: '2026-10-27' })
      .expect(201);
    expect(added.body.plannedOn).toBe('2026-10-27');
    const moved = await home.admin.client
      .patch(`/project-steps/${paint.id}`, { plannedOn: '2026-10-26' })
      .expect(200);
    expect(moved.body.plannedOn).toBe('2026-10-26');
    // Other changes leave the date alone; null clears it.
    const renamed = await home.admin.client
      .patch(`/project-steps/${paint.id}`, { name: 'First coat' })
      .expect(200);
    expect(renamed.body.plannedOn).toBe('2026-10-26');
    const cleared = await home.admin.client
      .patch(`/project-steps/${paint.id}`, { plannedOn: null })
      .expect(200);
    expect(cleared.body.plannedOn).toBeNull();
    // The edit form sets dates too, and leaves out the ones it did not send.
    const edited = await home.admin.client
      .patch(`/projects/${project.id}`, {
        steps: [
          { id: tape.id, name: 'Tape' },
          { id: paint.id, name: 'First coat', plannedOn: '2026-11-01' },
          { name: 'Second coat', plannedOn: '2026-11-02' },
        ],
      })
      .expect(200);
    expect(
      edited.body.steps.map((s: { name: string; plannedOn: string | null }) => [
        s.name,
        s.plannedOn,
      ]),
    ).toEqual([
      ['Tape', '2026-10-25'],
      ['First coat', '2026-11-01'],
      ['Second coat', '2026-11-02'],
      ['Clean up', '2026-10-27'],
    ]);
    await home.admin.client
      .patch(`/project-steps/${tape.id}`, { plannedOn: '2026-02-30' })
      .expect(400);
    await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'X', plannedOn: 'soon' })
      .expect(400);
  });

  it('coming up lists late and soon steps from projects under way, soonest first', async () => {
    t.clock.set('2026-10-24T17:00:00Z'); // Noon in Chicago.
    const sam = await home.addNameOnly('Sam');
    const hall = await createProject({
      name: 'Paint the hall',
      steps: [
        { name: 'Tape', plannedOn: '2026-10-20' },
        { name: 'Paint', plannedOn: '2026-10-24', memberIds: [sam.id] },
        { name: 'Ticked', plannedOn: '2026-10-23' },
        { name: 'Next month', plannedOn: '2026-11-20' },
        { name: 'No date' },
      ],
    });
    await home.admin.client.patch(`/project-steps/${hall.steps[2].id}`, { done: true }).expect(200);
    await createProject({
      name: 'Deck',
      steps: [
        { name: 'Sand', plannedOn: '2026-10-31' },
        { name: 'Too far', plannedOn: '2026-11-01' },
      ],
    });
    const done = await createProject({
      name: 'Old',
      status: 'DONE',
      steps: [{ name: 'Forgotten', plannedOn: '2026-10-01' }],
    });
    const archived = await createProject({
      name: 'Shelved',
      steps: [{ name: 'Shelved step', plannedOn: '2026-10-22' }],
    });
    await home.admin.client.patch(`/projects/${archived.id}`, { archived: true }).expect(200);

    const res = await home.admin.client.get('/project-steps/coming-up').expect(200);
    expect(
      res.body.map((c: { step: { name: string; plannedOn: string }; projectName: string }) => [
        c.projectName,
        c.step.name,
        c.step.plannedOn,
      ]),
    ).toEqual([
      ['Paint the hall', 'Tape', '2026-10-20'],
      ['Paint the hall', 'Paint', '2026-10-24'],
      ['Deck', 'Sand', '2026-10-31'],
    ]);
    expect(res.body[1].step.memberIds).toEqual([sam.id]);
    expect(done.status).toBe('DONE');
  });

  it('a copy has the steps, supplies, and people, but no time, log, ticks, or old days', async () => {
    const { area, tag } = await listIds();
    const sam = await home.addNameOnly('Sam');
    const parent = await createProject({ name: 'House' });
    const hall = await createProject({
      name: 'Paint the hall',
      notes: 'Two coats.',
      areaId: area,
      tagIds: [tag],
      memberIds: [sam.id],
      parentProjectId: parent.id,
      targetOn: '2026-10-30',
      status: 'IN_PROGRESS',
      steps: [
        { name: 'Tape', estimatedMinutes: 20, notes: 'Blue tape', plannedOn: '2026-10-20' },
        {
          name: 'Paint',
          estimatedMinutes: 90,
          memberIds: [sam.id],
          tagIds: [tag],
          plannedOn: '2026-10-22',
        },
      ],
    });
    const supply = await home.admin.client
      .post(`/projects/${hall.id}/supplies`, {
        name: 'Paint',
        quantity: '2 L',
        costCents: 3500,
        stepId: hall.steps[1].id,
      })
      .expect(201);
    await home.admin.client
      .patch(`/project-supplies/${supply.body.id}`, { have: true })
      .expect(200);
    await home.admin.client.patch(`/project-steps/${hall.steps[0].id}`, { done: true }).expect(200);
    await home.admin.client
      .post(`/projects/${hall.id}/notes`, { text: 'Bought the paint' })
      .expect(201);
    await home.admin.client
      .post('/time-entries', {
        projectId: hall.id,
        startedAt: '2026-10-05T14:00:00Z',
        endedAt: '2026-10-05T15:00:00Z',
      })
      .expect(201);

    const copy = (await home.admin.client.post(`/projects/${hall.id}/copy`, {}).expect(201)).body;
    expect(copy).toMatchObject({
      name: 'Paint the hall (copy)',
      notes: 'Two coats.',
      status: 'PLANNED',
      areaId: area,
      tagIds: [tag],
      memberIds: [sam.id],
      parentProjectId: parent.id,
      isTemplate: false,
      startedOn: null,
      targetOn: null,
      trackedMinutes: 0,
      log: [],
      stepsDone: 0,
    });
    expect(
      copy.steps.map(
        (s: {
          name: string;
          estimatedMinutes: number;
          plannedOn: string | null;
          done: boolean;
        }) => [s.name, s.estimatedMinutes, s.plannedOn, s.done],
      ),
    ).toEqual([
      ['Tape', 20, null, false],
      ['Paint', 90, null, false],
    ]);
    expect(copy.steps[0].notes).toBe('Blue tape');
    expect(copy.steps[1]).toMatchObject({ memberIds: [sam.id], tagIds: [tag] });
    expect(copy.supplies).toHaveLength(1);
    expect(copy.supplies[0]).toMatchObject({
      name: 'Paint',
      quantity: '2 L',
      costCents: 3500,
      have: false,
      stepId: copy.steps[1].id,
    });

    // Given a start day, the days move so the earliest lands on it.
    const dated = (
      await home.admin.client
        .post(`/projects/${hall.id}/copy`, { name: 'Paint the landing', startOn: '2026-11-02' })
        .expect(201)
    ).body;
    expect(dated.name).toBe('Paint the landing');
    expect(dated.steps.map((s: { plannedOn: string }) => s.plannedOn)).toEqual([
      '2026-11-02',
      '2026-11-04',
    ]);
    expect(dated.targetOn).toBe('2026-11-12');

    // The original is untouched.
    const after = (await home.admin.client.get(`/projects/${hall.id}`).expect(200)).body;
    expect(after).toMatchObject({ trackedMinutes: 60, stepsDone: 1, status: 'IN_PROGRESS' });
    expect(after.log).toHaveLength(1);
  });

  it('the projects inside are copied too, linked to their steps, unless left out', async () => {
    const homelab = await createProject({
      name: 'Homelab',
      steps: [{ name: 'Build the app' }, { name: 'Rack' }],
    });
    const app = (
      await home.admin.client.post(`/project-steps/${homelab.steps[0].id}/sub-project`).expect(201)
    ).body;
    await home.admin.client.post(`/projects/${app.id}/steps`, { name: 'Write tests' }).expect(201);
    const old = await createProject({ name: 'Old idea', parentProjectId: homelab.id });
    await home.admin.client.patch(`/projects/${old.id}`, { archived: true }).expect(200);

    const copy = (await home.admin.client.post(`/projects/${homelab.id}/copy`, {}).expect(201))
      .body;
    const list = (await home.admin.client.get('/projects').expect(200)).body;
    const parts = list.filter((p: { parentProjectId: string }) => p.parentProjectId === copy.id);
    expect(parts.map((p: { name: string }) => p.name)).toEqual(['Build the app']);
    expect(copy.steps[0].subProjectId).toBe(parts[0].id);
    const appCopy = (await home.admin.client.get(`/projects/${parts[0].id}`).expect(200)).body;
    expect(appCopy).toMatchObject({ parentStepId: copy.steps[0].id, stepCount: 1 });

    const alone = (
      await home.admin.client
        .post(`/projects/${homelab.id}/copy`, { includeParts: false })
        .expect(201)
    ).body;
    expect(alone.steps[0].subProjectId).toBeNull();
    const after = (await home.admin.client.get('/projects').expect(200)).body;
    expect(
      after.filter((p: { parentProjectId: string }) => p.parentProjectId === alone.id),
    ).toEqual([]);
  });

  it('templates are copies kept apart: never timed, planned, or chosen for chores', async () => {
    const parent = await createProject({ name: 'House' });
    const hall = await createProject({
      name: 'Paint a room',
      parentProjectId: parent.id,
      steps: [
        { name: 'Tape', plannedOn: '2026-10-20' },
        { name: 'Paint', plannedOn: '2026-10-23' },
      ],
    });
    const template = (
      await home.admin.client.post(`/projects/${hall.id}/copy`, { asTemplate: true }).expect(201)
    ).body;
    // Its own name, standing on its own, with the days as they were.
    expect(template).toMatchObject({
      name: 'Paint a room',
      isTemplate: true,
      parentProjectId: null,
    });
    expect(template.steps.map((s: { plannedOn: string }) => s.plannedOn)).toEqual([
      '2026-10-20',
      '2026-10-23',
    ]);

    await home.admin.client.post('/timers', { projectId: template.id }).expect(409);
    await home.admin.client
      .post('/time-entries', {
        projectId: template.id,
        startedAt: '2026-10-05T14:00:00Z',
        endedAt: '2026-10-05T15:00:00Z',
      })
      .expect(409);
    await home.admin.client
      .patch(`/projects/${template.id}`, { status: 'IN_PROGRESS' })
      .expect(400);
    // A project made inside a template is part of it.
    const inside = await home.admin.client
      .post('/projects', { name: 'Inside', parentProjectId: template.id })
      .expect(201);
    expect(inside.body.isTemplate).toBe(true);
    await home.admin.client.patch(`/projects/${inside.body.id}`, { archived: true }).expect(200);
    await home.admin.client
      .patch(`/projects/${template.id}`, { parentProjectId: parent.id })
      .expect(400);
    await home.admin.client
      .post('/chores', choreBody({ name: 'Touch up', projectId: template.id }))
      .expect(404);
    t.clock.set('2026-10-24T17:00:00Z');
    const comingUp = (await home.admin.client.get('/project-steps/coming-up').expect(200)).body;
    expect(comingUp.map((c: { projectName: string }) => c.projectName)).toEqual([
      'Paint a room',
      'Paint a room',
    ]);
    expect(
      comingUp.every((c: { step: { projectId: string } }) => c.step.projectId === hall.id),
    ).toBe(true);

    // A step of a template becomes a template project of its own.
    const part = (
      await home.admin.client.post(`/project-steps/${template.steps[0].id}/sub-project`).expect(201)
    ).body;
    expect(part.isTemplate).toBe(true);

    // Starting from it: a project of its own, named as the template, days moved.
    const started = (
      await home.admin.client
        .post(`/projects/${template.id}/copy`, { startOn: '2026-11-07' })
        .expect(201)
    ).body;
    expect(started).toMatchObject({
      name: 'Paint a room',
      isTemplate: false,
      parentProjectId: null,
    });
    expect(started.steps.map((s: { plannedOn: string }) => s.plannedOn)).toEqual([
      '2026-11-07',
      '2026-11-10',
    ]);
    const list = (await home.admin.client.get('/projects').expect(200)).body;
    const startedPart = list.find(
      (p: { parentProjectId: string }) => p.parentProjectId === started.id,
    );
    expect(startedPart).toMatchObject({ name: 'Tape', isTemplate: false });
    await home.admin.client.post('/timers', { projectId: started.id }).expect(201);

    await home.admin.client.post(`/projects/${hall.id}/copy`, { name: '' }).expect(400);
    await home.admin.client.post(`/projects/${hall.id}/copy`, { startOn: 'soon' }).expect(400);
  });

  it('supplies can be tied to a step of the same project and ticked as got', async () => {
    const project = await createProject({ name: 'Shelves', steps: [{ name: 'Drill' }] });
    const other = await createProject({ name: 'Other', steps: [{ name: 'Elsewhere' }] });
    const supply = await home.admin.client
      .post(`/projects/${project.id}/supplies`, {
        name: 'Wall plugs',
        quantity: '12',
        stepId: project.steps[0].id,
      })
      .expect(201);
    expect(supply.body).toMatchObject({ stepId: project.steps[0].id, position: 0, have: false });

    await home.admin.client
      .post(`/projects/${project.id}/supplies`, { name: 'Wrong', stepId: other.steps[0].id })
      .expect(404);

    const got = await home.admin.client
      .patch(`/project-supplies/${supply.body.id}`, { have: true, costCents: 450 })
      .expect(200);
    expect(got.body).toMatchObject({ have: true, costCents: 450 });

    // Removing the step keeps the supply, on the project.
    await home.admin.client.delete(`/project-steps/${project.steps[0].id}`).expect(204);
    const detail = await home.admin.client.get(`/projects/${project.id}`).expect(200);
    expect(detail.body.supplies[0]).toMatchObject({ name: 'Wall plugs', stepId: null });

    await home.admin.client.delete(`/project-supplies/${supply.body.id}`).expect(204);
  });

  it('supplies say where to get them, and To buy lists what is still to get', async () => {
    const hall = await createProject({
      name: 'Paint the hall',
      steps: [{ name: 'First coat' }],
      supplies: [
        { name: 'Tape', store: 'Home Depot', costCents: 600 },
        { name: 'Brushes', quantity: '2' },
      ],
    });
    expect(hall.supplies.map((s: { store: string | null }) => s.store)).toEqual([
      'Home Depot',
      null,
    ]);
    const paint = await home.admin.client
      .post(`/projects/${hall.id}/supplies`, {
        name: 'Paint',
        store: ' https://example.com/paint ',
        stepId: hall.steps[0].id,
        costCents: 4500,
      })
      .expect(201);
    expect(paint.body.store).toBe('https://example.com/paint');
    const moved = await home.admin.client
      .patch(`/project-supplies/${hall.supplies[1].id}`, { store: 'Lowes' })
      .expect(200);
    expect(moved.body.store).toBe('Lowes');
    const cleared = await home.admin.client
      .patch(`/project-supplies/${hall.supplies[1].id}`, { store: '  ' })
      .expect(200);
    expect(cleared.body.store).toBeNull();
    await home.admin.client
      .patch(`/project-supplies/${hall.supplies[0].id}`, { have: true })
      .expect(200);

    const deck = await createProject({
      name: 'Build a deck',
      supplies: [{ name: 'Screws', store: 'Home Depot' }],
    });
    // Not listed: projects done, archived, or templates.
    await createProject({ name: 'Old', status: 'DONE', supplies: [{ name: 'Old thing' }] });
    const shelved = await createProject({ name: 'Shelved', supplies: [{ name: 'Shelf' }] });
    await home.admin.client.patch(`/projects/${shelved.id}`, { archived: true }).expect(200);
    await home.admin.client.post(`/projects/${deck.id}/copy`, { asTemplate: true }).expect(201);

    const res = await home.admin.client.get('/project-supplies/to-buy').expect(200);
    expect(
      res.body.map(
        (row: {
          projectName: string;
          stepName: string | null;
          supply: { name: string; store: string | null };
        }) => [row.projectName, row.supply.name, row.supply.store, row.stepName],
      ),
    ).toEqual([
      ['Build a deck', 'Screws', 'Home Depot', null],
      ['Paint the hall', 'Brushes', null, null],
      ['Paint the hall', 'Paint', 'https://example.com/paint', 'First coat'],
    ]);

    // A copy brings the store along.
    const copy = (await home.admin.client.post(`/projects/${deck.id}/copy`, {}).expect(201)).body;
    expect(copy.supplies[0].store).toBe('Home Depot');
    await home.admin.client
      .patch(`/project-supplies/${hall.supplies[1].id}`, { store: 'x'.repeat(501) })
      .expect(400);
  });

  it('search finds words inside names, notes, steps, supplies, and the log', async () => {
    const hall = await createProject({
      name: 'Paint the hall',
      notes: 'Two coats of eggshell, the colour is Swiss Coffee.',
      steps: [
        { name: 'Tape the edges', notes: 'Blue painters tape, not the green.' },
        { name: 'First coat' },
      ],
      supplies: [
        { name: 'Paint', store: 'Home Depot', notes: 'Swiss coffee, eggshell' },
        { name: 'Rollers' },
      ],
    });
    await home.admin.client
      .post(`/projects/${hall.id}/notes`, { text: 'Bought the blue tape at the hardware store.' })
      .expect(201);
    const deck = await createProject({
      name: 'Build a deck',
      steps: [{ name: 'Sand_it' }, { name: 'Sandxit' }],
    });
    await home.admin.client.patch(`/projects/${deck.id}`, { archived: true }).expect(200);
    await home.admin.client
      .post(`/projects/${hall.id}/copy`, { asTemplate: true, name: 'Paint any room' })
      .expect(201);

    const search = async (q: string) =>
      (await home.admin.client.get(`/project-search?q=${encodeURIComponent(q)}`).expect(200))
        .body as {
        kind: string;
        field: string;
        title: string | null;
        projectName: string;
        projectArchived: boolean;
        projectTemplate: boolean;
        snippet: string;
        createdAt: string | null;
      }[];

    // Every word, in any order and case, in the same field.
    const tape = await search('TAPE blue');
    expect(tape.map((h) => [h.kind, h.field, h.title, h.projectName])).toEqual([
      ['step', 'notes', 'Tape the edges', 'Paint any room'],
      ['step', 'notes', 'Tape the edges', 'Paint the hall'],
      ['note', 'text', null, 'Paint the hall'],
    ]);
    expect(tape[1]?.snippet).toBe('Blue painters tape, not the green.');
    expect(tape[2]?.createdAt).not.toBeNull();
    expect(tape.find((h) => h.projectName === 'Paint any room')?.projectTemplate).toBe(true);

    const coffee = await search('swiss coffee');
    expect(coffee.map((h) => [h.kind, h.field, h.projectName])).toEqual([
      ['project', 'notes', 'Paint any room'],
      ['project', 'notes', 'Paint the hall'],
      ['supply', 'notes', 'Paint any room'],
      ['supply', 'notes', 'Paint the hall'],
    ]);
    expect((await search('home depot')).map((h) => [h.kind, h.field, h.title])).toEqual([
      ['supply', 'store', 'Paint'],
      ['supply', 'store', 'Paint'],
    ]);
    // A name match is the one hit for its record, even when the notes match too.
    expect((await search('paint')).filter((h) => h.kind === 'supply').map((h) => h.field)).toEqual([
      'name',
      'name',
    ]);
    // Archived projects are found and marked; a LIKE wildcard is a plain character.
    const sand = await search('sand_it');
    expect(sand.map((h) => [h.title, h.projectArchived])).toEqual([['Sand_it', true]]);
    expect(await search('green tape coat')).toEqual([]);

    await home.admin.client.get('/project-search?q=a').expect(400);
    await home.admin.client.get('/project-search').expect(400);
  });

  it('the log is newest first, and only its writer or an admin can change an entry', async () => {
    const timberly = await home.addMember('Timberly');
    const project = await createProject({ name: 'Homelab' });
    const first = await timberly.client
      .post(`/projects/${project.id}/notes`, { text: 'Ordered the mini PC.' })
      .expect(201);
    t.clock.set('2026-10-09');
    await home.admin.client
      .post(`/projects/${project.id}/notes`, { text: 'It arrived.' })
      .expect(201);

    const detail = await home.admin.client.get(`/projects/${project.id}`).expect(200);
    expect(detail.body.log.map((n: { text: string }) => n.text)).toEqual([
      'It arrived.',
      'Ordered the mini PC.',
    ]);
    expect(detail.body.log[1].authorMemberId).toBe(timberly.id);

    const edited = await timberly.client
      .patch(`/project-notes/${first.body.id}`, { text: 'Ordered the HX99G.' })
      .expect(200);
    expect(edited.body.editedAt).not.toBeNull();

    const tims = detail.body.log[0].id;
    await timberly.client.patch(`/project-notes/${tims}`, { text: 'Mine now' }).expect(403);
    await timberly.client.delete(`/project-notes/${tims}`).expect(403);
    // The admin can tidy anyone's entry.
    await home.admin.client.delete(`/project-notes/${first.body.id}`).expect(204);
    await home.admin.client.post(`/projects/${project.id}/notes`, { text: '  ' }).expect(400);
  });

  it('related projects link both ways and never to themselves', async () => {
    const a = await createProject({ name: 'Homelab' });
    const b = await createProject({ name: 'Chores app' });
    const c = await createProject({ name: 'Garden' });

    const res = await home.admin.client
      .put(`/projects/${b.id}/related`, { projectIds: [a.id, c.id] })
      .expect(200);
    expect(res.body.relatedProjectIds).toEqual([a.id, c.id].sort());
    expect((await home.admin.client.get(`/projects/${a.id}`)).body.relatedProjectIds).toEqual([
      b.id,
    ]);

    await home.admin.client.put(`/projects/${a.id}/related`, { projectIds: [] }).expect(200);
    expect((await home.admin.client.get(`/projects/${b.id}`)).body.relatedProjectIds).toEqual([
      c.id,
    ]);
    await home.admin.client.put(`/projects/${a.id}/related`, { projectIds: [a.id] }).expect(400);
    await home.admin.client
      .put(`/projects/${a.id}/related`, { projectIds: [c.id, c.id] })
      .expect(400);
  });

  it('projects are archived, not deleted, and their chores keep the link', async () => {
    const project = await createProject({ name: 'Garage clear-out' });
    expect(project.archivedAt).toBeNull();
    const task = await createChore(home.admin, {
      name: 'Sort the shelves',
      repeatKind: 'ONE_TIME',
      projectId: project.id,
    });
    const detail = await home.admin.client.get(`/projects/${project.id}`).expect(200);
    expect(detail.body.chores).toEqual([
      { id: task.id, name: 'Sort the shelves', archived: false },
    ]);

    await home.admin.client.delete(`/projects/${project.id}`).expect(204);
    const list = await home.admin.client.get('/projects').expect(200);
    expect(list.body[0].archivedAt).not.toBeNull();
    expect((await home.admin.client.get(`/chores/${task.id}`).expect(200)).body.projectId).toBe(
      project.id,
    );

    const restored = await home.admin.client
      .patch(`/projects/${project.id}`, { archived: false, name: 'Garage' })
      .expect(200);
    expect(restored.body).toMatchObject({ name: 'Garage', archivedAt: null });
  });

  it('people are named on the project and its steps, and anyone on a step is on the project', async () => {
    const sam = await home.addNameOnly('Sam');
    const ana = await home.addNameOnly('Ana');
    const me = home.admin.id;
    const sorted = (ids: string[]) => [...ids].sort();

    const project = await createProject({
      name: 'Paint the hall',
      memberIds: [me],
      steps: [{ name: 'Tape the edges', memberIds: [sam.id] }, { name: 'Paint' }],
    });
    expect(project.memberIds).toEqual(sorted([me, sam.id]));
    expect(project.steps[0].memberIds).toEqual([sam.id]);
    expect(project.steps[1].memberIds).toEqual([]);

    // Naming someone on a step adds them to the project.
    const paint = await home.admin.client
      .patch(`/project-steps/${project.steps[1].id}`, { memberIds: [ana.id, me] })
      .expect(200);
    expect(paint.body.memberIds).toEqual(sorted([ana.id, me]));
    const added = await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'Clean up', memberIds: [me] })
      .expect(201);
    expect(added.body.memberIds).toEqual([me]);
    let after = (await home.admin.client.get(`/projects/${project.id}`).expect(200)).body;
    expect(after.memberIds).toEqual(sorted([me, sam.id, ana.id]));

    // Taking people off the project keeps the ones still on a step.
    await home.admin.client
      .patch(`/project-steps/${project.steps[1].id}`, { memberIds: [me] })
      .expect(200);
    const cut = await home.admin.client
      .patch(`/projects/${project.id}`, { memberIds: [] })
      .expect(200);
    expect(cut.body.memberIds).toEqual(sorted([me, sam.id]));
    const list = (await home.admin.client.get('/projects').expect(200)).body;
    expect(list[0].memberIds).toEqual(sorted([me, sam.id]));

    // A step made into a project brings its people.
    const child = await home.admin.client
      .post(`/project-steps/${project.steps[0].id}/sub-project`)
      .expect(201);
    expect(child.body.memberIds).toEqual([sam.id]);

    // Someone made inactive stays where they are, but cannot be added anew.
    await t.prisma.member.update({ where: { id: sam.id }, data: { isActive: false } });
    await home.admin.client
      .patch(`/project-steps/${project.steps[0].id}`, { memberIds: [sam.id, me] })
      .expect(200);
    await home.admin.client
      .patch(`/project-steps/${project.steps[1].id}`, { memberIds: [sam.id] })
      .expect(404);
    await home.admin.client.post('/projects', { name: 'X', memberIds: [sam.id] }).expect(404);
    after = (await home.admin.client.get(`/projects/${project.id}`).expect(200)).body;
    expect(after.steps[1].memberIds).toEqual([me]);
  });

  it('people from another household cannot be named', async () => {
    const other = await createHousehold(t);
    const stranger = other.admin.id;
    await home.admin.client.post('/projects', { name: 'X', memberIds: [stranger] }).expect(404);
    await home.admin.client
      .post('/projects', { name: 'X', steps: [{ name: 'Y', memberIds: [stranger] }] })
      .expect(404);
    const project = await createProject({ name: 'Paint the hall', steps: [{ name: 'Tape' }] });
    await home.admin.client.patch(`/projects/${project.id}`, { memberIds: [stranger] }).expect(404);
    await home.admin.client
      .patch(`/project-steps/${project.steps[0].id}`, { memberIds: [stranger] })
      .expect(404);
    await home.admin.client
      .post(`/projects/${project.id}/steps`, { name: 'Z', memberIds: [stranger] })
      .expect(404);
    await home.admin.client.post('/projects', { name: 'X', memberIds: ['a', 'a'] }).expect(400);
    const after = (await home.admin.client.get(`/projects/${project.id}`).expect(200)).body;
    expect(after.memberIds).toEqual([]);
    expect(after.steps).toHaveLength(1);
  });

  it('checks names, areas, tags, and parents', async () => {
    await home.admin.client.post('/projects', { name: '' }).expect(400);
    await home.admin.client.post('/projects', { name: 'X', status: 'SOMEDAY' }).expect(400);
    await home.admin.client.post('/projects', { name: 'X', areaId: 'nope' }).expect(404);
    await home.admin.client.post('/projects', { name: 'X', tagIds: ['nope'] }).expect(404);
    await home.admin.client
      .post('/projects', { name: 'X', steps: [{ name: 'Y', tagIds: ['nope'] }] })
      .expect(404);
    await home.admin.client.post('/projects', { name: 'X', parentProjectId: 'nope' }).expect(404);
    await home.admin.client
      .post('/projects', { name: 'X', steps: [{ name: 'Y', estimatedMinutes: -1 }] })
      .expect(400);
    expect((await home.admin.client.get('/projects').expect(200)).body).toEqual([]);
  });
});
