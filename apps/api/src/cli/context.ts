import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { validateEnv, type Env } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * What a command-line script needs: the validated environment and a database
 * client. The scripts are compiled with the app, so they run in the
 * production image with `node dist/cli/<name>.js`.
 */
export interface CliContext {
  env: Env;
  prisma: PrismaClient;
}

export function openContext(): CliContext {
  // Read a local .env file when there is one, as the app itself does.
  for (const file of ['.env', '../../.env']) {
    const full = path.resolve(process.cwd(), file);
    if (existsSync(full)) process.loadEnvFile(full);
  }
  const env = validateEnv(process.env);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.databaseUrl }) });
  return { env, prisma };
}

export function readOptions<T extends Record<string, { type: 'string' | 'boolean' }>>(options: T) {
  return parseArgs({ options, allowPositionals: false, strict: true }).values;
}

/** Runs a script, prints a clean error, and always closes the database. */
export async function run(main: (context: CliContext) => Promise<void>): Promise<void> {
  let context: CliContext | null = null;
  try {
    context = openContext();
    await main(context);
  } catch (error) {
    console.error(`\nError: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  } finally {
    await context?.prisma.$disconnect();
  }
}
