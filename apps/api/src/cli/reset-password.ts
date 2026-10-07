import { hashToken, newToken } from '../common/crypto.js';
import { readOptions, run } from './context.js';

const LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * Issues a one-time password reset link from the server, for someone who is
 * locked out and has no admin to ask: a household's only admin, for example.
 *
 *   node dist/cli/reset-password.js --email you@example.com
 */
await run(async ({ prisma, env }) => {
  const options = readOptions({ email: { type: 'string' } });
  const email = options.email?.trim().toLowerCase();
  if (!email) throw new Error('Pass the account --email.');

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error('No account has that email.');

  const token = newToken();
  const expiresAt = new Date(Date.now() + LIFETIME_MS);
  await prisma.passwordReset.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt },
  });

  console.log(`\nReset link for ${email}, valid for 24 hours and for one use:\n`);
  console.log(`  ${env.appUrl}/reset/${token}\n`);
});
