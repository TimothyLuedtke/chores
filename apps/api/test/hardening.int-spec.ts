import { LIMITS } from '@chores/shared';
import { hashToken, newToken } from '../src/common/crypto.js';
import { GOOGLE_API, GoogleApiError } from '../src/modules/google-calendar/google-api.js';
import { SyncWorker } from '../src/modules/google-calendar/sync-worker.service.js';
import { CalendarSyncService } from '../src/modules/google-calendar/calendar-sync.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  TEST_PASSWORD,
  anonymous,
  choreBody,
  createChore,
  createHousehold,
  type TestMember,
} from './support/factory.js';
import { FakeGoogle } from './support/fake-google.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

/**
 * Tests for the rules that keep one household, one member, or one bad request
 * from harming the others: who may do what to whom, links that work once,
 * limits on how much a household can hold, and input the database cannot store.
 */
describe('hardening', () => {
  let t: TestApp;
  const google = new FakeGoogle();

  beforeAll(async () => {
    t = await createTestApp({ overrides: [{ provide: GOOGLE_API, useValue: google }] });
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
    google.reset();
  });

  const signupBody = (token: string, n: number) => ({
    token,
    email: `new${n}@example.com`,
    password: TEST_PASSWORD,
    displayName: `New ${n}`,
    householdName: `House ${n}`,
    timezone: 'UTC',
  });

  describe('links that work once', () => {
    it('a sign-up link used by two people at the same moment makes one household', async () => {
      const owner = await createHousehold(t, { appOwner: true });
      const { token } = (await owner.admin.client.post('/admin/signup-invites').expect(201)).body;

      const results = await Promise.all([
        anonymous(t).post('/auth/signup', signupBody(token, 1)),
        anonymous(t).post('/auth/signup', signupBody(token, 2)),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
      // The owner's household plus exactly one new one. The loser left nothing behind.
      expect(await t.prisma.household.count()).toBe(2);
      expect(await t.prisma.user.count({ where: { email: { startsWith: 'new' } } })).toBe(1);
    });

    it('a reset link used twice at the same moment changes the password once', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const { token } = (
        await home.admin.client.post(`/members/${timberly.id}/password-reset`).expect(201)
      ).body;

      const results = await Promise.all([
        anonymous(t).post(`/auth/reset/${token}`, { password: 'first new password' }),
        anonymous(t).post(`/auth/reset/${token}`, { password: 'second new password' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 404]);
    });

    it('only the newest reset link works', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const issue = async () =>
        (await home.admin.client.post(`/members/${timberly.id}/password-reset`).expect(201)).body
          .token as string;
      const first = await issue();
      const second = await issue();

      await anonymous(t).get(`/invites/${first}`).expect(404);
      await anonymous(t)
        .post(`/auth/reset/${first}`, { password: 'a brand new password' })
        .expect(404);
      await anonymous(t)
        .post(`/auth/reset/${second}`, { password: 'a brand new password' })
        .expect(204);
    });

    it('changing your own password voids a reset link issued earlier', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const { token } = (
        await home.admin.client.post(`/members/${timberly.id}/password-reset`).expect(201)
      ).body;

      await timberly.client
        .put('/auth/password', {
          currentPassword: TEST_PASSWORD,
          newPassword: 'my own new password',
        })
        .expect(204);
      await anonymous(t)
        .post(`/auth/reset/${token}`, { password: 'someone elses choice' })
        .expect(404);
    });
  });

  describe('the app owner', () => {
    it('cannot be removed, demoted, or have their password reset by another admin', async () => {
      const home = await createHousehold(t, { appOwner: true });
      const owner = home.admin;
      const other = await home.addMember('Timberly', 'ADMIN');

      await other.client.delete(`/members/${owner.id}`).expect(403);
      await other.client.patch(`/members/${owner.id}`, { role: 'MEMBER' }).expect(403);
      await other.client.post(`/members/${owner.id}/password-reset`).expect(403);

      // Nothing changed, and the owner can still act.
      const me = (await owner.client.get('/auth/me').expect(200)).body;
      expect(me.member).toMatchObject({ role: 'ADMIN', isActive: true });
      expect(await t.prisma.passwordReset.count()).toBe(0);
    });

    it('can give up their own admin role when another admin remains, and reset their own password', async () => {
      const home = await createHousehold(t, { appOwner: true });
      const owner = home.admin;
      await home.addMember('Timberly', 'ADMIN');

      await owner.client.post(`/members/${owner.id}/password-reset`).expect(201);
      await owner.client.patch(`/members/${owner.id}`, { role: 'MEMBER' }).expect(200);
    });
  });

  describe('removing a member', () => {
    it('an admin cannot remove themselves', async () => {
      const home = await createHousehold(t);
      await home.addMember('Timberly', 'ADMIN');
      const res = await home.admin.client.delete(`/members/${home.admin.id}`).expect(409);
      expect(res.body.message).toMatch(/cannot remove yourself/);
    });

    it('replaces the join link, so the person removed cannot use the old one to return', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const before = (await home.admin.client.get('/household/invite').expect(200)).body.token;

      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);

      await anonymous(t).get(`/invites/${before}`).expect(404);
      await anonymous(t)
        .post('/auth/signup', {
          token: before,
          email: 'back@example.com',
          password: TEST_PASSWORD,
          displayName: 'Back',
        })
        .expect(404);
      const after = (await home.admin.client.get('/household/invite').expect(200)).body.token;
      expect(after).not.toBe(before);
      await anonymous(t).get(`/invites/${after}`).expect(200);
    });

    it('voids a reset link issued for them', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const { token } = (
        await home.admin.client.post(`/members/${timberly.id}/password-reset`).expect(201)
      ).body;
      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
      await anonymous(t)
        .post(`/auth/reset/${token}`, { password: 'a brand new password' })
        .expect(404);
    });

    it("withdraws the app's access to their Google account", async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      // Connect Timberly, and let the first sync create her calendar.
      google.exchange = {
        refreshToken: 'timberly-refresh',
        accessToken: 'access',
        email: 'm@gmail.example',
      };
      const begin = await timberly.client.get('/google/connect').expect(302);
      const state = new URL(begin.headers.location as string).searchParams.get('state') as string;
      await timberly.client
        .get(`/google/callback?code=ok&state=${encodeURIComponent(state)}`)
        .expect(302);
      await t.app.get(SyncWorker).runDue();
      expect(google.calendars.size).toBe(1);

      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
      // The cleanup runs after the response, so give it a moment.
      await expect.poll(() => google.revoked).toEqual(['timberly-refresh']);
      expect(google.calendars.size).toBe(0);
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });
  });

  describe('the join link', () => {
    it('is the same for two admins who open it at the same moment', async () => {
      const home = await createHousehold(t);
      const other = await home.addMember('Timberly', 'ADMIN');
      const [a, b] = await Promise.all([
        home.admin.client.get('/household/invite').expect(200),
        other.client.get('/household/invite').expect(200),
      ]);
      expect(a.body.token).toBe(b.body.token);
      expect(await t.prisma.householdInvite.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('is replaced when the stored copy can no longer be read', async () => {
      const home = await createHousehold(t);
      const before = (await home.admin.client.get('/household/invite').expect(200)).body.token;
      // As after a change of encryption key: the stored copy is unreadable.
      await t.prisma.householdInvite.updateMany({ data: { tokenEnc: 'not.a.value' } });

      const after = (await home.admin.client.get('/household/invite').expect(200)).body.token;
      expect(after).not.toBe(before);
      await anonymous(t).get(`/invites/${before}`).expect(404);
      await anonymous(t).get(`/invites/${after}`).expect(200);
    });
  });

  describe('limits', () => {
    it(`a household holds at most ${LIMITS.members} members`, async () => {
      const home = await createHousehold(t);
      await t.prisma.member.createMany({
        data: Array.from({ length: LIMITS.members - 1 }, (_, i) => ({
          householdId: home.id,
          displayName: `Member ${i}`,
          role: 'MEMBER' as const,
        })),
      });
      const full = await home.admin.client
        .post('/members', { displayName: 'One too many' })
        .expect(409);
      expect(full.body.message).toContain(String(LIMITS.members));

      // Joining by link is refused too.
      const { token } = (await home.admin.client.get('/household/invite').expect(200)).body;
      await anonymous(t)
        .post('/auth/signup', {
          token,
          email: 'late@example.com',
          password: TEST_PASSWORD,
          displayName: 'Late',
        })
        .expect(409);
      expect(await t.prisma.user.count({ where: { email: 'late@example.com' } })).toBe(0);
    });

    it(`a household holds at most ${LIMITS.chores} chores, not counting archived ones`, async () => {
      const home = await createHousehold(t);
      const first = await createChore(home.admin);
      await t.prisma.chore.createMany({
        data: Array.from({ length: LIMITS.chores - 1 }, (_, i) => ({
          householdId: home.id,
          name: `Chore ${i}`,
          startDate: new Date('2026-10-05'),
          repeatKind: 'AS_NEEDED' as const,
          assignmentKind: 'ANYONE' as const,
          createdAt: t.clock.now(),
        })),
      });
      await home.admin.client.post('/chores', choreBody({ name: 'One too many' })).expect(409);
      await home.admin.client.post('/starter-chores/import', { keys: ['dishes'] }).expect(409);

      // Archiving one makes room, and restoring it then needs room again.
      await home.admin.client.delete(`/chores/${first.id}`).expect(204);
      await home.admin.client.post('/chores', choreBody({ name: 'Fits now' })).expect(201);
      await home.admin.client.patch(`/chores/${first.id}`, { archived: false }).expect(409);
    });

    it(`a chore holds at most ${LIMITS.subtasksPerChore} parts`, async () => {
      const home = await createHousehold(t);
      const chore = await createChore(home.admin);
      await t.prisma.subtask.createMany({
        data: Array.from({ length: LIMITS.subtasksPerChore }, (_, position) => ({
          choreId: chore.id,
          name: `Part ${position}`,
          position,
        })),
      });
      await home.admin.client
        .post(`/chores/${chore.id}/subtasks`, { name: 'One too many' })
        .expect(409);

      const tooMany = Array.from({ length: LIMITS.subtasksPerChore + 1 }, (_, i) => ({
        name: `Part ${i}`,
      }));
      await home.admin.client.post('/chores', choreBody({ subtasks: tooMany })).expect(400);
    });

    it(`each list holds at most ${LIMITS.listItems} entries`, async () => {
      const home = await createHousehold(t);
      await t.prisma.tag.createMany({
        data: Array.from({ length: LIMITS.listItems }, (_, i) => ({
          householdId: home.id,
          name: `tag ${i}`,
        })),
      });
      await home.admin.client.post('/tags', { name: 'one too many' }).expect(409);
      // Other lists are counted separately.
      await home.admin.client.post('/projects', { name: 'Spring clean' }).expect(201);
    });

    it(`a household holds at most ${LIMITS.awayPeriods} sets of upcoming away dates`, async () => {
      const home = await createHousehold(t);
      await t.prisma.awayPeriod.createMany({
        data: Array.from({ length: LIMITS.awayPeriods }, () => ({
          householdId: home.id,
          memberId: home.admin.id,
          startsOn: new Date('2026-11-01'),
          endsOn: new Date('2026-11-02'),
        })),
      });
      await home.admin.client
        .post('/away-periods', { startsOn: '2026-12-01', endsOn: '2026-12-02' })
        .expect(409);
    });
  });

  describe('input the app cannot use', () => {
    it('refuses text holding a NUL character, in a body, a query, or a path', async () => {
      const home = await createHousehold(t);
      const tim = home.admin;
      const res = await tim.client.post('/chores', choreBody({ name: 'Vac\u0000uum' })).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      await tim.client.post('/chores', choreBody({ subtasks: [{ name: 'a\u0000b' }] })).expect(400);
      await tim.client.get('/chores?areaId=%00').expect(400);
      await tim.client.get('/chores/abc%00def').expect(400);
    });

    it('treats a session cookie that is not plain text as no session', async () => {
      await anonymous(t).withCookie('sid=j:{"a":1}').get('/members').expect(401);
      await anonymous(t)
        .withCookie(`sid=${'x'.repeat(5000)}`)
        .get('/members')
        .expect(401);
    });

    it('refuses dates outside a sensible range', async () => {
      const home = await createHousehold(t);
      await home.admin.client.post('/chores', choreBody({ startDate: '0200-01-01' })).expect(400);
      await home.admin.client.post('/chores', choreBody({ startDate: '9999-12-31' })).expect(400);
      await home.admin.client.post('/chores', choreBody({ startDate: '2031-02-28' })).expect(201);
    });

    it('refuses an over-long ID', async () => {
      const home = await createHousehold(t);
      await home.admin.client.post('/chores', choreBody({ areaId: 'a'.repeat(65) })).expect(400);
      await home.admin.client
        .post('/chores', choreBody({ assignmentKind: 'FIXED', ownerMemberId: 'm'.repeat(65) }))
        .expect(400);
    });
  });

  describe('history paging', () => {
    it("does not accept another household's entry as a place to start from", async () => {
      const mine = await createHousehold(t);
      const theirs = await createHousehold(t);
      const myChore = await createChore(mine.admin);
      const theirChore = await createChore(theirs.admin);
      await mine.admin.client.post(`/chores/${myChore.id}/completions`, {}).expect(201);
      const their = (
        await theirs.admin.client.post(`/chores/${theirChore.id}/completions`, {}).expect(201)
      ).body;

      await mine.admin.client
        .get(`/chores/${myChore.id}/completions?cursor=${their.completion.id}`)
        .expect(404);
      await mine.admin.client
        .get(`/chores/${myChore.id}/completions?cursor=no-such-entry`)
        .expect(404);
    });
  });

  describe('Google Calendar', () => {
    async function begin(member: TestMember): Promise<string> {
      const res = await member.client.get('/google/connect').expect(302);
      return new URL(res.headers.location as string).searchParams.get('state') as string;
    }

    it('gives ten minutes to finish connecting', async () => {
      const home = await createHousehold(t);
      const state = await begin(home.admin);
      t.clock.advance(11 * 60_000);
      const res = await home.admin.client
        .get(`/google/callback?code=ok&state=${encodeURIComponent(state)}`)
        .expect(302);
      expect(res.headers.location).toBe('http://localhost:3000/settings?google=error');
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });

    it('ignores whatever else Google adds to the address it sends people back to', async () => {
      const home = await createHousehold(t);
      const state = await begin(home.admin);
      const res = await home.admin.client
        .get(
          `/google/callback?code=ok&state=${encodeURIComponent(state)}&scope=a%20b&authuser=0&prompt=consent&something_new=1&list=a&list=b`,
        )
        .expect(302);
      expect(res.headers.location).toBe('http://localhost:3000/settings?google=connected');
    });

    it("shows Google's own words for a Google failure, and nothing internal for any other", async () => {
      const home = await createHousehold(t);
      const tim = home.admin;
      await createChore(tim, { startDate: '2026-10-07' });
      const state = await begin(tim);
      await tim.client
        .get(`/google/callback?code=ok&state=${encodeURIComponent(state)}`)
        .expect(302);
      const worker = t.app.get(SyncWorker);
      await worker.runDue();

      // An internal failure: the sync itself throws something that is not from Google.
      const sync = t.app.get(CalendarSyncService);
      const original = sync.sync.bind(sync);
      sync.sync = async () => {
        throw new Error('relation "Secret" does not exist at character 15');
      };
      try {
        await tim.client.post('/google/sync').expect(200);
        for (const minutes of [0, 1, 5, 30]) {
          t.clock.advance(minutes * 60_000);
          await worker.runDue();
        }
      } finally {
        sync.sync = original;
      }
      const internal = (await tim.client.get('/google/connection').expect(200)).body;
      expect(internal.lastSyncStatus).toBe('ERROR');
      expect(internal.lastSyncDetail).not.toMatch(/Secret|relation/);

      // A failure reported by Google is passed on in Google's words.
      google.failNext(new GoogleApiError('OTHER', 'Calendar usage limits exceeded', 403), Infinity);
      await tim.client.post('/google/sync').expect(200);
      for (const minutes of [0, 1, 5, 30]) {
        t.clock.advance(minutes * 60_000);
        await worker.runDue();
      }
      const fromGoogle = (await tim.client.get('/google/connection').expect(200)).body;
      expect(fromGoogle.lastSyncDetail).toBe('Google said: Calendar usage limits exceeded');
    });
  });

  describe('sessions', () => {
    it('a made-up or expired session is refused the same way', async () => {
      const home = await createHousehold(t);
      const token = newToken();
      const user = await t.prisma.user.findFirstOrThrow({ where: { id: home.admin.userId } });
      await t.prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(t.clock.now().getTime() - 1000),
          lastSeenAt: t.clock.now(),
        },
      });
      await anonymous(t).withCookie(`sid=${token}`).get('/members').expect(401);
      await anonymous(t).withCookie(`sid=${newToken()}`).get('/members').expect(401);
    });
  });
});
