import type { ISODate } from '@chores/shared';

/** The injection token for the Google client. Tests swap in a fake. */
export const GOOGLE_API = Symbol('GOOGLE_API');

/** The one scope that touches calendars, plus the two that reveal which account connected. */
export const GOOGLE_SCOPES = [
  // Lets the app create secondary calendars and manage events only on those.
  // It cannot see or change any other calendar.
  'https://www.googleapis.com/auth/calendar.app.created',
  'openid',
  'email',
] as const;

export type GoogleErrorKind =
  /** The refresh token was revoked or expired. Retrying will not help. */
  | 'AUTH'
  /** The calendar or event no longer exists. */
  | 'NOT_FOUND'
  /** Rate limit, network error, or a server error. Worth retrying later. */
  | 'TRANSIENT'
  | 'OTHER';

export class GoogleApiError extends Error {
  constructor(
    readonly kind: GoogleErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

/** An all-day event on one date. */
export interface CalendarEventInput {
  date: ISODate;
  title: string;
  description: string;
}

export interface TokenExchange {
  /** Missing when Google did not issue one, which the app treats as a failure. */
  refreshToken: string | null;
  accessToken: string;
  /** The Google account's email, from the ID token. */
  email: string | null;
}

/**
 * Everything the app asks of Google. The sync logic depends on this
 * interface, not on HTTP, so it can be tested against a fake.
 */
export interface GoogleApi {
  authUrl(params: { state: string; redirectUri: string }): string;
  exchangeCode(code: string, redirectUri: string): Promise<TokenExchange>;
  /** Trades a refresh token for a short-lived access token. */
  accessToken(refreshToken: string): Promise<string>;
  revoke(refreshToken: string): Promise<void>;
  createCalendar(accessToken: string, input: { name: string; timezone: string }): Promise<string>;
  deleteCalendar(accessToken: string, calendarId: string): Promise<void>;
  insertEvent(accessToken: string, calendarId: string, event: CalendarEventInput): Promise<string>;
  updateEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<void>;
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>;
}
