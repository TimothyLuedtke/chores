import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { BASE_URL, DATABASE_URL, OWNER, PORT, PROJECTS_URL } from './env.ts';

/*
 * Starts the app for an end-to-end run: an empty database rebuilt from the
 * migration files, one app owner, and the built API serving the built web app.
 * Playwright runs this as its web server and stops it when the tests finish.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiDir = path.join(root, 'apps/api');
const webDist = path.join(root, 'apps/web/dist');

for (const [what, file] of [
  ['API', path.join(apiDir, 'dist/main.js')],
  ['web app', path.join(webDist, 'index.html')],
] as const) {
  if (!existsSync(file)) {
    console.error(`The ${what} has not been built (${file} is missing). Run "pnpm build" first.`);
    process.exit(1);
  }
}

if (!/test/i.test(new URL(DATABASE_URL).pathname)) {
  console.error(`Refusing to reset "${DATABASE_URL}": the test database name must contain "test".`);
  process.exit(1);
}

const migrationsDir = path.join(apiDir, 'prisma/migrations');
const migrations = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  for (const name of migrations) {
    await client.query(readFileSync(path.join(migrationsDir, name, 'migration.sql'), 'utf8'));
  }
} finally {
  await client.end();
}

const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: String(PORT),
  DATABASE_URL,
  APP_URL: BASE_URL,
  PROJECTS_URL,
  WEB_DIST_PATH: webDist,
  // The tests sign in far more often than a person would.
  AUTH_RATE_LIMIT: '100000',
  BACKGROUND_JOBS: 'false',
  LOG_LEVEL: 'warn',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
};

const owner = spawnSync(
  process.execPath,
  [
    'dist/cli/create-owner.js',
    '--email',
    OWNER.email,
    '--name',
    OWNER.name,
    '--household',
    OWNER.household,
    '--timezone',
    'UTC',
  ],
  { cwd: apiDir, env: { ...env, OWNER_PASSWORD: OWNER.password }, stdio: 'inherit' },
);
if (owner.status !== 0) process.exit(owner.status ?? 1);

const server = spawn(process.execPath, ['dist/main.js'], { cwd: apiDir, env, stdio: 'inherit' });
const stop = () => server.kill('SIGTERM');
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.on('exit', (code) => process.exit(code ?? 0));
