import { isValidTimezone } from '../common/dates.js';
import { PASSWORD_MIN_LENGTH } from '../modules/auth/dto/auth.dto.js';
import { hashPassword } from '../modules/auth/password.js';
import { createHouseholdWithDefaults } from '../modules/households/household-defaults.js';
import { readOptions, run } from './context.js';

/**
 * Creates the app owner: the first account, their household, and their admin
 * member. Everyone after that starts from a link.
 *
 *   OWNER_PASSWORD='...' node dist/cli/create-owner.js \
 *     --email you@example.com --name "Your name" \
 *     --household "Our home" --timezone America/Chicago
 *
 * The password is read from the OWNER_PASSWORD environment variable so it
 * never appears in the shell history or the process list.
 */
await run(async ({ prisma }) => {
  const options = readOptions({
    email: { type: 'string' },
    name: { type: 'string' },
    household: { type: 'string' },
    timezone: { type: 'string' },
  });
  const email = options.email?.trim().toLowerCase();
  const name = options.name?.trim();
  const householdName = options.household?.trim() || 'Home';
  const timezone = options.timezone?.trim() || 'UTC';
  const password = process.env.OWNER_PASSWORD ?? '';

  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Pass a valid --email.');
  if (!name) throw new Error('Pass your --name.');
  if (!isValidTimezone(timezone)) throw new Error(`"${timezone}" is not a time zone.`);
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(
      `Set OWNER_PASSWORD to a password of at least ${PASSWORD_MIN_LENGTH} characters.`,
    );
  }

  if (await prisma.user.findFirst({ where: { isAppOwner: true } })) {
    throw new Error('An app owner already exists.');
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    throw new Error('An account with that email already exists.');
  }

  const passwordHash = await hashPassword(password);
  const household = await prisma.$transaction(async (tx) => {
    const created = await createHouseholdWithDefaults(tx, { name: householdName, timezone });
    const user = await tx.user.create({ data: { email, passwordHash, isAppOwner: true } });
    await tx.member.create({
      data: { householdId: created.id, userId: user.id, displayName: name, role: 'ADMIN' },
    });
    return created;
  });

  console.log(
    `\nCreated ${email} as the app owner and admin of "${household.name}" (${timezone}).`,
  );
  console.log('Sign in with that email and the password you set.\n');
});
