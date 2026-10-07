import { defineConfig } from 'prisma/config';

// Prisma reads the connection string here for migrations. The running app
// passes its own connection through the pg driver adapter (see PrismaService).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node --experimental-strip-types prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/chores',
  },
});
