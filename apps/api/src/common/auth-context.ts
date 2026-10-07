import type { MemberRole } from '@chores/shared';

/** Who is making the request. Attached by the session guard. */
export interface AuthContext {
  sessionId: string;
  userId: string;
  isAppOwner: boolean;
  memberId: string;
  householdId: string;
  role: MemberRole;
  /** The household's IANA time zone. */
  timezone: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
