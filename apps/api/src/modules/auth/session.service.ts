import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { hashToken, newToken } from '../../common/crypto.js';
import { PrismaService, type Db } from '../../prisma/prisma.service.js';

/** The cookie's name over plain HTTP. See `AppConfig.sessionCookieName` for HTTPS. */
export const SESSION_COOKIE = 'sid';
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const EXTEND_AFTER_MS = 24 * 60 * 60 * 1000;

export const SESSION_ENDED = 'session.ended';

/** Announces that sessions ended, so their live connections can be dropped. */
export interface SessionEnded {
  /** One session that ended. */
  sessionId?: string;
  /** Every session of this user ended... */
  userId?: string;
  /** ...except this one. */
  exceptSessionId?: string;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly emitter: EventEmitter2,
  ) {}

  /** Starts a session and returns the token to place in the cookie. */
  async create(userId: string, db: Db = this.prisma): Promise<string> {
    const token = newToken();
    const now = this.clock.now();
    await db.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
        lastSeenAt: now,
      },
    });
    return token;
  }

  /**
   * Looks up the session behind a cookie token. Returns null when there is no
   * live session, the user has no household, or the member is deactivated.
   */
  async resolve(token: unknown): Promise<AuthContext | null> {
    // A cookie can be made to parse as an object. Only a plain string is a token.
    if (typeof token !== 'string' || token === '' || token.length > 200) return null;
    const now = this.clock.now();
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { member: { include: { household: true } } } } },
    });
    if (!session || session.expiresAt <= now) return null;
    const member = session.user.member;
    if (!member || !member.isActive) return null;

    // Sliding expiry, written at most once a day.
    if (now.getTime() - session.lastSeenAt.getTime() > EXTEND_AFTER_MS) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS) },
      });
    }

    return {
      sessionId: session.id,
      userId: session.userId,
      isAppOwner: session.user.isAppOwner,
      memberId: member.id,
      householdId: member.householdId,
      role: member.role,
      timezone: member.household.timezone,
    };
  }

  async end(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
    this.emitter.emit(SESSION_ENDED, { sessionId } satisfies SessionEnded);
  }

  /** Ends every session for a user, optionally keeping one. */
  async endAllForUser(
    userId: string,
    exceptSessionId?: string,
    db: Db = this.prisma,
  ): Promise<void> {
    await db.session.deleteMany({
      where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    });
    this.emitter.emit(SESSION_ENDED, { userId, exceptSessionId } satisfies SessionEnded);
  }

  async deleteExpired(): Promise<number> {
    const result = await this.prisma.session.deleteMany({
      where: { expiresAt: { lte: this.clock.now() } },
    });
    return result.count;
  }
}
