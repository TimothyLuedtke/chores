import { createTestApp, type TestApp } from './support/app.js';
import { anonymous, createChore, createHousehold, TEST_PASSWORD } from './support/factory.js';

describe('households and members', () => {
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

  describe('household settings', () => {
    it('any member can read them, and only an admin can change them', async () => {
      const home = await createHousehold(t, { name: 'Maple Street' });
      const timberly = await home.addMember('Timberly');

      const read = await timberly.client.get('/household').expect(200);
      expect(read.body).toMatchObject({ name: 'Maple Street', timezone: 'America/Chicago' });

      await timberly.client.patch('/household', { name: 'Hers now' }).expect(403);
      const changed = await home.admin.client
        .patch('/household', { name: 'Oak Avenue', timezone: 'America/Denver' })
        .expect(200);
      expect(changed.body).toMatchObject({ name: 'Oak Avenue', timezone: 'America/Denver' });
    });

    it('rejects a time zone that does not exist', async () => {
      const home = await createHousehold(t);
      const res = await home.admin.client
        .patch('/household', { timezone: 'Not/AZone' })
        .expect(400);
      expect(res.body.details[0].field).toBe('timezone');
    });
  });

  describe('members', () => {
    it('an admin adds a name-only member, who cannot sign in', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      await timberly.client.post('/members', { displayName: 'Kid' }).expect(403);

      const res = await home.admin.client.post('/members', { displayName: ' Kid ' }).expect(201);
      expect(res.body).toMatchObject({
        displayName: 'Kid',
        role: 'MEMBER',
        hasLogin: false,
        isActive: true,
      });

      const members = await timberly.client.get('/members').expect(200);
      expect(members.body).toHaveLength(3);
    });

    it('a name-only member cannot be made an admin', async () => {
      const home = await createHousehold(t);
      const kid = await home.addNameOnly('Kid');
      await home.admin.client.patch(`/members/${kid.id}`, { role: 'ADMIN' }).expect(400);
    });

    it('an admin can rename a member and change their role', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const res = await home.admin.client
        .patch(`/members/${timberly.id}`, { displayName: 'Timber', role: 'ADMIN' })
        .expect(200);
      expect(res.body).toMatchObject({ displayName: 'Timber', role: 'ADMIN' });
      // She can now do admin things.
      await timberly.client.post('/members', { displayName: 'Kid' }).expect(201);
    });

    it("a household's only admin cannot be demoted or deactivated", async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');

      const demote = await home.admin.client
        .patch(`/members/${home.admin.id}`, { role: 'MEMBER' })
        .expect(409);
      expect(demote.body.code).toBe('CONFLICT');
      await home.admin.client.delete(`/members/${home.admin.id}`).expect(409);

      // With a second admin, both are allowed.
      await home.admin.client.patch(`/members/${timberly.id}`, { role: 'ADMIN' }).expect(200);
      await home.admin.client.patch(`/members/${home.admin.id}`, { role: 'MEMBER' }).expect(200);
    });

    it('deactivating a member ends their sessions and keeps their history', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const chore = await createChore(home.admin);
      await timberly.client.post(`/chores/${chore.id}/completions`, {}).expect(201);

      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);

      await timberly.client.get('/auth/me').expect(401);
      await anonymous(t)
        .post('/auth/login', { email: timberly.email, password: TEST_PASSWORD })
        .expect(401);

      const members = await home.admin.client.get('/members').expect(200);
      const timber = members.body.find((m: { id: string }) => m.id === timberly.id);
      expect(timber.isActive).toBe(false);
      const history = await home.admin.client.get(`/chores/${chore.id}/completions`).expect(200);
      expect(history.body.items[0].participantIds).toEqual([timberly.id]);
    });

    it('deactivating a member takes them out of rotations and frees the chores they own', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const sam = await home.addMember('Sam');

      const fixed = await createChore(home.admin, {
        name: 'Hers alone',
        assignmentKind: 'FIXED',
        ownerMemberId: timberly.id,
      });
      const three = await createChore(home.admin, {
        name: 'Three-way',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [timberly.id, home.admin.id, sam.id],
      });
      const solo = await createChore(home.admin, {
        name: 'Rotation of one',
        assignmentKind: 'ROTATING',
        rotationMemberIds: [timberly.id],
      });

      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);

      const afterFixed = (await home.admin.client.get(`/chores/${fixed.id}`).expect(200)).body;
      expect(afterFixed).toMatchObject({ assignmentKind: 'ANYONE', ownerMemberId: null });

      const afterThree = (await home.admin.client.get(`/chores/${three.id}`).expect(200)).body;
      expect(afterThree.assignmentKind).toBe('ROTATING');
      expect(afterThree.rotation).toEqual([
        { memberId: home.admin.id, position: 0 },
        { memberId: sam.id, position: 1 },
      ]);
      expect(afterThree.ownerMemberId).toBe(home.admin.id);
      expect(afterThree.state.turnMemberId).toBe(home.admin.id);

      const afterSolo = (await home.admin.client.get(`/chores/${solo.id}`).expect(200)).body;
      expect(afterSolo).toMatchObject({
        assignmentKind: 'ANYONE',
        rotation: [],
        rotationRule: null,
      });
    });

    it('a deactivated member can be reactivated', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
      const res = await home.admin.client
        .patch(`/members/${timberly.id}`, { isActive: true })
        .expect(200);
      expect(res.body.isActive).toBe(true);
      await anonymous(t)
        .post('/auth/login', { email: timberly.email, password: TEST_PASSWORD })
        .expect(200);
    });

    it('a deactivated member cannot be assigned a chore', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
      await home.admin.client
        .post('/chores', {
          name: 'Hers',
          startDate: '2026-10-05',
          repeatKind: 'AS_NEEDED',
          assignmentKind: 'FIXED',
          ownerMemberId: timberly.id,
        })
        .expect(404);
    });
  });

  describe('target split', () => {
    it('an admin sets shares that add up to 100', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');

      await timberly.client.put('/household/target-split', { shares: [] }).expect(403);

      const res = await home.admin.client
        .put('/household/target-split', {
          shares: [
            { memberId: home.admin.id, targetSharePct: 60 },
            { memberId: timberly.id, targetSharePct: 40 },
          ],
        })
        .expect(200);
      expect(res.body.map((m: { targetSharePct: number }) => m.targetSharePct)).toEqual([60, 40]);
    });

    it('rejects shares that do not add up, miss someone, or name a stranger', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const other = await createHousehold(t);

      const wrongTotal = await home.admin.client
        .put('/household/target-split', {
          shares: [
            { memberId: home.admin.id, targetSharePct: 60 },
            { memberId: timberly.id, targetSharePct: 50 },
          ],
        })
        .expect(400);
      expect(wrongTotal.body.message).toContain('110');

      await home.admin.client
        .put('/household/target-split', {
          shares: [{ memberId: home.admin.id, targetSharePct: 100 }],
        })
        .expect(400);

      await home.admin.client
        .put('/household/target-split', {
          shares: [
            { memberId: home.admin.id, targetSharePct: 50 },
            { memberId: other.admin.id, targetSharePct: 50 },
          ],
        })
        .expect(404);
    });

    it('an empty list clears the split, and deactivating a member with a share clears it too', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const shares = [
        { memberId: home.admin.id, targetSharePct: 50 },
        { memberId: timberly.id, targetSharePct: 50 },
      ];
      await home.admin.client.put('/household/target-split', { shares }).expect(200);
      const cleared = await home.admin.client
        .put('/household/target-split', { shares: [] })
        .expect(200);
      expect(cleared.body.every((m: { targetSharePct: null }) => m.targetSharePct === null)).toBe(
        true,
      );

      await home.admin.client.put('/household/target-split', { shares }).expect(200);
      await home.admin.client.delete(`/members/${timberly.id}`).expect(204);
      const members = await home.admin.client.get('/members').expect(200);
      expect(members.body.every((m: { targetSharePct: null }) => m.targetSharePct === null)).toBe(
        true,
      );
    });
  });

  describe('invite link', () => {
    it('shows the same link until it is reset, and a reset stops the old one working', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      await timberly.client.get('/household/invite').expect(403);

      const first = await home.admin.client.get('/household/invite').expect(200);
      const again = await home.admin.client.get('/household/invite').expect(200);
      expect(again.body.token).toBe(first.body.token);

      const reset = await home.admin.client.post('/household/invite/reset').expect(200);
      expect(reset.body.token).not.toBe(first.body.token);

      await anonymous(t).get(`/invites/${first.body.token}`).expect(404);
      await anonymous(t).get(`/invites/${reset.body.token}`).expect(200);
      await anonymous(t)
        .post('/auth/signup', {
          token: first.body.token,
          email: 'late@example.com',
          password: 'a long enough password',
          displayName: 'Late',
        })
        .expect(404);
    });

    it('never stores the link token in the clear', async () => {
      const home = await createHousehold(t);
      const invite = await home.admin.client.get('/household/invite').expect(200);
      const rows = await t.prisma.householdInvite.findMany({ where: { householdId: home.id } });
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(invite.body.token);
    });
  });

  describe('away periods', () => {
    it('a member sets their own away dates', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const res = await timberly.client
        .post('/away-periods', { startsOn: '2026-10-10', endsOn: '2026-10-20' })
        .expect(201);
      expect(res.body).toMatchObject({
        memberId: timberly.id,
        startsOn: '2026-10-10',
        endsOn: '2026-10-20',
      });
      const list = await home.admin.client.get('/away-periods').expect(200);
      expect(list.body).toHaveLength(1);
      await timberly.client.delete(`/away-periods/${res.body.id}`).expect(204);
      expect((await home.admin.client.get('/away-periods').expect(200)).body).toHaveLength(0);
    });

    it('rejects an end date before the start date', async () => {
      const home = await createHousehold(t);
      await home.admin.client
        .post('/away-periods', { startsOn: '2026-10-20', endsOn: '2026-10-10' })
        .expect(400);
      await home.admin.client
        .post('/away-periods', { startsOn: '2026-02-30', endsOn: '2026-03-01' })
        .expect(400);
    });

    it('only an admin sets them for another member who signs in, but anyone can for a name-only member', async () => {
      const home = await createHousehold(t);
      const timberly = await home.addMember('Timberly');
      const kid = await home.addNameOnly('Kid');
      const dates = { startsOn: '2026-10-10', endsOn: '2026-10-12' };

      await timberly.client
        .post('/away-periods', { ...dates, memberId: home.admin.id })
        .expect(403);
      await timberly.client.post('/away-periods', { ...dates, memberId: kid.id }).expect(201);
      const forTimberly = await home.admin.client
        .post('/away-periods', { ...dates, memberId: timberly.id })
        .expect(201);
      // She can remove her own, even though the admin added it.
      await timberly.client.delete(`/away-periods/${forTimberly.body.id}`).expect(204);
    });
  });
});
