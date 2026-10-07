import { hashToken, newToken } from '../../src/common/crypto.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { SESSION_COOKIE } from '../../src/modules/auth/session.service.js';
import { createHouseholdWithDefaults } from '../../src/modules/households/household-defaults.js';
import { Client, type TestApp } from './app.js';

export const TEST_PASSWORD = 'correct horse battery';

// Hashing is deliberately slow, so the tests hash the shared password once.
let passwordHash: Promise<string> | null = null;
function testPasswordHash(): Promise<string> {
  passwordHash ??= hashPassword(TEST_PASSWORD);
  return passwordHash;
}

let counter = 0;
function unique(): number {
  counter += 1;
  return counter;
}

export interface TestMember {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  client: Client;
}

export interface TestHousehold {
  id: string;
  /** The admin who set the household up. */
  admin: TestMember;
  /** Adds a signed-in member. */
  addMember(displayName?: string, role?: 'ADMIN' | 'MEMBER'): Promise<TestMember>;
  /** Adds a member who does not sign in. */
  addNameOnly(displayName: string): Promise<{ id: string; displayName: string }>;
}

async function createMember(
  t: TestApp,
  householdId: string,
  displayName: string,
  role: 'ADMIN' | 'MEMBER',
  isAppOwner = false,
): Promise<TestMember> {
  const email = `${displayName.toLowerCase().replace(/[^a-z0-9]/g, '')}${unique()}@example.com`;
  const user = await t.prisma.user.create({
    data: { email, passwordHash: await testPasswordHash(), isAppOwner },
  });
  const member = await t.prisma.member.create({
    data: { householdId, userId: user.id, displayName, role },
  });
  const token = newToken();
  await t.prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(t.clock.now().getTime() + 30 * 24 * 60 * 60 * 1000),
      lastSeenAt: t.clock.now(),
    },
  });
  return {
    id: member.id,
    userId: user.id,
    email,
    displayName,
    client: new Client(t.app, `${SESSION_COOKIE}=${token}`),
  };
}

/** Creates a household directly in the database, with a signed-in admin. */
export async function createHousehold(
  t: TestApp,
  options: { name?: string; timezone?: string; adminName?: string; appOwner?: boolean } = {},
): Promise<TestHousehold> {
  const household = await createHouseholdWithDefaults(t.prisma, {
    name: options.name ?? `Household ${unique()}`,
    timezone: options.timezone ?? 'America/Chicago',
  });
  const admin = await createMember(
    t,
    household.id,
    options.adminName ?? 'Tim',
    'ADMIN',
    options.appOwner ?? false,
  );
  return {
    id: household.id,
    admin,
    addMember: (displayName = 'Timberly', role = 'MEMBER') =>
      createMember(t, household.id, displayName, role),
    addNameOnly: async (displayName) => {
      const member = await t.prisma.member.create({
        data: { householdId: household.id, displayName, role: 'MEMBER' },
      });
      return { id: member.id, displayName };
    },
  };
}

/** A client with no session. */
export function anonymous(t: TestApp): Client {
  return new Client(t.app);
}

/** A valid chore body: weekly from October 5, counted from completion, open to anyone. */
export function choreBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Vacuum living room',
    startDate: '2026-10-05',
    repeatKind: 'INTERVAL',
    intervalCount: 1,
    intervalUnit: 'WEEK',
    assignmentKind: 'ANYONE',
    ...overrides,
  };
}

/** Creates a chore through the API and returns its detail body. */
export async function createChore(
  member: TestMember,
  overrides: Record<string, unknown> = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  const res = await member.client.post('/chores', choreBody(overrides));
  if (res.status !== 201) {
    throw new Error(`Creating a chore failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}
