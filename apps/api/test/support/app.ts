import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { API_PREFIX, setupApp } from '../../src/app.setup.js';
import { Clock } from '../../src/common/clock.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { FakeClock } from './fake-clock.js';

export interface TestApp {
  app: INestApplication<App>;
  prisma: PrismaService;
  clock: FakeClock;
  /** Removes every row, leaving the schema in place. */
  resetDb(): Promise<void>;
  close(): Promise<void>;
}

export interface TestAppOptions {
  /** Replace providers, for example to swap the Google client for a fake. */
  overrides?: { provide: unknown; useValue: unknown }[];
}

export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useClass(FakeClock);
  for (const override of options.overrides ?? []) {
    builder = builder.overrideProvider(override.provide).useValue(override.useValue);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  setupApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const clock = app.get(Clock) as FakeClock;

  const resetDb = async () => {
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    const names = tables.map((t) => `"${t.tablename}"`).join(', ');
    if (names) await prisma.$executeRawUnsafe(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
    clock.reset();
  };

  return { app, prisma, clock, resetDb, close: () => app.close() };
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * A small HTTP client for tests. It adds the API prefix, the session cookie,
 * and the header every write must carry.
 */
export class Client {
  constructor(
    private readonly app: INestApplication<App>,
    private readonly cookie: string | null = null,
  ) {}

  withCookie(cookie: string | null): Client {
    return new Client(this.app, cookie);
  }

  send(method: Method, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    let req = request(this.app.getHttpServer())[method](`/${API_PREFIX}${path}`);
    if (this.cookie) req = req.set('Cookie', this.cookie);
    if (opts.csrf !== false) req = req.set('X-Requested-With', 'fetch');
    if (body !== undefined) req = req.send(body as object);
    return req;
  }

  get(path: string) {
    return this.send('get', path);
  }
  post(path: string, body?: unknown) {
    return this.send('post', path, body);
  }
  put(path: string, body?: unknown) {
    return this.send('put', path, body);
  }
  patch(path: string, body?: unknown) {
    return this.send('patch', path, body);
  }
  delete(path: string) {
    return this.send('delete', path);
  }
}
