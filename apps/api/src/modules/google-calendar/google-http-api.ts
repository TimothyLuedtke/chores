import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service.js';
import { addDays } from '../../engine/index.js';
import {
  GOOGLE_SCOPES,
  GoogleApiError,
  type CalendarEventInput,
  type GoogleApi,
  type TokenExchange,
} from './google-api.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const CALENDAR_URL = 'https://www.googleapis.com/calendar/v3';
const TIMEOUT_MS = 15_000;

/** Reads the email claim from an ID token received straight from Google. */
function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email?: unknown;
    };
    return typeof claims.email === 'string' ? claims.email : null;
  } catch {
    return null;
  }
}

function eventBody(event: CalendarEventInput) {
  return {
    summary: event.title,
    description: event.description,
    // An all-day event ends on the day after it starts.
    start: { date: event.date },
    end: { date: addDays(event.date, 1) },
    // Chores do not block time or trigger Google's default reminders.
    transparency: 'transparent',
    reminders: { useDefault: false },
  };
}

/** The real Google client: OAuth and the Calendar API over HTTPS. */
@Injectable()
export class GoogleHttpApi implements GoogleApi {
  constructor(private readonly config: AppConfig) {}

  authUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
    const params = new URLSearchParams({
      client_id: this.config.googleClientId ?? '',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_SCOPES.join(' '),
      // Offline access and a forced consent screen make Google issue a refresh token.
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `${AUTH_URL}?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<TokenExchange> {
    const body = await this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });
    return {
      refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
      accessToken: String(body.access_token),
      email: emailFromIdToken(typeof body.id_token === 'string' ? body.id_token : undefined),
    };
  }

  async accessToken(refreshToken: string): Promise<string> {
    const body = await this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    return String(body.access_token);
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.send(`${REVOKE_URL}?token=${encodeURIComponent(refreshToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  }

  async createCalendar(
    accessToken: string,
    input: { name: string; timezone: string },
  ): Promise<string> {
    const body = await this.calendar(accessToken, 'POST', '/calendars', {
      summary: input.name,
      timeZone: input.timezone,
    });
    return String((body as { id: unknown }).id);
  }

  async deleteCalendar(accessToken: string, calendarId: string): Promise<void> {
    await this.calendar(accessToken, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}`);
  }

  async insertEvent(
    accessToken: string,
    calendarId: string,
    event: CalendarEventInput,
  ): Promise<string> {
    const body = await this.calendar(
      accessToken,
      'POST',
      `/calendars/${encodeURIComponent(calendarId)}/events`,
      eventBody(event),
    );
    return String((body as { id: unknown }).id);
  }

  async updateEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<void> {
    await this.calendar(
      accessToken,
      'PUT',
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      eventBody(event),
    );
  }

  async deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
    await this.calendar(
      accessToken,
      'DELETE',
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    );
  }

  // -------------------------------------------------------------------------

  private async token(fields: Record<string, string>): Promise<Record<string, unknown>> {
    const response = await this.send(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.config.googleClientId ?? '',
        client_secret: this.config.googleClientSecret ?? '',
        ...fields,
      }).toString(),
    });
    return (await response.json()) as Record<string, unknown>;
  }

  private async calendar(
    accessToken: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<unknown> {
    const response = await this.send(`${CALENDAR_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.status === 204 ? null : response.json().catch(() => null);
  }

  /** Sends a request and turns every failure into a classified `GoogleApiError`. */
  private async send(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new GoogleApiError('TRANSIENT', `Could not reach Google: ${(error as Error).message}`);
    }
    if (response.ok) return response;

    const text = await response.text().catch(() => '');
    let reason = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error?: unknown; error_description?: unknown };
      if (typeof parsed.error === 'string') {
        reason = parsed.error;
        // The refresh token was revoked, or expired while the Google project was in testing.
        if (parsed.error === 'invalid_grant') {
          throw new GoogleApiError(
            'AUTH',
            'Google no longer accepts this connection',
            response.status,
          );
        }
      } else if (parsed.error && typeof parsed.error === 'object') {
        reason = String((parsed.error as { message?: unknown }).message ?? reason);
      }
    } catch (error) {
      if (error instanceof GoogleApiError) throw error;
    }

    const { status } = response;
    if (status === 401) throw new GoogleApiError('AUTH', reason, status);
    // 410 means the event was already deleted.
    if (status === 404 || status === 410) throw new GoogleApiError('NOT_FOUND', reason, status);
    if (status === 429 || status >= 500) throw new GoogleApiError('TRANSIENT', reason, status);
    // Google reports some rate limits as 403.
    if (status === 403 && /rate ?limit|quota/i.test(reason)) {
      throw new GoogleApiError('TRANSIENT', reason, status);
    }
    throw new GoogleApiError('OTHER', reason, status);
  }
}
