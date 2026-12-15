import { GOOGLE_API, GoogleApiError } from '../src/modules/google-calendar/google-api.js';
import {
  RECONNECT_MESSAGE,
  SyncWorker,
} from '../src/modules/google-calendar/sync-worker.service.js';
import { MaintenanceService } from '../src/modules/maintenance/maintenance.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  createChore,
  createHousehold,
  type TestHousehold,
  type TestMember,
} from './support/factory.js';
import { FakeGoogle } from './support/fake-google.js';

// Today starts as Wednesday October 7, 2026 in the test household's time zone.

const MINUTE = 60_000;

describe('Google Calendar', () => {
  let t: TestApp;
  let worker: SyncWorker;
  const google = new FakeGoogle();
  let home: TestHousehold;
  let tim: TestMember;

  beforeAll(async () => {
    t = await createTestApp({ overrides: [{ provide: GOOGLE_API, useValue: google }] });
    worker = t.app.get(SyncWorker);
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
    google.reset();
    home = await createHousehold(t);
    tim = home.admin;
  });

  /** Starts the Google round trip and returns the state value it issued. */
  async function begin(member: TestMember): Promise<string> {
    const res = await member.client.get('/google/connect').expect(302);
    const location = new URL(res.headers.location as string);
    expect(location.origin).toBe('https://accounts.google.test');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/v1/google/callback',
    );
    return location.searchParams.get('state') as string;
  }

  /** Connects a member and runs their first sync. */
  async function connect(member: TestMember, email = 'tim@gmail.example'): Promise<void> {
    google.exchange = { refreshToken: `refresh-${member.id}`, accessToken: 'access', email };
    const state = await begin(member);
    const res = await member.client.get(`/google/callback?code=ok&state=${state}`).expect(302);
    expect(res.headers.location).toBe('http://localhost:3000/settings?google=connected');
    await worker.runDue();
  }

  /**
   * Waits for the change listener to queue its jobs, one for each connected
   * calendar in the household, then runs them once they are due.
   */
  async function syncAfterChange(calendars = 1): Promise<number> {
    for (let i = 0; i < 100; i++) {
      if ((await t.prisma.calendarSyncJob.count({ where: { status: 'PENDING' } })) >= calendars)
        break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    t.clock.advance(11_000);
    return worker.runDue();
  }

  const connection = async (member: TestMember) =>
    (await member.client.get('/google/connection').expect(200)).body;
  const calendarCalls = () => google.calls.filter((c) => c !== 'accessToken');

  describe('connecting', () => {
    it('reports that nothing is connected yet', async () => {
      expect(await connection(tim)).toEqual({
        available: true,
        connected: false,
        googleEmail: null,
        summaryEnabled: true,
        eventsEnabled: true,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncDetail: null,
        syncPending: false,
      });
      await tim.client.patch('/google/connection', { summaryEnabled: false }).expect(409);
      await tim.client.post('/google/sync').expect(409);
      await tim.client.delete('/google/connection').expect(409);
    });

    it('stores the connection, creates a Chores calendar, and runs a first sync', async () => {
      await createChore(tim, {
        name: 'Vacuum',
        estimatedMinutes: 20,
        intervalCount: 2,
        startDate: '2026-10-07',
      });
      await connect(tim);

      expect(google.calendars.size).toBe(1);
      expect(google.onlyCalendar).toMatchObject({ name: 'Chores', timezone: 'America/Chicago' });
      expect(google.eventLines()).toEqual(['2026-10-07 Chores: 1 open to anyone']);

      const status = await connection(tim);
      expect(status).toMatchObject({
        connected: true,
        googleEmail: 'tim@gmail.example',
        summaryEnabled: true,
        eventsEnabled: true,
        lastSyncStatus: 'OK',
        lastSyncDetail: '1 on the calendar: 1 added, 0 changed, 0 removed.',
        syncPending: false,
      });
      expect(status.lastSyncAt).not.toBeNull();
    });

    it('stores the refresh token encrypted, never in the clear', async () => {
      await connect(tim);
      const rows = await t.prisma.googleConnection.findMany();
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(`refresh-${tim.id}`);
      expect(rows[0]?.refreshTokenEnc.split('.')).toHaveLength(3);
    });

    it('refuses a callback whose state does not match, and a state used twice', async () => {
      const state = await begin(tim);
      const wrong = await tim.client.get('/google/callback?code=ok&state=forged').expect(302);
      expect(wrong.headers.location).toBe('http://localhost:3000/settings?google=error');
      // The failed attempt spent the state value.
      const replay = await tim.client.get(`/google/callback?code=ok&state=${state}`).expect(302);
      expect(replay.headers.location).toBe('http://localhost:3000/settings?google=error');
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });

    it("refuses another member's state", async () => {
      const timberly = await home.addMember('Timberly');
      const state = await begin(tim);
      const res = await timberly.client.get(`/google/callback?code=ok&state=${state}`).expect(302);
      expect(res.headers.location).toBe('http://localhost:3000/settings?google=error');
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });

    it('reports a declined consent screen and a failed code exchange', async () => {
      let state = await begin(tim);
      const denied = await tim.client
        .get(`/google/callback?error=access_denied&state=${state}`)
        .expect(302);
      expect(denied.headers.location).toBe('http://localhost:3000/settings?google=denied');

      state = await begin(tim);
      const bad = await tim.client.get(`/google/callback?code=bad-code&state=${state}`).expect(302);
      expect(bad.headers.location).toBe('http://localhost:3000/settings?google=error');

      state = await begin(tim);
      google.exchange = { refreshToken: null, accessToken: 'access', email: null };
      const noToken = await tim.client.get(`/google/callback?code=ok&state=${state}`).expect(302);
      expect(noToken.headers.location).toBe('http://localhost:3000/settings?google=error');
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });

    it('needs a session', async () => {
      const { anonymous } = await import('./support/factory.js');
      await anonymous(t).get('/google/connect').expect(401);
      await anonymous(t).get('/google/callback?code=ok&state=x').expect(401);
    });
  });

  describe('what is written', () => {
    it('writes a daily summary and an event for each "on calendar" chore', async () => {
      await createChore(tim, {
        name: 'Vacuum',
        estimatedMinutes: 20,
        startDate: '2026-10-07',
        assignmentKind: 'FIXED',
        ownerMemberId: tim.id,
      });
      await createChore(tim, {
        name: 'Dishes',
        estimatedMinutes: 15,
        intervalUnit: 'DAY',
        startDate: '2026-10-07',
        recurrenceBasis: 'DUE_DATE',
        assignmentKind: 'FIXED',
        ownerMemberId: tim.id,
      });
      const gutters = await createChore(tim, {
        name: 'Clean gutters',
        notes: 'Ladder is in the garage',
        estimatedMinutes: 90,
        intervalUnit: 'YEAR',
        startDate: '2027-04-03',
        assignmentKind: 'FIXED',
        ownerMemberId: tim.id,
      });
      expect(gutters.onCalendar).toBe(true);
      await connect(tim);

      // Today has both chores. The daily one repeats on each of the next seven days.
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 2, 35 min',
        '2026-10-08 Chores: 1, 15 min',
        '2026-10-09 Chores: 1, 15 min',
        '2026-10-10 Chores: 1, 15 min',
        '2026-10-11 Chores: 1, 15 min',
        '2026-10-12 Chores: 1, 15 min',
        '2026-10-13 Chores: 1, 15 min',
        '2026-10-14 Chores: 2, 35 min',
        '2027-04-03 Clean gutters',
      ]);
      const events = [...google.onlyCalendar.events.values()];
      const today = events.find((e) => e.date === '2026-10-07');
      expect(today?.description).toBe(
        '• Dishes (15 min)\n• Vacuum (20 min)\n\nhttp://localhost:3000',
      );
      const event = events.find((e) => e.title === 'Clean gutters');
      expect(event?.description).toBe(
        `Ladder is in the garage\n\nAbout 90 min\n\nhttp://localhost:3000/chores/${gutters.id}`,
      );
    });

    it('a weekly chore due today also appears a week ahead, at the edge of the window', async () => {
      await createChore(tim, {
        name: 'Vacuum',
        startDate: '2026-10-07',
        recurrenceBasis: 'DUE_DATE',
      });
      await connect(tim);
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 1 open to anyone',
        '2026-10-14 Chores: 1 open to anyone',
      ]);
    });

    it('makes no Calendar calls when nothing has changed', async () => {
      await createChore(tim, { intervalCount: 2, startDate: '2026-10-07' });
      await connect(tim);
      google.calls = [];

      await tim.client.patch('/google/connection', {}).expect(200);
      expect(await worker.runDue()).toBe(1);
      expect(calendarCalls()).toEqual([]);
      expect((await connection(tim)).lastSyncDetail).toBe(
        '1 on the calendar: 0 added, 0 changed, 0 removed.',
      );
    });

    it('updates the calendar a few seconds after a change', async () => {
      const chore = await createChore(tim, {
        name: 'Vacuum',
        estimatedMinutes: 20,
        intervalCount: 2,
        startDate: '2026-10-07',
      });
      await connect(tim);
      google.calls = [];

      await tim.client.patch(`/chores/${chore.id}`, { name: 'Hoover' }).expect(200);
      expect((await connection(tim)).syncPending).toBe(true);
      // Not yet: a burst of edits is given ten seconds to settle.
      expect(await worker.runDue()).toBe(0);

      expect(await syncAfterChange()).toBe(1);
      expect(calendarCalls()).toEqual(['updateEvent']);
      expect([...google.onlyCalendar.events.values()][0]?.description).toContain(
        '• Hoover (20 min)',
      );
      expect((await connection(tim)).lastSyncDetail).toBe(
        '1 on the calendar: 0 added, 1 changed, 0 removed.',
      );
    });

    it('turns a burst of edits into one sync', async () => {
      const chore = await createChore(tim, { startDate: '2026-10-07' });
      await connect(tim);
      for (const name of ['A', 'B', 'C']) {
        await tim.client.patch(`/chores/${chore.id}`, { name }).expect(200);
      }
      await syncAfterChange();
      expect(await t.prisma.calendarSyncJob.count({ where: { status: 'PENDING' } })).toBe(0);
      const jobs = await t.prisma.calendarSyncJob.count();
      // The first sync, plus one for the three edits.
      expect(jobs).toBe(2);
    });

    it('moves an individual event when the chore is done, and removes a spent summary', async () => {
      const chore = await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-07',
        onCalendar: true,
      });
      await connect(tim);
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 1 open to anyone',
        '2026-10-07 Deep clean',
      ]);

      await tim.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
      await syncAfterChange();
      expect(google.eventLines()).toEqual(['2026-11-07 Deep clean']);
      expect((await connection(tim)).lastSyncDetail).toBe(
        '1 on the calendar: 0 added, 1 changed, 1 removed.',
      );
    });

    it('marks an overdue individual event and moves it to today', async () => {
      await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-01',
        onCalendar: true,
      });
      await connect(tim);
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 1 open to anyone',
        '2026-10-07 Overdue: Deep clean',
      ]);
    });

    it('lets each person choose the summary, the individual events, both, or neither', async () => {
      await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-07',
        onCalendar: true,
      });
      await connect(tim);

      const noSummary = await tim.client
        .patch('/google/connection', { summaryEnabled: false })
        .expect(200);
      expect(noSummary.body).toMatchObject({
        summaryEnabled: false,
        eventsEnabled: true,
        syncPending: true,
      });
      await worker.runDue();
      expect(google.eventLines()).toEqual(['2026-10-07 Deep clean']);

      await tim.client.patch('/google/connection', { eventsEnabled: false }).expect(200);
      await worker.runDue();
      expect(google.eventLines()).toEqual([]);

      await tim.client.patch('/google/connection', { summaryEnabled: true }).expect(200);
      await worker.runDue();
      expect(google.eventLines()).toEqual(['2026-10-07 Chores: 1 open to anyone']);

      await tim.client.patch('/google/connection', { summaryEnabled: 'yes' }).expect(400);
    });

    it("puts a rotating chore on the calendar of whoever's turn it is", async () => {
      const timberly = await home.addMember('Timberly');
      const chore = await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-07',
        onCalendar: true,
        assignmentKind: 'ROTATING',
        rotationMemberIds: [tim.id, timberly.id],
      });
      await connect(tim, 'tim@gmail.example');
      await connect(timberly, 'timberly@gmail.example');
      const [timCalendar, timberlyCalendar] = [...google.calendars.keys()] as [string, string];
      expect(google.eventLines(timCalendar)).toEqual([
        '2026-10-07 Chores: 1',
        '2026-10-07 Deep clean',
      ]);
      expect(google.eventLines(timberlyCalendar)).toEqual([]);

      await tim.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
      expect(await syncAfterChange(2)).toBe(2);
      expect(google.eventLines(timCalendar)).toEqual([]);
      expect(google.eventLines(timberlyCalendar)).toEqual(['2026-11-07 Deep clean']);
      expect((await connection(timberly)).googleEmail).toBe('timberly@gmail.example');
    });

    it("leaves another household's calendar alone", async () => {
      const other = await createHousehold(t);
      await createChore(other.admin, { name: 'Theirs', intervalCount: 2, startDate: '2026-10-07' });
      await connect(tim);
      await connect(other.admin, 'other@gmail.example');
      google.calls = [];

      await createChore(tim, { name: 'Ours', intervalCount: 2, startDate: '2026-10-07' });
      await syncAfterChange();
      const [timCalendar, otherCalendar] = [...google.calendars.keys()] as [string, string];
      expect(google.eventLines(timCalendar)).toEqual(['2026-10-07 Chores: 1 open to anyone']);
      expect(google.eventLines(otherCalendar)).toEqual(['2026-10-07 Chores: 1 open to anyone']);
      // Only one calendar was touched, once.
      expect(calendarCalls()).toEqual(['insertEvent']);
    });
  });

  describe('keeping Google in step', () => {
    it('Sync now puts back an event that was deleted in Google', async () => {
      await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-07',
        onCalendar: true,
      });
      await connect(tim);
      const calendar = google.onlyCalendar;
      const [firstId] = [...calendar.events.keys()] as [string];
      calendar.events.delete(firstId);
      expect(calendar.events.size).toBe(1);

      // An ordinary sync trusts its records and does not notice.
      await tim.client.patch('/google/connection', {}).expect(200);
      await worker.runDue();
      expect(calendar.events.size).toBe(1);

      const res = await tim.client.post('/google/sync').expect(200);
      expect(res.body.syncPending).toBe(true);
      await worker.runDue();
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 1 open to anyone',
        '2026-10-07 Deep clean',
      ]);
    });

    it('recreates the Chores calendar if it was deleted in Google', async () => {
      await createChore(tim, {
        name: 'Deep clean',
        intervalUnit: 'MONTH',
        startDate: '2026-10-07',
        onCalendar: true,
      });
      await connect(tim);
      google.calendars.clear();

      await tim.client.post('/google/sync').expect(200);
      await worker.runDue();
      expect(google.calendars.size).toBe(1);
      expect(google.eventLines()).toEqual([
        '2026-10-07 Chores: 1 open to anyone',
        '2026-10-07 Deep clean',
      ]);
      expect((await connection(tim)).lastSyncStatus).toBe('OK');
      expect(await t.prisma.calendarEventLink.count()).toBe(2);
    });

    it('the daily run rolls overdue chores into the new day', async () => {
      await createChore(tim, {
        name: 'Vacuum',
        estimatedMinutes: 20,
        intervalCount: 2,
        startDate: '2026-10-07',
      });
      await connect(tim);
      expect(google.eventLines()).toEqual(['2026-10-07 Chores: 1 open to anyone']);

      // 5:30 a.m. the next day in Chicago is 10:30 UTC.
      t.clock.set('2026-10-08T10:30:00.000Z');
      expect(await worker.queueDailyRuns()).toBe(1);
      await worker.runDue();
      expect(google.eventLines()).toEqual(['2026-10-08 Chores: 1 open to anyone']);
      const [event] = [...google.onlyCalendar.events.values()];
      expect(event?.description).toContain('• Vacuum (20 min), overdue since Oct 7');
    });

    it('the daily run only reaches households where it is early morning', async () => {
      const auckland = await createHousehold(t, { timezone: 'Pacific/Auckland' });
      await connect(tim);
      await connect(auckland.admin, 'nz@gmail.example');

      // 10:30 UTC is 5:30 a.m. in Chicago and 11:30 p.m. in Auckland.
      t.clock.set('2026-10-08T10:30:00.000Z');
      expect(await worker.queueDailyRuns()).toBe(1);
      // 16:30 UTC is 5:30 a.m. the next day in Auckland.
      t.clock.set('2026-10-08T16:30:00.000Z');
      expect(await worker.queueDailyRuns()).toBe(1);
      t.clock.set('2026-10-08T19:30:00.000Z');
      expect(await worker.queueDailyRuns()).toBe(0);
    });
  });

  describe('failures', () => {
    it('never blocks a check-off', async () => {
      const chore = await createChore(tim, { startDate: '2026-10-07' });
      await connect(tim);
      google.failNext(new GoogleApiError('TRANSIENT', 'Google is down', 503), Infinity);
      const res = await tim.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
      expect(res.body.chore.state.status).toBe('UPCOMING');
    });

    it('retries after 1, 5, and 30 minutes, then reports the failure', async () => {
      await createChore(tim, { startDate: '2026-10-07' });
      await connect(tim);
      google.failNext(new GoogleApiError('TRANSIENT', 'Google is down', 503), Infinity);

      await tim.client.post('/google/sync').expect(200);
      expect(await worker.runDue()).toBe(1); // first attempt fails
      expect((await connection(tim)).lastSyncStatus).toBe('OK'); // still the last good result
      expect((await connection(tim)).syncPending).toBe(true);

      expect(await worker.runDue()).toBe(0);
      t.clock.advance(MINUTE);
      expect(await worker.runDue()).toBe(1); // retry 1
      t.clock.advance(4 * MINUTE);
      expect(await worker.runDue()).toBe(0);
      t.clock.advance(MINUTE);
      expect(await worker.runDue()).toBe(1); // retry 2
      t.clock.advance(30 * MINUTE);
      expect(await worker.runDue()).toBe(1); // retry 3

      const status = await connection(tim);
      expect(status).toMatchObject({
        lastSyncStatus: 'ERROR',
        lastSyncDetail: 'Google said: Google is down',
        syncPending: false,
      });
      t.clock.advance(120 * MINUTE);
      expect(await worker.runDue()).toBe(0);
    });

    it('recovers when a retry succeeds', async () => {
      const chore = await createChore(tim, { name: 'Vacuum', startDate: '2026-10-07' });
      await connect(tim);
      await tim.client.patch(`/chores/${chore.id}`, { name: 'Hoover' }).expect(200);
      google.failNext(new GoogleApiError('TRANSIENT', 'Rate limited', 429), 1);
      await syncAfterChange();
      expect((await connection(tim)).syncPending).toBe(true);

      t.clock.advance(MINUTE);
      await worker.runDue();
      expect((await connection(tim)).lastSyncStatus).toBe('OK');
      expect([...google.onlyCalendar.events.values()][0]?.description).toContain('Hoover');
    });

    it('stops at once when Google revokes access, and resumes after reconnecting', async () => {
      await createChore(tim, { name: 'Vacuum', startDate: '2026-10-07' });
      await connect(tim);
      // The refresh token expires, as it does after seven days in testing mode.
      google.revoked.push(`refresh-${tim.id}`);

      await tim.client.post('/google/sync').expect(200);
      expect(await worker.runDue()).toBe(1);
      expect(await connection(tim)).toMatchObject({
        connected: true,
        lastSyncStatus: 'ERROR',
        lastSyncDetail: RECONNECT_MESSAGE,
        syncPending: false,
      });
      t.clock.advance(60 * MINUTE);
      expect(await worker.runDue()).toBe(0);

      // Reconnecting issues a new token, keeps the same calendar, and clears the error.
      google.revoked = [];
      await connect(tim);
      expect(google.calendars.size).toBe(1);
      expect(await connection(tim)).toMatchObject({ lastSyncStatus: 'OK' });
      expect(await t.prisma.googleConnection.count()).toBe(1);
    });
  });

  describe('disconnecting', () => {
    it('deletes the Chores calendar, revokes access, and removes its records', async () => {
      await createChore(tim, { startDate: '2026-10-07' });
      await connect(tim);
      await tim.client.delete('/google/connection').expect(204);

      expect(google.calendars.size).toBe(0);
      expect(google.revoked).toEqual([`refresh-${tim.id}`]);
      expect(await t.prisma.googleConnection.count()).toBe(0);
      expect(await t.prisma.calendarEventLink.count()).toBe(0);
      expect(await t.prisma.calendarSyncJob.count()).toBe(0);
      expect((await connection(tim)).connected).toBe(false);
    });

    it('still disconnects when Google cannot be reached', async () => {
      await connect(tim);
      google.failNext(new GoogleApiError('TRANSIENT', 'Google is down', 503), Infinity);
      await tim.client.delete('/google/connection').expect(204);
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });

    it('a deactivated member loses their connection', async () => {
      const timberly = await home.addMember('Timberly');
      await connect(timberly, 'timberly@gmail.example');
      await tim.client.delete(`/members/${timberly.id}`).expect(204);
      expect(await t.prisma.googleConnection.count()).toBe(0);
    });
  });

  describe('housekeeping', () => {
    it('removes expired sessions, old finished jobs, and long-spent links', async () => {
      await connect(tim);
      const maintenance = t.app.get(MaintenanceService);
      const link = await tim.client
        .post(`/members/${(await home.addMember('Timberly')).id}/password-reset`)
        .expect(201);
      expect(link.body.token).toBeTruthy();

      expect(await maintenance.cleanUp()).toEqual({ sessions: 0, jobs: 0, links: 0 });

      t.clock.set('2026-12-20');
      const result = await maintenance.cleanUp();
      // Both members' sessions have expired, the first sync job is old, and the reset link is long spent.
      expect(result).toEqual({ sessions: 2, jobs: 1, links: 1 });
    });
  });
});
