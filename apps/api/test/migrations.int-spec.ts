import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * Migrations that change data, checked against data from before them. Each
 * test replays the migrations into a schema of its own, stops short of the one
 * under test, adds rows as they were, then applies it.
 */

const MIGRATIONS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../prisma/migrations',
);
const SCHEMA = 'migration_check';

function migrationNames(): string[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function sqlOf(name: string): string {
  return readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
}

describe('migrations', () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
  });
  afterAll(async () => {
    await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await client.end();
  });

  /** A schema with every migration before `name` applied. */
  async function schemaBefore(name: string): Promise<void> {
    await client.query(
      `DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}; SET search_path TO ${SCHEMA}`,
    );
    for (const earlier of migrationNames().filter((n) => n < name)) {
      await client.query(sqlOf(earlier));
    }
  }

  it('projects: the old project labels become projects, done if they were archived', async () => {
    const name = migrationNames().find((n) => n.endsWith('_projects'));
    expect(name).toBeDefined();
    await schemaBefore(name!);
    await client.query(`
      INSERT INTO "Household" ("id", "name", "timezone") VALUES ('h', 'Home', 'America/Chicago');
      INSERT INTO "Project" ("id", "householdId", "name", "archivedAt") VALUES
        ('p-open', 'h', 'Garage', NULL),
        ('p-old', 'h', 'Spring clean', '2026-05-01T00:00:00Z');`);

    await client.query(sqlOf(name!));

    const rows = await client.query(
      `SELECT "id", "status", "parentProjectId", "startedOn", "archivedAt" IS NOT NULL AS "archived"
       FROM "Project" ORDER BY "id"`,
    );
    expect(rows.rows).toEqual([
      { id: 'p-old', status: 'DONE', parentProjectId: null, startedOn: null, archived: true },
      {
        id: 'p-open',
        status: 'IN_PROGRESS',
        parentProjectId: null,
        startedOn: null,
        archived: false,
      },
    ]);

    // The database itself refuses a project inside itself, and a pair stored the wrong way round.
    await expect(
      client.query(`UPDATE "Project" SET "parentProjectId" = 'p-old' WHERE "id" = 'p-old'`),
    ).rejects.toThrow(/Project_not_own_parent/);
    await expect(
      client.query(
        `INSERT INTO "ProjectLink" ("projectAId", "projectBId") VALUES ('p-open', 'p-old')`,
      ),
    ).rejects.toThrow(/ProjectLink_ordered/);
    await client.query(
      `INSERT INTO "ProjectLink" ("projectAId", "projectBId") VALUES ('p-old', 'p-open')`,
    );
  });
});
