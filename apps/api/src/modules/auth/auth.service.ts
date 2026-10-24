import { Injectable } from '@nestjs/common';
import type { InviteInfoDto, MeDto, MemberDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { hashToken } from '../../common/crypto.js';
import { isValidTimezone } from '../../common/dates.js';
import { conflict, notFound, notSignedIn, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { createHouseholdWithDefaults } from '../households/household-defaults.js';
import { assertRoomForMember, lockHousehold } from '../households/household-rules.js';
import { toHouseholdDto, toMemberDto } from '../households/mappers.js';
import type { ChangePasswordDto, LoginDto, SignupDto } from './dto/auth.dto.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import { SessionService } from './session.service.js';

const SIGN_IN_FAILED = 'That email and password do not match.';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
    private readonly config: AppConfig,
  ) {}

  /** What an invite or reset link is for, shown before the form. */
  async inviteInfo(token: string): Promise<InviteInfoDto> {
    const tokenHash = hashToken(token);
    const now = this.clock.now();

    const householdInvite = await this.prisma.householdInvite.findUnique({
      where: { tokenHash },
      include: { household: true },
    });
    if (householdInvite && !householdInvite.revokedAt) {
      return { kind: 'HOUSEHOLD', householdName: householdInvite.household.name };
    }

    const signupInvite = await this.prisma.signupInvite.findUnique({ where: { tokenHash } });
    if (signupInvite && !signupInvite.usedAt && signupInvite.expiresAt > now) {
      return { kind: 'SIGNUP', householdName: null };
    }

    const reset = await this.prisma.passwordReset.findUnique({ where: { tokenHash } });
    if (reset && !reset.usedAt && reset.expiresAt > now) {
      return { kind: 'PASSWORD_RESET', householdName: null };
    }

    throw notFound('Link');
  }

  /**
   * Creates an account from an invite. A household invite joins that
   * household. A signup invite creates a new household with the new user as
   * its admin. Returns the session token.
   */
  async signup(dto: SignupDto): Promise<string> {
    const tokenHash = hashToken(dto.token);
    const now = this.clock.now();
    const passwordHash = await hashPassword(dto.password);

    const result = await this.prisma.$transaction(async (tx) => {
      const householdInvite = await tx.householdInvite.findUnique({ where: { tokenHash } });
      const signupInvite = householdInvite
        ? null
        : await tx.signupInvite.findUnique({ where: { tokenHash } });

      const joining = householdInvite && !householdInvite.revokedAt ? householdInvite : null;
      const creating =
        signupInvite && !signupInvite.usedAt && signupInvite.expiresAt > now ? signupInvite : null;
      if (!joining && !creating) throw notFound('Invite');

      const existing = await tx.user.findUnique({ where: { email: dto.email } });
      if (existing) throw conflict('That email cannot be used. Try signing in instead.');

      const user = await tx.user.create({ data: { email: dto.email, passwordHash } });

      let householdId: string;
      let memberId: string;
      if (joining) {
        householdId = joining.householdId;
        // Joins wait for each other, so the household cannot overfill.
        await lockHousehold(tx, householdId);
        await assertRoomForMember(tx, householdId);
        const member = await tx.member.create({
          data: { householdId, userId: user.id, displayName: dto.displayName, role: 'MEMBER' },
        });
        memberId = member.id;
      } else {
        if (!dto.householdName) {
          throw validationFailed('Enter a name for your household', 'householdName');
        }
        // Claim the invite before anything else. If two people use the link at
        // the same moment, only one of these updates finds it unused.
        const claimed = await tx.signupInvite.updateMany({
          where: { id: (creating as { id: string }).id, usedAt: null },
          data: { usedAt: now, usedByUserId: user.id },
        });
        if (claimed.count !== 1) throw notFound('Invite');
        const timezone = dto.timezone ?? 'UTC';
        if (!isValidTimezone(timezone)) {
          throw validationFailed('That time zone is not recognised', 'timezone');
        }
        const household = await createHouseholdWithDefaults(tx, {
          name: dto.householdName,
          timezone,
        });
        householdId = household.id;
        const member = await tx.member.create({
          data: { householdId, userId: user.id, displayName: dto.displayName, role: 'ADMIN' },
        });
        memberId = member.id;
      }

      const sessionToken = await this.sessions.create(user.id, tx);
      return { sessionToken, householdId, memberId, joined: Boolean(joining) };
    });

    if (result.joined) this.events.emit(result.householdId, 'member', result.memberId, 'created');
    return result.sessionToken;
  }

  /** Checks an email and password. Returns the session token. */
  async login(dto: LoginDto): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { member: true },
    });
    if (!user) {
      await burnPasswordCheck(dto.password);
      throw notSignedIn(SIGN_IN_FAILED);
    }
    const passwordOk = await verifyPassword(user.passwordHash, dto.password);
    // The same answer for an unknown email, a wrong password, and a
    // deactivated member, so nothing reveals whether an email has an account.
    if (!passwordOk || !user.member || !user.member.isActive) {
      throw notSignedIn(SIGN_IN_FAILED);
    }
    return this.sessions.create(user.id);
  }

  async me(auth: AuthContext): Promise<MeDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      include: { member: { include: { household: true } } },
    });
    if (!user?.member) throw notSignedIn();
    return {
      user: { id: user.id, email: user.email, isAppOwner: user.isAppOwner },
      member: toMemberDto(user.member),
      household: toHouseholdDto(user.member.household),
      today: this.clock.today(user.member.household.timezone),
      apps: { chores: this.config.appUrl, projects: this.config.projectsUrl },
    };
  }

  async updateProfile(auth: AuthContext, displayName: string): Promise<MemberDto> {
    const member = await this.prisma.member.update({
      where: { id: auth.memberId },
      data: { displayName },
    });
    this.events.emit(auth.householdId, 'member', member.id, 'updated');
    return toMemberDto(member);
  }

  /** Changes the caller's password and ends their other sessions. */
  async changePassword(auth: AuthContext, dto: ChangePasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw notSignedIn();
    if (!(await verifyPassword(user.passwordHash, dto.currentPassword))) {
      throw validationFailed('Your current password is not right', 'currentPassword');
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await this.sessions.endAllForUser(user.id, auth.sessionId, tx);
      // A reset link made before this change must not undo it.
      await tx.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } });
    });
  }

  /** Sets a new password from a one-time reset link and ends every session. */
  async resetPassword(token: string, password: string): Promise<void> {
    const tokenHash = hashToken(token);
    const now = this.clock.now();
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const reset = await tx.passwordReset.findUnique({ where: { tokenHash } });
      if (!reset || reset.usedAt || reset.expiresAt <= now) throw notFound('Link');
      // Claim the link first, so it cannot be used twice at the same moment.
      const claimed = await tx.passwordReset.updateMany({
        where: { id: reset.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) throw notFound('Link');
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
      await this.sessions.endAllForUser(reset.userId, undefined, tx);
      // Any other link issued for this person stops working too.
      await tx.passwordReset.deleteMany({ where: { userId: reset.userId, usedAt: null } });
    });
  }
}
