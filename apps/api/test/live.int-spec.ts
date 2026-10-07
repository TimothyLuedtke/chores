import type { AddressInfo, Server } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import type { LiveChange } from '@chores/shared';
import { SESSION_COOKIE } from '../src/modules/auth/session.service.js';
import { LiveGateway } from '../src/modules/live/live.gateway.js';
import { createTestApp, type TestApp } from './support/app.js';
import { createChore, createHousehold, type TestMember } from './support/factory.js';

describe('live updates', () => {
  let t: TestApp;
  let baseUrl: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    const address = (t.app.getHttpServer() as unknown as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetDb();
  });
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close();
  });

  /** The session cookie a member's test client carries. */
  function cookieOf(member: TestMember): string {
    return (member.client as unknown as { cookie: string }).cookie;
  }

  function open(cookie: string | null): Socket {
    const socket = io(`${baseUrl}/live`, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: cookie ? { Cookie: cookie } : {},
    });
    sockets.push(socket);
    return socket;
  }

  function connected(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', (error) => reject(error));
    });
  }

  /** Collects the changes a socket receives. */
  function collect(socket: Socket): LiveChange[] {
    const changes: LiveChange[] = [];
    socket.on('change', (change: LiveChange) => changes.push(change));
    return changes;
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

  it('refuses a socket with no session', async () => {
    await expect(connected(open(null))).rejects.toThrow('NOT_SIGNED_IN');
    await expect(connected(open(`${SESSION_COOKIE}=made-up`))).rejects.toThrow('NOT_SIGNED_IN');
  });

  it('drops a socket whose session has ended without an announcement, at the next check', async () => {
    const home = await createHousehold(t);
    const socket = open(cookieOf(home.admin));
    await connected(socket);
    const gateway = t.app.get(LiveGateway);
    expect(await gateway.dropEndedSessions()).toBe(0);
    expect(socket.connected).toBe(true);

    // The session simply stops existing, as when it expires.
    await t.prisma.session.deleteMany({ where: { userId: home.admin.userId } });
    expect(await gateway.dropEndedSessions()).toBe(1);
    await settle();
    expect(socket.connected).toBe(false);
  });

  it("tells the other person's open screen that something changed", async () => {
    const home = await createHousehold(t);
    const timberly = await home.addMember('Timberly');
    const timberlySocket = open(cookieOf(timberly));
    await connected(timberlySocket);
    const changes = collect(timberlySocket);

    const chore = await createChore(home.admin);
    await home.admin.client.post(`/chores/${chore.id}/completions`, {}).expect(201);
    await settle();

    expect(changes.map((c) => `${c.entity} ${c.action}`)).toEqual([
      'chore created',
      'completion created',
    ]);
    expect(changes[0]).toMatchObject({ id: chore.id });
    // A completion change names the chore it belongs to, which is what the client refetches.
    expect(changes[1]).toMatchObject({ id: chore.id });
    expect(typeof changes[1]?.at).toBe('string');
    // The event carries no data, only what changed.
    expect(Object.keys(changes[1] ?? {}).sort()).toEqual(['action', 'at', 'entity', 'id']);
  });

  it('sends an event for each kind of change', async () => {
    const home = await createHousehold(t);
    const socket = open(cookieOf(home.admin));
    await connected(socket);
    const changes = collect(socket);
    const tim = home.admin;

    const chore = await createChore(tim, { subtasks: [{ name: 'Step' }] });
    await tim.client.put(`/subtasks/${chore.subtasks[0].id}/tick`).expect(200);
    await tim.client.post(`/chores/${chore.id}/skip`).expect(200);
    await tim.client.put(`/chores/${chore.id}/snooze`, { until: '2026-10-20' }).expect(200);
    const away = await tim.client
      .post('/away-periods', { startsOn: '2026-11-01', endsOn: '2026-11-02' })
      .expect(201);
    await tim.client.delete(`/away-periods/${away.body.id}`).expect(204);
    await tim.client.post('/areas', { name: 'Garage' }).expect(201);
    await tim.client.post('/members', { displayName: 'Kid' }).expect(201);
    await tim.client.patch('/household', { name: 'New name' }).expect(200);
    await tim.client.delete(`/chores/${chore.id}`).expect(204);
    await settle();

    expect(changes.map((c) => `${c.entity} ${c.action}`)).toEqual([
      'chore created',
      'subtask updated',
      'chore updated',
      'chore updated',
      'away created',
      'away deleted',
      'list created',
      'member created',
      'household updated',
      'chore deleted',
    ]);
  });

  it('keeps each household to its own events', async () => {
    const home = await createHousehold(t);
    const other = await createHousehold(t);
    const homeSocket = open(cookieOf(home.admin));
    const otherSocket = open(cookieOf(other.admin));
    await Promise.all([connected(homeSocket), connected(otherSocket)]);
    const homeChanges = collect(homeSocket);
    const otherChanges = collect(otherSocket);

    await createChore(home.admin);
    await settle();

    expect(homeChanges).toHaveLength(1);
    expect(otherChanges).toHaveLength(0);
  });

  it('ignores anything a client sends', async () => {
    const home = await createHousehold(t);
    const other = await createHousehold(t);
    const socket = open(cookieOf(home.admin));
    const otherSocket = open(cookieOf(other.admin));
    await Promise.all([connected(socket), connected(otherSocket)]);
    const otherChanges = collect(otherSocket);

    socket.emit('change', { entity: 'chore', id: 'x', action: 'created' });
    socket.emit('join', `household:${other.id}`);
    await settle();
    expect(otherChanges).toHaveLength(0);
  });

  it('drops the connection when the session ends', async () => {
    const home = await createHousehold(t);
    const timberly = await home.addMember('Timberly');
    const socket = open(cookieOf(timberly));
    await connected(socket);
    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));

    await timberly.client.post('/auth/logout').expect(204);
    await expect(disconnected).resolves.toBe('io server disconnect');
  });

  it('drops the connections of a deactivated member', async () => {
    const home = await createHousehold(t);
    const timberly = await home.addMember('Timberly');
    const socket = open(cookieOf(timberly));
    await connected(socket);
    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));

    await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
    await expect(disconnected).resolves.toBe('io server disconnect');
  });
});
