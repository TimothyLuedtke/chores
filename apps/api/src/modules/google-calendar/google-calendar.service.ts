import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { GoogleConnectionDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { decrypt, encrypt, newToken } from '../../common/crypto.js';
import { conflict } from '../../common/errors.js';
import {
  GOOGLE_CONNECTION_REMOVED,
  type GoogleConnectionRemoved,
} from '../../common/events/google-events.js';
import { API_PREFIX } from '../../app.setup.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GOOGLE_API, type GoogleApi } from './google-api.js';
import { SyncQueue } from './sync-queue.service.js';

export type CallbackOutcome = 'connected' | 'denied' | 'error';

/** How long someone has to get through Google's consent screen. */
const OAUTH_STATE_LIFETIME_MS = 10 * 60 * 1000;

/** Connecting a member's Google account, and the settings for what is written to it. */
@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger('GoogleCalendar');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly queue: SyncQueue,
    @Inject(GOOGLE_API) private readonly google: GoogleApi,
  ) {}

  private get redirectUri(): string {
    return `${this.config.appUrl}/${API_PREFIX}/google/callback`;
  }

  /**
   * Starts the connection: stores a one-time `state` value on the caller's
   * session and returns Google's consent URL to send them to.
   */
  async connectUrl(auth: AuthContext): Promise<string> {
    if (!this.config.googleConfigured) {
      throw conflict('Google Calendar is not set up on this server.');
    }
    // The state value carries its own expiry, so an abandoned attempt cannot
    // be finished days later by someone who finds the address.
    const expiresAt = this.clock.now().getTime() + OAUTH_STATE_LIFETIME_MS;
    const state = `${newToken()}.${expiresAt}`;
    await this.prisma.session.update({
      where: { id: auth.sessionId },
      data: { oauthState: state },
    });
    return this.google.authUrl({ state, redirectUri: this.redirectUri });
  }

  /**
   * Google returns here. Checks `state`, trades the code for tokens, stores
   * the refresh token encrypted, and queues the first sync.
   */
  async handleCallback(
    auth: AuthContext,
    params: { code?: string; state?: string; error?: string },
  ): Promise<CallbackOutcome> {
    const session = await this.prisma.session.findUnique({ where: { id: auth.sessionId } });
    const expected = session?.oauthState;
    // The state value works once, whatever happens next.
    await this.prisma.session.update({ where: { id: auth.sessionId }, data: { oauthState: null } });

    if (!expected || !params.state || params.state !== expected) return 'error';
    const expiresAt = Number(expected.split('.')[1]);
    if (!Number.isFinite(expiresAt) || expiresAt <= this.clock.now().getTime()) return 'error';
    if (params.error) return 'denied';
    if (!params.code) return 'error';

    try {
      const tokens = await this.google.exchangeCode(params.code, this.redirectUri);
      if (!tokens.refreshToken) {
        this.logger.warn('Google returned no refresh token');
        return 'error';
      }
      const refreshTokenEnc = encrypt(
        tokens.refreshToken,
        this.config.tokenEncryptionKey,
        'google-refresh-token',
      );
      const connection = await this.prisma.googleConnection.upsert({
        where: { memberId: auth.memberId },
        create: {
          memberId: auth.memberId,
          googleEmail: tokens.email,
          refreshTokenEnc,
          createdAt: this.clock.now(),
        },
        // Reconnecting keeps the calendar and its events, and clears any error.
        update: {
          googleEmail: tokens.email,
          refreshTokenEnc,
          lastSyncStatus: null,
          lastSyncDetail: null,
        },
      });
      await this.queue.enqueue(connection.id, { full: true });
      return 'connected';
    } catch (error) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : error);
      return 'error';
    }
  }

  async getConnection(auth: AuthContext): Promise<GoogleConnectionDto> {
    const connection = await this.prisma.googleConnection.findUnique({
      where: { memberId: auth.memberId },
    });
    if (!connection) {
      return {
        available: this.config.googleConfigured,
        connected: false,
        googleEmail: null,
        summaryEnabled: true,
        eventsEnabled: true,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncDetail: null,
        syncPending: false,
      };
    }
    return {
      available: this.config.googleConfigured,
      connected: true,
      googleEmail: connection.googleEmail,
      summaryEnabled: connection.summaryEnabled,
      eventsEnabled: connection.eventsEnabled,
      lastSyncAt: connection.lastSyncAt?.toISOString() ?? null,
      lastSyncStatus: connection.lastSyncStatus,
      lastSyncDetail: connection.lastSyncDetail,
      syncPending: await this.queue.hasPending(connection.id),
    };
  }

  /** Turns the daily summary or the individual events on or off. */
  async updateConnection(
    auth: AuthContext,
    changes: { summaryEnabled?: boolean; eventsEnabled?: boolean },
  ): Promise<GoogleConnectionDto> {
    const connection = await this.requireConnection(auth);
    await this.prisma.googleConnection.update({
      where: { id: connection.id },
      data: { summaryEnabled: changes.summaryEnabled, eventsEnabled: changes.eventsEnabled },
    });
    await this.queue.enqueue(connection.id);
    return this.getConnection(auth);
  }

  async syncNow(auth: AuthContext): Promise<GoogleConnectionDto> {
    const connection = await this.requireConnection(auth);
    await this.queue.enqueue(connection.id, { full: true });
    return this.getConnection(auth);
  }

  /**
   * Disconnects: deletes the Chores calendar, revokes the app's access, and
   * removes the connection and its event links. Google failures are logged
   * and do not stop the disconnect.
   */
  async disconnect(auth: AuthContext): Promise<void> {
    const connection = await this.requireConnection(auth);
    await this.cleanUpAtGoogle(connection);
    await this.prisma.googleConnection.delete({ where: { id: connection.id } });
  }

  /** A member with a connection was removed from their household. Their row is already gone. */
  @OnEvent(GOOGLE_CONNECTION_REMOVED)
  async onConnectionRemoved(removed: GoogleConnectionRemoved): Promise<void> {
    await this.cleanUpAtGoogle(removed);
  }

  /** Deletes the Chores calendar and withdraws the app's access. Never throws. */
  private async cleanUpAtGoogle(connection: GoogleConnectionRemoved): Promise<void> {
    try {
      const refreshToken = decrypt(
        connection.refreshTokenEnc,
        this.config.tokenEncryptionKey,
        'google-refresh-token',
      );
      if (connection.calendarId) {
        const accessToken = await this.google.accessToken(refreshToken);
        await this.google.deleteCalendar(accessToken, connection.calendarId);
      }
      await this.google.revoke(refreshToken);
    } catch (error) {
      this.logger.warn(`Could not clean up in Google: ${(error as Error).message}`);
    }
  }

  private async requireConnection(auth: AuthContext) {
    const connection = await this.prisma.googleConnection.findUnique({
      where: { memberId: auth.memberId },
    });
    if (!connection) throw conflict('Google Calendar is not connected.');
    return connection;
  }
}
