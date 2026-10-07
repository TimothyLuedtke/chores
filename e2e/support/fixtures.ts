import { randomUUID } from 'node:crypto';
import {
  test as base,
  expect,
  request,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { BASE_URL, OWNER, PASSWORD } from './env.ts';

/** A thin client for setting a scene through the API, so each test spends its time on what it is about. */
export class Api {
  constructor(readonly context: APIRequestContext) {}

  private async send<T>(method: string, path: string, data?: unknown): Promise<T> {
    const response = await this.context.fetch(`/api/v1${path}`, {
      method,
      headers: { 'X-Requested-With': 'e2e' },
      data,
    });
    if (!response.ok()) {
      throw new Error(
        `${method} ${path} failed with ${response.status()}: ${await response.text()}`,
      );
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get<T = any>(path: string) {
    return this.send<T>('GET', path);
  }
  post<T = any>(path: string, data: unknown = {}) {
    return this.send<T>('POST', path, data);
  }
  put<T = any>(path: string, data: unknown = {}) {
    return this.send<T>('PUT', path, data);
  }
  patch<T = any>(path: string, data: unknown = {}) {
    return this.send<T>('PATCH', path, data);
  }
  delete<T = any>(path: string) {
    return this.send<T>('DELETE', path);
  }
}

export interface Person {
  name: string;
  email: string;
  password: string;
  /** Their member ID in the household. */
  id: string;
  api: Api;
}

export interface Household {
  name: string;
  /** Today's date in the household's time zone, `YYYY-MM-DD`. */
  today: string;
  admin: Person;
  /** Adds a member who signs in, by way of the household's invite link. */
  addMember(name: string): Promise<Person>;
  /** A date some days from today. */
  day(offset: number): string;
  /** Creates a chore through the API. Weekly, for anyone, starting today, unless told otherwise. */
  addChore(body: Record<string, unknown>): Promise<{ id: string; name: string }>;
}

const uniqueEmail = (name: string) =>
  `${name.toLowerCase().replace(/\W+/g, '')}-${randomUUID().slice(0, 8)}@example.com`;

async function newApi(): Promise<Api> {
  return new Api(await request.newContext({ baseURL: BASE_URL }));
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

interface Fixtures {
  /** A fresh household with one admin, Tim. */
  household: Household;
  /** Opens the app in the test's page, signed in as someone. */
  signIn: (person: Person, page?: Page) => Promise<void>;
  /** A second browser window with its own session, for a second person. */
  secondPage: (person: Person) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  household: async ({}, use) => {
    const opened: Api[] = [];
    const owner = await newApi();
    opened.push(owner);
    await owner.post('/auth/login', { email: OWNER.email, password: OWNER.password });
    const { token } = await owner.post<{ token: string }>('/admin/signup-invites');

    const name = `Maple ${randomUUID().slice(0, 6)}`;
    const adminApi = await newApi();
    opened.push(adminApi);
    const email = uniqueEmail('Tim');
    const me = await adminApi.post('/auth/signup', {
      token,
      email,
      password: PASSWORD,
      displayName: 'Tim',
      householdName: name,
      timezone: 'UTC',
    });
    const admin: Person = {
      name: 'Tim',
      email,
      password: PASSWORD,
      id: me.member.id,
      api: adminApi,
    };

    const household: Household = {
      name,
      today: me.today,
      admin,
      day: (offset) => addDays(me.today, offset),
      async addMember(memberName) {
        const invite = await adminApi.get<{ token: string }>('/household/invite');
        const api = await newApi();
        opened.push(api);
        const memberEmail = uniqueEmail(memberName);
        const joined = await api.post('/auth/signup', {
          token: invite.token,
          email: memberEmail,
          password: PASSWORD,
          displayName: memberName,
        });
        return {
          name: memberName,
          email: memberEmail,
          password: PASSWORD,
          id: joined.member.id,
          api,
        };
      },
      addChore: (body) =>
        adminApi.post('/chores', {
          repeatKind: 'INTERVAL',
          intervalCount: 1,
          intervalUnit: 'WEEK',
          recurrenceBasis: 'COMPLETION_DATE',
          assignmentKind: 'ANYONE',
          startDate: me.today,
          ...body,
        }),
    };

    await use(household);
    await Promise.all(opened.map((api) => api.context.dispose()));
  },

  signIn: async ({ page }, use) => {
    await use(async (person, target = page) => {
      await shareSession(person, target.context());
      await target.goto('/');
      await expect(target.getByRole('navigation', { name: 'Main' }).first()).toBeVisible();
    });
  },

  secondPage: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (person) => {
      const context = await browser.newContext();
      contexts.push(context);
      await shareSession(person, context);
      const page = await context.newPage();
      await page.goto('/');
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

/** Gives a browser the session a person already has through the API, skipping the sign-in form. */
async function shareSession(person: Person, context: BrowserContext): Promise<void> {
  const { cookies } = await person.api.context.storageState();
  await context.addCookies(cookies);
}

/** Waits until the app shows the signed-in frame for this person. Works whatever the household holds. */
export async function expectSignedInAs(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('complementary').getByText(name, { exact: true })).toBeVisible();
}

export { expect };
