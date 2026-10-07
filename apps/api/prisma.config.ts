import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Prisma no longer reads .env files by itself, so read the same ones the app
// does: one beside this file, or one at the root of the repository. Values
// already in the environment win, as they do for the app.
for (const file of ['.env', '../../.env']) {
  const full = path.resolve(import.meta.dirname, file);
  if (existsSync(full)) process.loadEnvFile(full);
}

// Prisma uses this connection for migrations. The running app passes its own
// connection through the pg driver adapter (see PrismaService).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/chores',
  },
});
