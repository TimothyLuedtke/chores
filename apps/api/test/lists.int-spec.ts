import { createTestApp, type TestApp } from './support/app.js';
import { createChore, createHousehold } from './support/factory.js';

describe('lists', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
  });

  it('a new household starts with the default areas, tags, and presets', async () => {
    const home = await createHousehold(t);
    const areas = await home.admin.client.get('/areas').expect(200);
    expect(areas.body.map((a: { name: string }) => a.name)).toEqual([
      'Kitchen',
      'Bathroom',
      'Bedroom',
      'Living room',
      'Laundry',
      'Whole home',
    ]);
    const tags = await home.admin.client.get('/tags').expect(200);
    expect(tags.body.map((x: { name: string }) => x.name)).toEqual([
      'dust',
      'machine wash',
      'vacuum',
    ]);
    const presets = await home.admin.client.get('/cadence-presets').expect(200);
    expect(presets.body.map((p: { name: string }) => p.name)).toEqual([
      'Daily',
      'Every other day',
      'Weekly',
      'Every 2 weeks',
      'Monthly',
      'Every 2 months',
      'Quarterly',
      'Twice a year',
      'Yearly',
    ]);
    expect(presets.body[4]).toMatchObject({ intervalCount: 1, intervalUnit: 'MONTH' });
  });

  it('areas can be added, renamed, reordered, and removed', async () => {
    const home = await createHousehold(t);
    const garage = await home.admin.client.post('/areas', { name: ' Garage ' }).expect(201);
    expect(garage.body).toMatchObject({ name: 'Garage', sortOrder: 6 });

    const renamed = await home.admin.client
      .patch(`/areas/${garage.body.id}`, { name: 'Workshop', sortOrder: 0 })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Workshop', sortOrder: 0 });

    await home.admin.client.delete(`/areas/${garage.body.id}`).expect(204);
    await home.admin.client.delete(`/areas/${garage.body.id}`).expect(404);
  });

  it('names are unique within a household, and free to reuse in another', async () => {
    const home = await createHousehold(t);
    const other = await createHousehold(t);
    const clash = await home.admin.client.post('/areas', { name: 'Kitchen' }).expect(409);
    expect(clash.body.code).toBe('CONFLICT');
    await home.admin.client.post('/tags', { name: 'vacuum' }).expect(409);
    await home.admin.client
      .post('/cadence-presets', { name: 'Weekly', intervalCount: 1, intervalUnit: 'WEEK' })
      .expect(409);
    await other.admin.client.post('/areas', { name: 'Garage' }).expect(201);
    await home.admin.client.post('/areas', { name: 'Garage' }).expect(201);
  });

  it('removing an area or tag leaves its chores in place', async () => {
    const home = await createHousehold(t);
    const [kitchen] = (await home.admin.client.get('/areas').expect(200)).body;
    const [dust] = (await home.admin.client.get('/tags').expect(200)).body;
    const chore = await createChore(home.admin, { areaId: kitchen.id, tagIds: [dust.id] });

    await home.admin.client.delete(`/areas/${kitchen.id}`).expect(204);
    await home.admin.client.delete(`/tags/${dust.id}`).expect(204);

    const after = (await home.admin.client.get(`/chores/${chore.id}`).expect(200)).body;
    expect(after.areaId).toBeNull();
    expect(after.tagIds).toEqual([]);
  });

  it('tags and presets can be changed', async () => {
    const home = await createHousehold(t);
    const tag = await home.admin.client.post('/tags', { name: 'mop' }).expect(201);
    const renamed = await home.admin.client
      .patch(`/tags/${tag.body.id}`, { name: 'wet mop' })
      .expect(200);
    expect(renamed.body.name).toBe('wet mop');

    const preset = await home.admin.client
      .post('/cadence-presets', { name: 'Every 3 weeks', intervalCount: 3, intervalUnit: 'WEEK' })
      .expect(201);
    const changed = await home.admin.client
      .patch(`/cadence-presets/${preset.body.id}`, { intervalCount: 4, name: 'Every 4 weeks' })
      .expect(200);
    expect(changed.body).toMatchObject({
      name: 'Every 4 weeks',
      intervalCount: 4,
      intervalUnit: 'WEEK',
    });
    await home.admin.client.delete(`/cadence-presets/${preset.body.id}`).expect(204);

    await home.admin.client
      .post('/cadence-presets', { name: 'Bad', intervalCount: 0, intervalUnit: 'WEEK' })
      .expect(400);
    await home.admin.client
      .post('/cadence-presets', { name: 'Bad', intervalCount: 1, intervalUnit: 'FORTNIGHT' })
      .expect(400);
  });

  it('projects are archived, not deleted, and can be restored', async () => {
    const home = await createHousehold(t);
    const project = await home.admin.client
      .post('/projects', { name: 'Garage clear-out' })
      .expect(201);
    expect(project.body.archivedAt).toBeNull();
    const task = await createChore(home.admin, {
      name: 'Sort the shelves',
      repeatKind: 'ONE_TIME',
      projectId: project.body.id,
    });

    await home.admin.client.delete(`/projects/${project.body.id}`).expect(204);
    const list = await home.admin.client.get('/projects').expect(200);
    expect(list.body[0].archivedAt).not.toBeNull();
    // The task keeps its label.
    expect((await home.admin.client.get(`/chores/${task.id}`).expect(200)).body.projectId).toBe(
      project.body.id,
    );

    const restored = await home.admin.client
      .patch(`/projects/${project.body.id}`, { archived: false, name: 'Garage' })
      .expect(200);
    expect(restored.body).toMatchObject({ name: 'Garage', archivedAt: null });
  });

  describe('starter chores', () => {
    it('offers a ready-made list', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client.get('/starter-chores').expect(200);
      expect(res.body.length).toBeGreaterThan(20);
      expect(res.body[0]).toEqual(
        expect.objectContaining({
          key: expect.any(String),
          name: expect.any(String),
          area: expect.any(String),
        }),
      );
      const keys = res.body.map((s: { key: string }) => s.key);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it('copies the chosen ones into the household as normal chores', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client
        .post('/starter-chores/import', {
          keys: ['take-out-trash', 'change-sheets', 'clean-gutters'],
        })
        .expect(201);
      expect(res.body).toEqual({ created: 3 });

      const chores = (await home.admin.client.get('/chores?sort=name').expect(200)).body;
      expect(chores.map((c: { name: string }) => c.name)).toEqual([
        'Change the sheets',
        'Clean the gutters',
        'Take out the trash',
      ]);
      const sheets = chores[0];
      expect(sheets).toMatchObject({
        repeatKind: 'INTERVAL',
        intervalCount: 2,
        intervalUnit: 'WEEK',
        recurrenceBasis: 'COMPLETION_DATE',
        assignmentKind: 'ANYONE',
        estimatedMinutes: 15,
        onCalendar: false,
        startDate: '2026-10-07',
      });
      expect(sheets.tagIds).toHaveLength(1);
      expect(sheets.state.dueOn).toBe('2026-10-07');
      // A yearly chore is rare enough to get its own calendar event.
      expect(chores[1].onCalendar).toBe(true);
    });

    it('creates a missing area or tag by name', async () => {
      const home = await createHousehold(t);
      const [kitchen] = (await home.admin.client.get('/areas').expect(200)).body;
      await home.admin.client.delete(`/areas/${kitchen.id}`).expect(204);
      await home.admin.client.post('/starter-chores/import', { keys: ['dishes'] }).expect(201);
      const areas = (await home.admin.client.get('/areas').expect(200)).body;
      expect(areas.filter((a: { name: string }) => a.name === 'Kitchen')).toHaveLength(1);
    });

    it('rejects a key that is not on the list', async () => {
      const home = await createHousehold(t);
      await home.admin.client
        .post('/starter-chores/import', { keys: ['fly-to-the-moon'] })
        .expect(400);
      await home.admin.client.post('/starter-chores/import', { keys: [] }).expect(400);
      expect(await t.prisma.chore.count()).toBe(0);
    });
  });
});
