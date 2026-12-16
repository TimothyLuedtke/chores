import { hashToken } from '../src/common/crypto.js';
import { SESSION_COOKIE } from '../src/modules/auth/session.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import { anonymous, createHousehold, TEST_PASSWORD } from './support/factory.js';

describe('accounts and sessions', () => {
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

  function cookieFrom(res: { headers: Record<string, unknown> }): string {
    const raw = res.headers['set-cookie'] as string[] | undefined;
    const sid = raw?.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (!sid) throw new Error('No session cookie was set');
    return sid.split(';')[0] as string;
  }

  describe('sign-up', () => {
    it('creates a new household from a signup invite, with the new user as admin', async () => {
      const owner = await createHousehold(t, { appOwner: true });
      const invite = await owner.admin.client.post('/admin/signup-invites').expect(201);

      const info = await anonymous(t).get(`/invites/${invite.body.token}`).expect(200);
      expect(info.body).toEqual({ kind: 'SIGNUP', householdName: null });

      const res = await anonymous(t)
        .post('/auth/signup', {
          token: invite.body.token,
          email: ' New.Person@Example.com ',
          password: 'a long enough password',
          displayName: 'Pat',
          householdName: 'The Patch',
          timezone: 'Europe/London',
        })
        .expect(201);

      expect(res.body.user.email).toBe('new.person@example.com');
      expect(res.body.member).toMatchObject({ displayName: 'Pat', role: 'ADMIN', hasLogin: true });
      expect(res.body.household).toMatchObject({ name: 'The Patch', timezone: 'Europe/London' });
      expect(res.body.household.id).not.toBe(owner.id);

      // The cookie works, and the household starts with the default lists.
      const me = await anonymous(t).withCookie(cookieFrom(res)).get('/auth/me').expect(200);
      expect(me.body.member.displayName).toBe('Pat');
      const areas = await t.prisma.area.count({ where: { householdId: res.body.household.id } });
      expect(areas).toBe(6);
    });

    it('a signup invite works once', async () => {
      const owner = await createHousehold(t, { appOwner: true });
      const invite = await owner.admin.client.post('/admin/signup-invites').expect(201);
      const body = {
        token: invite.body.token,
        password: 'a long enough password',
        displayName: 'Pat',
        householdName: 'The Patch',
        timezone: 'UTC',
      };
      await anonymous(t)
        .post('/auth/signup', { ...body, email: 'one@example.com' })
        .expect(201);
      await anonymous(t)
        .post('/auth/signup', { ...body, email: 'two@example.com' })
        .expect(404);
      await anonymous(t).get(`/invites/${invite.body.token}`).expect(404);
    });

    it('a signup invite expires after 14 days', async () => {
      const owner = await createHousehold(t, { appOwner: true });
      const invite = await owner.admin.client.post('/admin/signup-invites').expect(201);
      t.clock.set('2026-10-22');
      await anonymous(t).get(`/invites/${invite.body.token}`).expect(404);
    });

    it('only the app owner can issue signup invites', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client.post('/admin/signup-invites').expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('joins an existing household from its invite link, as a member', async () => {
      const home = await createHousehold(t, { name: 'Maple Street' });
      const invite = await home.admin.client.get('/household/invite').expect(200);

      const info = await anonymous(t).get(`/invites/${invite.body.token}`).expect(200);
      expect(info.body).toEqual({ kind: 'HOUSEHOLD', householdName: 'Maple Street' });

      const res = await anonymous(t)
        .post('/auth/signup', {
          token: invite.body.token,
          email: 'timberly@example.com',
          password: 'a long enough password',
          displayName: 'Timberly',
        })
        .expect(201);
      expect(res.body.member.role).toBe('MEMBER');
      expect(res.body.household.id).toBe(home.id);

      const members = await home.admin.client.get('/members').expect(200);
      expect(members.body.map((m: { displayName: string }) => m.displayName)).toEqual([
        'Tim',
        'Timberly',
      ]);
    });

    it('rejects an unknown invite, a short password, and a reused email', async () => {
      const home = await createHousehold(t);
      const invite = await home.admin.client.get('/household/invite').expect(200);
      const body = {
        token: invite.body.token,
        email: 'someone@example.com',
        password: 'a long enough password',
        displayName: 'Sam',
      };

      await anonymous(t)
        .post('/auth/signup', { ...body, token: 'nope' })
        .expect(404);

      const short = await anonymous(t)
        .post('/auth/signup', { ...body, password: 'short' })
        .expect(400);
      expect(short.body.code).toBe('VALIDATION_FAILED');
      expect(short.body.details[0].field).toBe('password');

      const taken = await anonymous(t)
        .post('/auth/signup', { ...body, email: home.admin.email })
        .expect(409);
      expect(taken.body.code).toBe('CONFLICT');
    });

    it('rejects unknown fields', async () => {
      const res = await anonymous(t)
        .post('/auth/signup', {
          token: 'x',
          email: 'a@example.com',
          password: 'a long enough password',
          displayName: 'Sam',
          householdId: 'someone-elses',
        })
        .expect(400);
      expect(res.body.details.some((d: { field: string }) => d.field === 'householdId')).toBe(true);
    });

    it('a new household needs a name and a real time zone', async () => {
      const owner = await createHousehold(t, { appOwner: true });
      const invite = await owner.admin.client.post('/admin/signup-invites').expect(201);
      const body = {
        token: invite.body.token,
        email: 'pat@example.com',
        password: 'a long enough password',
        displayName: 'Pat',
      };
      await anonymous(t).post('/auth/signup', body).expect(400);
      await anonymous(t)
        .post('/auth/signup', { ...body, householdName: 'Home', timezone: 'Mars/Olympus' })
        .expect(400);
      // Neither failed attempt used up the invite.
      await anonymous(t)
        .post('/auth/signup', { ...body, householdName: 'Home', timezone: 'UTC' })
        .expect(201);
    });
  });

  describe('sign-in', () => {
    it('signs in with the right password and sets an HttpOnly cookie', async () => {
      const home = await createHousehold(t);
      const res = await anonymous(t)
        .post('/auth/login', { email: home.admin.email.toUpperCase(), password: TEST_PASSWORD })
        .expect(200);
      const raw = (res.headers['set-cookie'] as unknown as string[])[0] as string;
      expect(raw).toContain('HttpOnly');
      expect(raw).toContain('SameSite=Lax');
      expect(raw).toContain('Path=/');
      expect(res.body.member.id).toBe(home.admin.id);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const home = await createHousehold(t);
      const wrong = await anonymous(t)
        .post('/auth/login', { email: home.admin.email, password: 'not the password' })
        .expect(401);
      const unknown = await anonymous(t)
        .post('/auth/login', { email: 'nobody@example.com', password: TEST_PASSWORD })
        .expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.code).toBe('NOT_SIGNED_IN');
    });

    it('stores only a hash of the session token', async () => {
      const home = await createHousehold(t);
      const res = await anonymous(t)
        .post('/auth/login', { email: home.admin.email, password: TEST_PASSWORD })
        .expect(200);
      const token = cookieFrom(res).split('=')[1] as string;
      const sessions = await t.prisma.session.findMany({ where: { userId: home.admin.userId } });
      expect(sessions.some((s) => s.tokenHash === token)).toBe(false);
      expect(sessions.some((s) => s.tokenHash === hashToken(token))).toBe(true);
    });

    it('requires a session for everything that is not public', async () => {
      const res = await anonymous(t).get('/members').expect(401);
      expect(res.body.code).toBe('NOT_SIGNED_IN');
      await anonymous(t).withCookie(`${SESSION_COOKIE}=made-up`).get('/members').expect(401);
    });

    it('signing out ends the session', async () => {
      const home = await createHousehold(t);
      await home.admin.client.get('/auth/me').expect(200);
      await home.admin.client.post('/auth/logout').expect(204);
      await home.admin.client.get('/auth/me').expect(401);
    });

    it('a session lasts 30 days and is extended by use', async () => {
      const home = await createHousehold(t);
      t.clock.set('2026-10-27');
      await home.admin.client.get('/auth/me').expect(200); // day 20: extends to day 50
      t.clock.set('2026-11-20');
      await home.admin.client.get('/auth/me').expect(200); // day 44: still valid
      t.clock.set('2026-12-25');
      await home.admin.client.get('/auth/me').expect(401); // unused for 35 days
    });

    it('reports today in the household time zone', async () => {
      const home = await createHousehold(t, { timezone: 'Pacific/Auckland' });
      // 3 p.m. UTC on the 7th is already the 8th in Auckland.
      const me = await home.admin.client.get('/auth/me').expect(200);
      expect(me.body.today).toBe('2026-10-08');
    });
  });

  describe('cross-site protection', () => {
    it('rejects a write without the X-Requested-With header', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client
        .send('post', '/members', { displayName: 'Kid' }, { csrf: false })
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(await t.prisma.member.count({ where: { householdId: home.id } })).toBe(1);
    });

    it('allows reads without it', async () => {
      const home = await createHousehold(t);
      await home.admin.client.send('get', '/members', undefined, { csrf: false }).expect(200);
    });
  });

  describe('passwords', () => {
    it('changing the password ends other sessions but keeps this one', async () => {
      const home = await createHousehold(t);
      const other = await anonymous(t)
        .post('/auth/login', { email: home.admin.email, password: TEST_PASSWORD })
        .expect(200);
      const otherClient = anonymous(t).withCookie(cookieFrom(other));

      await home.admin.client
        .put('/auth/password', {
          currentPassword: 'wrong one',
          newPassword: 'a brand new password',
        })
        .expect(400);
      await home.admin.client
        .put('/auth/password', {
          currentPassword: TEST_PASSWORD,
          newPassword: 'a brand new password',
        })
        .expect(204);

      await home.admin.client.get('/auth/me').expect(200);
      await otherClient.get('/auth/me').expect(401);
      await anonymous(t)
        .post('/auth/login', { email: home.admin.email, password: TEST_PASSWORD })
        .expect(401);
      await anonymous(t)
        .post('/auth/login', { email: home.admin.email, password: 'a brand new password' })
        .expect(200);
    });

    it('an admin issues a one-time reset link that sets a new password', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');

      await timberly.client.post(`/members/${home.admin.id}/password-reset`).expect(403);
      const link = await home.admin.client
        .post(`/members/${timberly.id}/password-reset`)
        .expect(201);

      const info = await anonymous(t).get(`/invites/${link.body.token}`).expect(200);
      expect(info.body.kind).toBe('PASSWORD_RESET');

      await anonymous(t).post(`/auth/reset/${link.body.token}`, { password: 'short' }).expect(400);
      await anonymous(t)
        .post(`/auth/reset/${link.body.token}`, { password: 'timberly has a new one' })
        .expect(204);

      // Every session for that user ends, the new password works, and the link is spent.
      await timberly.client.get('/auth/me').expect(401);
      await anonymous(t)
        .post('/auth/login', { email: timberly.email, password: 'timberly has a new one' })
        .expect(200);
      await anonymous(t)
        .post(`/auth/reset/${link.body.token}`, { password: 'trying it again now' })
        .expect(404);
    });

    it('a reset link expires after 24 hours', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const link = await home.admin.client
        .post(`/members/${timberly.id}/password-reset`)
        .expect(201);
      t.clock.set('2026-10-08T15:00:01.000Z');
      await anonymous(t)
        .post(`/auth/reset/${link.body.token}`, { password: 'timberly has a new one' })
        .expect(404);
    });

    it('cannot issue a reset link for a member who does not sign in', async () => {
      const home = await createHousehold(t);
      const kid = await home.addNameOnly('Kid');
      await home.admin.client.post(`/members/${kid.id}/password-reset`).expect(400);
    });
  });

  describe('profile', () => {
    it('a member can change their own display name', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client.patch('/auth/me', { displayName: ' Timmy ' }).expect(200);
      expect(res.body.displayName).toBe('Timmy');
    });
  });

  describe('health', () => {
    it('answers without a session', async () => {
      const res = await anonymous(t).get('/health').expect(200);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });
});
