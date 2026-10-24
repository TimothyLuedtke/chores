import { Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { type OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { LiveChange } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { DOMAIN_CHANGED, type DomainChange } from '../../common/events/domain-events.js';
import { AppConfig } from '../../config/app-config.service.js';
import { SESSION_ENDED, SessionService, type SessionEnded } from '../auth/session.service.js';

export const LIVE_NAMESPACE = 'live';
const SESSION_RECHECK_MS = 60_000;
const roomFor = (householdId: string) => `household:${householdId}`;

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/**
 * Tells connected clients that something changed. It never carries the data
 * itself: a client refetches through REST, so permissions and household
 * checks stay in one place.
 *
 * Each socket is authenticated by the session cookie on its handshake and
 * joins the room for its own household. Clients send nothing.
 */
@WebSocketGateway({
  namespace: LIVE_NAMESPACE,
  cors: false,
  serveClient: false,
  // WebSocket only. The older polling transport can be driven from a plain
  // script tag, which sends no Origin header to check.
  transports: ['websocket'],
})
export class LiveGateway implements OnGatewayInit {
  private readonly logger = new Logger('Live');

  @WebSocketServer()
  private readonly server!: Namespace;

  constructor(
    private readonly sessions: SessionService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  afterInit(server: Namespace): void {
    // Chores and Projects are the same app at two addresses.
    const allowedOrigins = [this.config.appUrl, this.config.projectsUrl]
      .filter((url): url is string => url !== null)
      .map((url) => new URL(url).origin);
    server.use((socket: Socket, next: (error?: Error) => void) => {
      void this.authenticate(socket, allowedOrigins).then(
        (auth) => {
          if (!auth) {
            next(new Error('NOT_SIGNED_IN'));
            return;
          }
          socket.data.auth = auth;
          void socket.join(roomFor(auth.householdId));
          next();
        },
        (error: unknown) => {
          this.logger.error(error);
          next(new Error('INTERNAL_ERROR'));
        },
      );
    });
  }

  private async authenticate(
    socket: Socket,
    allowedOrigins: string[],
  ): Promise<AuthContext | null> {
    // A browser always sends Origin on a WebSocket handshake. In production it
    // must be this app, at either of its addresses, which stops another site
    // opening a socket with the visitor's cookie.
    const origin = socket.handshake.headers.origin;
    if (this.config.isProduction && !allowedOrigins.includes(origin ?? '')) return null;
    const token = readCookie(socket.handshake.headers.cookie, this.config.sessionCookieName);
    return this.sessions.resolve(token);
  }

  /**
   * Drops sockets whose session is no longer good: it expired, or it ended
   * in a way the event below did not catch.
   */
  @Interval(SESSION_RECHECK_MS)
  async recheckSessions(): Promise<void> {
    if (!this.config.backgroundJobs) return;
    await this.dropEndedSessions();
  }

  async dropEndedSessions(): Promise<number> {
    let dropped = 0;
    for (const socket of await this.server.fetchSockets()) {
      const token = readCookie(socket.handshake.headers.cookie, this.config.sessionCookieName);
      const auth = await this.sessions.resolve(token);
      if (
        !auth ||
        auth.householdId !== (socket.data.auth as AuthContext | undefined)?.householdId
      ) {
        socket.disconnect(true);
        dropped += 1;
      }
    }
    return dropped;
  }

  /** Forwards each committed change to the household it happened in. */
  @OnEvent(DOMAIN_CHANGED)
  onDomainChanged(change: DomainChange): void {
    const payload: LiveChange = {
      entity: change.entity,
      id: change.id,
      action: change.action,
      at: this.clock.now().toISOString(),
    };
    this.server.to(roomFor(change.householdId)).emit('change', payload);
  }

  /** Drops the sockets of a session that has ended, such as on sign-out. */
  @OnEvent(SESSION_ENDED)
  async onSessionEnded(event: SessionEnded): Promise<void> {
    const sockets = await this.server.fetchSockets();
    for (const socket of sockets) {
      const auth = socket.data.auth as AuthContext | undefined;
      if (!auth) continue;
      const sessionMatch = event.sessionId !== undefined && auth.sessionId === event.sessionId;
      const userMatch =
        event.userId !== undefined &&
        auth.userId === event.userId &&
        auth.sessionId !== event.exceptSessionId;
      if (sessionMatch || userMatch) socket.disconnect(true);
    }
  }
}
