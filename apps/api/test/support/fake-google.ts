import {
  GoogleApiError,
  type CalendarEventInput,
  type GoogleApi,
  type TokenExchange,
} from '../../src/modules/google-calendar/google-api.js';

interface FakeCalendar {
  name: string;
  timezone: string;
  events: Map<string, CalendarEventInput>;
}

/**
 * An in-memory Google. It keeps calendars and events, records every call, and
 * can be told to fail, so the sync is tested without the network.
 */
export class FakeGoogle implements GoogleApi {
  readonly calendars = new Map<string, FakeCalendar>();
  /** Every Calendar API call, such as `insertEvent` or `updateEvent`. */
  calls: string[] = [];
  revoked: string[] = [];
  /** When set, the next calls throw this error. */
  failWith: GoogleApiError | null = null;
  /** How many more calls should fail. Infinity keeps failing. */
  failCount = 0;
  /** What the code exchange hands back. */
  exchange: TokenExchange = {
    refreshToken: 'refresh-token-1',
    accessToken: 'access-token',
    email: 'tim@gmail.example',
  };
  private nextId = 1;

  reset(): void {
    this.calendars.clear();
    this.calls = [];
    this.revoked = [];
    this.failWith = null;
    this.failCount = 0;
    this.exchange = {
      refreshToken: 'refresh-token-1',
      accessToken: 'access-token',
      email: 'tim@gmail.example',
    };
  }

  /** Makes the next `count` calls fail. */
  failNext(error: GoogleApiError, count = 1): void {
    this.failWith = error;
    this.failCount = count;
  }

  /** The one calendar a test usually has. */
  get onlyCalendar(): FakeCalendar {
    const [calendar] = this.calendars.values();
    if (!calendar) throw new Error('No calendar exists');
    return calendar;
  }

  /** Events as `date title` lines, sorted, for easy comparison. */
  eventLines(calendarId?: string): string[] {
    const calendar = calendarId ? this.calendars.get(calendarId) : this.onlyCalendar;
    return [...(calendar?.events.values() ?? [])].map((e) => `${e.date} ${e.title}`).sort();
  }

  private step(name: string): void {
    this.calls.push(name);
    if (this.failWith && this.failCount > 0) {
      this.failCount -= 1;
      throw this.failWith;
    }
  }

  private calendar(calendarId: string): FakeCalendar {
    const calendar = this.calendars.get(calendarId);
    if (!calendar) throw new GoogleApiError('NOT_FOUND', 'Calendar not found', 404);
    return calendar;
  }

  authUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
    return `https://accounts.google.test/auth?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`;
  }

  async exchangeCode(code: string): Promise<TokenExchange> {
    this.step('exchangeCode');
    if (code === 'bad-code') throw new GoogleApiError('OTHER', 'invalid_grant', 400);
    return this.exchange;
  }

  async accessToken(refreshToken: string): Promise<string> {
    this.step('accessToken');
    if (this.revoked.includes(refreshToken)) {
      throw new GoogleApiError('AUTH', 'Google no longer accepts this connection', 400);
    }
    return 'access-token';
  }

  async revoke(refreshToken: string): Promise<void> {
    this.step('revoke');
    this.revoked.push(refreshToken);
  }

  async createCalendar(_token: string, input: { name: string; timezone: string }): Promise<string> {
    this.step('createCalendar');
    const id = `cal-${this.nextId++}`;
    this.calendars.set(id, { ...input, events: new Map() });
    return id;
  }

  async deleteCalendar(_token: string, calendarId: string): Promise<void> {
    this.step('deleteCalendar');
    this.calendar(calendarId);
    this.calendars.delete(calendarId);
  }

  async insertEvent(
    _token: string,
    calendarId: string,
    event: CalendarEventInput,
  ): Promise<string> {
    this.step('insertEvent');
    const id = `evt-${this.nextId++}`;
    this.calendar(calendarId).events.set(id, { ...event });
    return id;
  }

  async updateEvent(
    _token: string,
    calendarId: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<void> {
    this.step('updateEvent');
    const calendar = this.calendar(calendarId);
    if (!calendar.events.has(eventId))
      throw new GoogleApiError('NOT_FOUND', 'Event not found', 404);
    calendar.events.set(eventId, { ...event });
  }

  async deleteEvent(_token: string, calendarId: string, eventId: string): Promise<void> {
    this.step('deleteEvent');
    const calendar = this.calendar(calendarId);
    if (!calendar.events.delete(eventId)) throw new GoogleApiError('NOT_FOUND', 'Event gone', 410);
  }
}
