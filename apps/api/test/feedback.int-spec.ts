import { createTestApp, type TestApp } from './support/app.js';
import { createHousehold, type TestHousehold, type TestMember } from './support/factory.js';

const visit = (path: string, title: string) => ({ at: '2026-10-07T15:00:00.000Z', path, title });

describe('Feedback', () => {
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

  it('keeps a suggestion for the whole household to see, without any details attached', async () => {
    const created = await timberly.client
      .post('/feedback', {
        kind: 'SUGGESTION',
        text: '  Could the calendar start on Monday?  ',
        context: { visits: [visit('/calendar', 'Calendar')] },
      })
      .expect(201);
    expect(created.body).toMatchObject({
      kind: 'SUGGESTION',
      text: 'Could the calendar start on Monday?',
      status: 'NEW',
      authorName: 'Timberly',
      reply: null,
      context: null,
    });
    const list = (await tim.client.get('/feedback').expect(200)).body;
    expect(list.map((f: { text: string }) => f.text)).toEqual([
      'Could the calendar start on Monday?',
    ]);
  });

  it('keeps what led up to a problem, with the version and browser the server saw', async () => {
    const res = await timberly.client
      .send('post', '/feedback', {
        kind: 'PROBLEM',
        text: 'Checking off the bins said it was already done',
        context: {
          visits: [visit('/', 'Today'), visit('/chores/c1', 'Take out the bins')],
          errors: [
            {
              at: '2026-10-07T15:01:00.000Z',
              path: '/chores/c1',
              message: 'That was already checked off.',
            },
          ],
          screen: '390×844',
          appVersion: 'made-up',
          browser: 'made-up',
        },
      })
      .set('User-Agent', 'Mozilla/5.0 (Linux; Android 15) Chrome/141')
      .expect(400);
    // The page cannot claim the version or the browser.
    expect(res.body.code).toBe('VALIDATION_FAILED');

    const ok = await timberly.client
      .send('post', '/feedback', {
        kind: 'PROBLEM',
        text: 'Checking off the bins said it was already done',
        context: {
          visits: [visit('/chores/c1', 'Take out the bins')],
          errors: [{ at: '2026-10-07T15:01:00.000Z', path: '/chores/c1', message: 'Already.' }],
          screen: '390×844',
        },
      })
      .set('User-Agent', 'Mozilla/5.0 (Linux; Android 15) Chrome/141')
      .expect(201);
    expect(ok.body.context).toEqual({
      visits: [visit('/chores/c1', 'Take out the bins')],
      errors: [{ at: '2026-10-07T15:01:00.000Z', path: '/chores/c1', message: 'Already.' }],
      screen: '390×844',
      appVersion: null,
      browser: 'Mozilla/5.0 (Linux; Android 15) Chrome/141',
    });
  });

  it('checks what is sent', async () => {
    const post = (body: unknown) => timberly.client.post('/feedback', body);
    await post({ kind: 'PRAISE', text: 'Nice' }).expect(400);
    await post({ kind: 'NOTE', text: '   ' }).expect(400);
    await post({ kind: 'NOTE', text: 'x'.repeat(5001) }).expect(400);
    const many = Array.from({ length: 11 }, (_, i) => visit(`/p${i}`, null as never));
    await post({ kind: 'PROBLEM', text: 'Broke', context: { visits: many } }).expect(400);
    await post({
      kind: 'PROBLEM',
      text: 'Broke',
      context: { errors: [{ at: 'yesterday', path: '/', message: 'x' }] },
    }).expect(400);
    expect(await t.prisma.feedback.count()).toBe(0);
  });

  it('only ever lists the household’s own feedback', async () => {
    const neighbours = await createHousehold(t);
    await neighbours.admin.client
      .post('/feedback', { kind: 'NOTE', text: 'Next door' })
      .expect(201);
    await timberly.client.post('/feedback', { kind: 'NOTE', text: 'Ours' }).expect(201);
    const texts = (await tim.client.get('/feedback').expect(200)).body.map(
      (f: { text: string }) => f.text,
    );
    expect(texts).toEqual(['Ours']);
    // The option to list every household's is gone: asking for it is refused.
    await tim.client.get('/feedback?everyone=true').expect(400);
  });

  it('lets an admin set the status and reply, and nobody else', async () => {
    const item = (await timberly.client.post('/feedback', { kind: 'NOTE', text: 'Hi' }).expect(201))
      .body;
    await timberly.client.patch(`/feedback/${item.id}`, { status: 'DONE' }).expect(403);

    const replied = await tim.client
      .patch(`/feedback/${item.id}`, { status: 'PLANNED', reply: ' On the list for Saturday ' })
      .expect(200);
    expect(replied.body).toMatchObject({
      status: 'PLANNED',
      reply: 'On the list for Saturday',
      repliedByName: 'Tim',
    });
    expect(replied.body.repliedAt).not.toBeNull();

    const cleared = await tim.client.patch(`/feedback/${item.id}`, { reply: '' }).expect(200);
    expect(cleared.body).toMatchObject({ status: 'PLANNED', reply: null, repliedByName: null });
  });

  it('can be removed by whoever wrote it, or an admin', async () => {
    const sam = await home.addMember('Sam');
    const mine = (await timberly.client.post('/feedback', { kind: 'NOTE', text: 'A' }).expect(201))
      .body;
    const other = (await timberly.client.post('/feedback', { kind: 'NOTE', text: 'B' }).expect(201))
      .body;
    await sam.client.delete(`/feedback/${mine.id}`).expect(403);
    await timberly.client.delete(`/feedback/${mine.id}`).expect(204);
    await tim.client.delete(`/feedback/${other.id}`).expect(204);
    expect(await t.prisma.feedback.count()).toBe(0);
  });

  it('keeps Chores’ and Projects’ feedback apart, each with its own list and badge', async () => {
    const chores = await timberly.client
      .post('/feedback', { kind: 'SUGGESTION', text: 'Could the calendar start on Monday?' })
      .expect(201);
    expect(chores.body.app).toBe('CHORES');
    const projects = await timberly.client
      .post('/feedback', { app: 'PROJECTS', kind: 'NOTE', text: 'To buy is handy.' })
      .expect(201);
    expect(projects.body.app).toBe('PROJECTS');

    const listOf = async (query: string) =>
      ((await tim.client.get(`/feedback${query}`).expect(200)).body as { text: string }[]).map(
        (f) => f.text,
      );
    expect(await listOf('')).toEqual(['Could the calendar start on Monday?']);
    expect(await listOf('?app=CHORES')).toEqual(['Could the calendar start on Monday?']);
    expect(await listOf('?app=PROJECTS')).toEqual(['To buy is handy.']);

    // Each app's badge counts its own, and opening one page clears only that one.
    const unseen = async (query: string) =>
      (await tim.client.get(`/feedback/summary${query}`).expect(200)).body.unseen as number;
    expect(await unseen('')).toBe(1);
    expect(await unseen('?app=PROJECTS')).toBe(1);
    await tim.client.post('/feedback/seen?app=PROJECTS').expect(204);
    expect(await unseen('?app=PROJECTS')).toBe(0);
    expect(await unseen('?app=CHORES')).toBe(1);
    t.clock.advance(1000);
    await tim.client.post('/feedback/seen').expect(204);
    expect(await unseen('')).toBe(0);

    // A reply on Projects' feedback lights Projects' badge only.
    t.clock.advance(1000);
    await tim.client.patch(`/feedback/${projects.body.id}`, { reply: 'Thanks!' }).expect(200);
    const timberlyUnseen = async (query: string) =>
      (await timberly.client.get(`/feedback/summary${query}`).expect(200)).body.unseen as number;
    await timberly.client.post('/feedback/seen').expect(204);
    expect(await timberlyUnseen('?app=PROJECTS')).toBe(1);
    expect(await timberlyUnseen('')).toBe(0);

    await tim.client.get('/feedback?app=GARDEN').expect(400);
    await timberly.client.post('/feedback', { app: 'GARDEN', kind: 'NOTE', text: 'x' }).expect(400);
  });

  it('counts what others added or changed since the page was last opened', async () => {
    const unseen = async (member: TestMember) =>
      (await member.client.get('/feedback/summary').expect(200)).body.unseen;

    const item = (await timberly.client.post('/feedback', { kind: 'NOTE', text: 'Hi' }).expect(201))
      .body;
    await tim.client.post('/feedback', { kind: 'NOTE', text: 'Mine' }).expect(201);
    expect(await unseen(tim)).toBe(1);
    expect(await unseen(timberly)).toBe(1);

    t.clock.advance(60_000);
    await tim.client.post('/feedback/seen').expect(204);
    expect(await unseen(tim)).toBe(0);

    t.clock.advance(60_000);
    await timberly.client.post('/feedback/seen').expect(204);
    t.clock.advance(60_000);
    await tim.client.patch(`/feedback/${item.id}`, { reply: 'Thanks' }).expect(200);
    expect(await unseen(timberly)).toBe(1);
    expect(await unseen(tim)).toBe(0);
  });
});
