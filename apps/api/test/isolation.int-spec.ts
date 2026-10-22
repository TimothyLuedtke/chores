import { createTestApp, type TestApp } from './support/app.js';
import {
  choreBody,
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';
import { registeredRoutes } from './support/routes.js';

/**
 * Household isolation: nobody can read or change another household's data.
 *
 * Two households are seeded. For every route that takes an ID, a member of
 * one asks for the other's record and must get 404, never 403, so the API
 * does not even reveal that the record exists. Every list endpoint must
 * return none of the other household's rows.
 *
 * The tables below are checked against the app's real route list, so a new
 * endpoint fails this file until it is added to one of them.
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
/** Which of the other household's records fills the `:id` in a path. */
type Target =
  | 'member'
  | 'area'
  | 'tag'
  | 'preset'
  | 'project'
  | 'chore'
  | 'subtask'
  | 'completion'
  | 'away'
  | 'feedback';

const ID_ROUTES: [Method, string, Target, Record<string, unknown>?][] = [
  ['patch', '/members/:id', 'member', { displayName: 'Renamed' }],
  ['delete', '/members/:id', 'member'],
  ['post', '/members/:id/password-reset', 'member'],
  ['delete', '/away-periods/:id', 'away'],
  ['patch', '/areas/:id', 'area', { name: 'Renamed' }],
  ['delete', '/areas/:id', 'area'],
  ['patch', '/tags/:id', 'tag', { name: 'Renamed' }],
  ['delete', '/tags/:id', 'tag'],
  ['patch', '/cadence-presets/:id', 'preset', { name: 'Renamed' }],
  ['delete', '/cadence-presets/:id', 'preset'],
  ['patch', '/projects/:id', 'project', { name: 'Renamed' }],
  ['delete', '/projects/:id', 'project'],
  ['get', '/chores/:id', 'chore'],
  ['patch', '/chores/:id', 'chore', { name: 'Renamed' }],
  ['delete', '/chores/:id', 'chore'],
  ['put', '/chores/:id/rotation', 'chore', { memberIds: ['SELF'], rule: 'IN_TURN' }],
  ['post', '/chores/:id/subtasks', 'chore', { name: 'Step' }],
  ['put', '/chores/:id/subtasks/order', 'chore', { subtaskIds: [] }],
  ['patch', '/subtasks/:id', 'subtask', { name: 'Renamed' }],
  ['delete', '/subtasks/:id', 'subtask'],
  ['put', '/subtasks/:id/tick', 'subtask'],
  ['delete', '/subtasks/:id/tick', 'subtask'],
  ['post', '/chores/:id/completions', 'chore', {}],
  ['get', '/chores/:id/completions', 'chore'],
  ['patch', '/completions/:id', 'completion', { actualMinutes: 5 }],
  ['delete', '/completions/:id', 'completion'],
  ['post', '/chores/:id/skip', 'chore'],
  ['delete', '/chores/:id/skip', 'chore'],
  ['put', '/chores/:id/snooze', 'chore', { until: '2026-12-01' }],
  ['delete', '/chores/:id/snooze', 'chore'],
  ['post', '/chores/:id/suggestion/accept', 'chore'],
  ['post', '/chores/:id/suggestion/dismiss', 'chore'],
  ['patch', '/feedback/:id', 'feedback', { status: 'DONE' }],
  ['delete', '/feedback/:id', 'feedback'],
];

/** Endpoints that return rows. None may contain anything from the other household. */
const LIST_ROUTES: string[] = [
  '/household',
  '/members',
  '/away-periods',
  '/areas',
  '/tags',
  '/cadence-presets',
  '/projects',
  '/chores',
  '/chores?archived=true',
  '/views/today',
  '/views/areas',
  '/views/tags?days=90',
  '/views/as-needed',
  '/calendar?from=2026-09-01&to=2026-12-31&showCompleted=true&showProjected=true',
  '/me/calendar-filter',
  '/reports/history?from=2026-01-01&to=2026-12-31&groupBy=chore',
  '/reports/history?from=2026-01-01&to=2026-12-31&groupBy=area',
  '/reports/history?from=2026-01-01&to=2026-12-31&groupBy=tag',
  '/reports/workload?days=30',
  '/reports/split?from=2026-01-01&to=2026-12-31',
  '/google/connection',
  '/auth/me',
  '/household/invite',
  '/feedback',
];

/**
 * Routes with no ID in the path that do not list rows. Each acts only on the
 * caller's own session, member, or household, which comes from the session
 * and never from the request. Where a body can name other records, the
 * "references in a body" tests below cover it.
 */
const SELF_SCOPED_ROUTES: string[] = [
  'POST /auth/signup',
  'POST /auth/login',
  'POST /auth/logout',
  'PATCH /auth/me',
  'PUT /auth/password',
  'POST /auth/reset/:token',
  'GET /invites/:token',
  'GET /health',
  'PATCH /household',
  'PUT /household/target-split',
  'POST /household/invite/reset',
  'POST /admin/signup-invites',
  'POST /members',
  'POST /away-periods',
  'POST /areas',
  'POST /tags',
  'POST /cadence-presets',
  'POST /projects',
  'GET /starter-chores',
  'POST /starter-chores/import',
  'POST /chores',
  'PUT /me/calendar-filter',
  'GET /google/connect',
  'GET /google/callback',
  'PATCH /google/connection',
  'POST /google/sync',
  'DELETE /google/connection',
  // Proposals only ever name the caller's own chores: see assistant.int-spec.ts.
  'GET /assistant',
  'POST /assistant/messages',
  'POST /feedback',
  'GET /feedback/summary',
  'POST /feedback/seen',
];

const MARKER = 'ZZ-OTHER-HOUSEHOLD';

describe('household isolation', () => {
  let t: TestApp;
  let mine: TestHousehold;
  let theirs: TestHousehold;
  let me: TestMember;
  let them: TestMember;
  let ids: Record<Target, string>;
  let theirIds: string[];

  beforeAll(async () => {
    t = await createTestApp();
    await t.resetDb();

    mine = await createHousehold(t, { name: 'Mine' });
    me = mine.admin;
    theirs = await createHousehold(t, { name: `${MARKER} home`, adminName: `${MARKER} admin` });
    them = theirs.admin;

    // Everything the other household owns carries the marker in its name.
    const theirSecond = await theirs.addMember(`${MARKER} second`);
    const area = (await them.client.post('/areas', { name: `${MARKER} area` }).expect(201)).body;
    const tag = (await them.client.post('/tags', { name: `${MARKER} tag` }).expect(201)).body;
    const preset = (
      await them.client
        .post('/cadence-presets', {
          name: `${MARKER} preset`,
          intervalCount: 5,
          intervalUnit: 'DAY',
        })
        .expect(201)
    ).body;
    const project = (await them.client.post('/projects', { name: `${MARKER} project` }).expect(201))
      .body;
    const chore = await createChore(them, {
      name: `${MARKER} chore`,
      notes: `${MARKER} notes`,
      intervalUnit: 'DAY',
      startDate: '2026-10-01',
      areaId: area.id,
      tagIds: [tag.id],
      projectId: project.id,
      onCalendar: true,
      assignmentKind: 'ROTATING',
      rotationMemberIds: [them.id, theirSecond.id],
      subtasks: [{ name: `${MARKER} subtask` }],
    });
    await createChore(them, {
      name: `${MARKER} as needed`,
      repeatKind: 'AS_NEEDED',
      intervalCount: null,
      intervalUnit: null,
    });
    const archived = await createChore(them, { name: `${MARKER} archived` });
    await them.client.delete(`/chores/${archived.id}`).expect(204);
    const completion = (
      await them.client.post(`/chores/${chore.id}/completions`, { actualMinutes: 12 }).expect(201)
    ).body.completion;
    const away = (
      await them.client
        .post('/away-periods', { startsOn: '2026-11-01', endsOn: '2026-11-05' })
        .expect(201)
    ).body;
    await them.client.put('/me/calendar-filter', { areaIds: [area.id] }).expect(200);
    const feedback = (
      await them.client
        .post('/feedback', { kind: 'PROBLEM', text: `${MARKER} feedback` })
        .expect(201)
    ).body;

    ids = {
      member: theirSecond.id,
      area: area.id,
      tag: tag.id,
      preset: preset.id,
      project: project.id,
      chore: chore.id,
      subtask: chore.subtasks[0].id,
      completion: completion.id,
      away: away.id,
      feedback: feedback.id,
    };
    theirIds = [theirs.id, them.id, archived.id, ...Object.values(ids)];
  });

  afterAll(async () => {
    await t.close();
  });

  it('accounts for every route the app has', () => {
    const covered = new Set<string>([
      ...ID_ROUTES.map(([method, path]) => `${method.toUpperCase()} ${path}`),
      ...LIST_ROUTES.map((path) => `GET ${path.split('?')[0]}`),
      ...SELF_SCOPED_ROUTES,
    ]);
    const actual = registeredRoutes(t.app);
    expect(actual.length).toBeGreaterThan(70);
    const uncovered = actual.filter((route) => !covered.has(route));
    expect(uncovered, 'Add each new route to a table in this file').toEqual([]);
    const stale = [...covered].filter((route) => !actual.includes(route));
    expect(stale, 'These table entries match no route').toEqual([]);
  });

  describe("another household's record is not found", () => {
    it.each(ID_ROUTES)('%s %s', async (method, path, target, body) => {
      const before = await snapshot();
      const url = path.replace(':id', ids[target]);
      const sent = body
        ? JSON.parse(JSON.stringify(body).replaceAll('"SELF"', JSON.stringify(me.id)))
        : undefined;
      const res = await me.client.send(method, url, sent);

      expect(res.status, `${method.toUpperCase()} ${url} answered ${res.status}`).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
      // The answer gives nothing away, and nothing was changed.
      expect(JSON.stringify(res.body)).not.toContain(MARKER);
      expect(await snapshot()).toEqual(before);
    });

    it('the same routes work for the household that owns the record', async () => {
      // A guard against a table that passes only because every path is wrong.
      await them.client.get(`/chores/${ids.chore}`).expect(200);
      await them.client.get(`/chores/${ids.chore}/completions`).expect(200);
      await them.client.patch(`/areas/${ids.area}`, { name: `${MARKER} area` }).expect(200);
      await them.client
        .patch(`/subtasks/${ids.subtask}`, { name: `${MARKER} subtask` })
        .expect(200);
      await them.client.patch(`/completions/${ids.completion}`, { actualMinutes: 12 }).expect(200);
    });
  });

  describe("a list never includes another household's rows", () => {
    it.each(LIST_ROUTES)('GET %s', async (path) => {
      const res = await me.client.get(path).expect(200);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(MARKER);
      for (const id of theirIds) expect(text).not.toContain(id);
    });

    it('the other household does see its own rows on the same endpoints', async () => {
      for (const path of [
        '/chores',
        '/areas',
        '/views/as-needed',
        '/reports/history?from=2026-01-01&to=2026-12-31&groupBy=chore',
      ]) {
        const res = await them.client.get(path).expect(200);
        expect(JSON.stringify(res.body)).toContain(MARKER);
      }
    });
  });

  describe("references in a body cannot reach another household's records", () => {
    const cases: [string, Method, string, () => Record<string, unknown>][] = [
      ['a chore in their area', 'post', '/chores', () => choreBody({ areaId: ids.area })],
      ['a chore with their tag', 'post', '/chores', () => choreBody({ tagIds: [ids.tag] })],
      ['a chore in their project', 'post', '/chores', () => choreBody({ projectId: ids.project })],
      [
        'a chore owned by their member',
        'post',
        '/chores',
        () => choreBody({ assignmentKind: 'FIXED', ownerMemberId: ids.member }),
      ],
      [
        'a rotation with their member',
        'post',
        '/chores',
        () => choreBody({ assignmentKind: 'ROTATING', rotationMemberIds: [me.id, ids.member] }),
      ],
      [
        'an away period for their member',
        'post',
        '/away-periods',
        () => ({ memberId: ids.member, startsOn: '2026-11-01', endsOn: '2026-11-02' }),
      ],
      [
        'a target share for their member',
        'put',
        '/household/target-split',
        () => ({
          shares: [
            { memberId: me.id, targetSharePct: 50 },
            { memberId: ids.member, targetSharePct: 50 },
          ],
        }),
      ],
    ];

    it.each(cases)('%s', async (_label, method, path, body) => {
      const before = await snapshot();
      const res = await me.client.send(method, path, body());
      expect(res.status).toBe(404);
      expect(await snapshot()).toEqual(before);
    });

    it('a check-off cannot credit their member, and a chore cannot be moved into their lists', async () => {
      const chore = await createChore(me, { name: 'Mine' });
      const before = await snapshot();
      await me.client.post(`/chores/${chore.id}/completions`, { doneBy: [ids.member] }).expect(404);
      await me.client.patch(`/chores/${chore.id}`, { areaId: ids.area }).expect(404);
      await me.client.patch(`/chores/${chore.id}`, { tagIds: [ids.tag] }).expect(404);
      await me.client.patch(`/chores/${chore.id}`, { projectId: ids.project }).expect(404);
      await me.client
        .put(`/chores/${chore.id}/rotation`, { memberIds: [ids.member], rule: 'IN_TURN' })
        .expect(404);
      await me.client
        .put(`/chores/${chore.id}/subtasks/order`, { subtaskIds: [ids.subtask] })
        .expect(400);
      expect(await snapshot()).toEqual(before);
    });
  });

  /** A fingerprint of every table, to prove a refused request changed nothing. */
  async function snapshot(): Promise<Record<string, unknown>> {
    const p = t.prisma;
    return {
      members: await p.member.findMany({ orderBy: { id: 'asc' } }),
      areas: await p.area.findMany({ orderBy: { id: 'asc' } }),
      tags: await p.tag.findMany({ orderBy: { id: 'asc' } }),
      presets: await p.cadencePreset.findMany({ orderBy: { id: 'asc' } }),
      projects: await p.project.findMany({ orderBy: { id: 'asc' } }),
      chores: await p.chore.findMany({ orderBy: { id: 'asc' } }),
      choreTags: await p.choreTag.count(),
      rotation: await p.choreRotationMember.findMany({
        orderBy: [{ choreId: 'asc' }, { position: 'asc' }],
      }),
      subtasks: await p.subtask.findMany({ orderBy: { id: 'asc' } }),
      completions: await p.completion.findMany({ orderBy: { id: 'asc' } }),
      participants: await p.completionParticipant.count(),
      skips: await p.choreSkip.count(),
      snoozes: await p.choreSnooze.count(),
      away: await p.awayPeriod.findMany({ orderBy: { id: 'asc' } }),
      resets: await p.passwordReset.count(),
    };
  }
});
