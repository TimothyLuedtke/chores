import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  LIMITS,
  type AwayPeriodDto,
  type HouseholdDto,
  type HouseholdInviteDto,
  type IssuedLinkDto,
  type MemberDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { decrypt, encrypt, hashToken, newToken } from '../../common/crypto.js';
import { isValidTimezone, isoToDate } from '../../common/dates.js';
import { conflict, forbidden, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import {
  GOOGLE_CONNECTION_REMOVED,
  type GoogleConnectionRemoved,
} from '../../common/events/google-events.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import { SessionService } from '../auth/session.service.js';
import { TimeService } from '../time/time.service.js';
import type {
  CreateAwayPeriodDto,
  TargetSplitDto,
  UpdateHouseholdDto,
  UpdateMemberDto,
} from './dto/households.dto.js';
import { assertRoomForMember, lockHousehold } from './household-rules.js';
import { toAwayPeriodDto, toHouseholdDto, toMemberDto } from './mappers.js';

const SIGNUP_INVITE_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
const PASSWORD_RESET_LIFETIME_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly config: AppConfig,
    private readonly sessions: SessionService,
    private readonly events: DomainEvents,
    private readonly emitter: EventEmitter2,
    private readonly time: TimeService,
  ) {}

  // -------------------------------------------------------------------------
  // Household
  // -------------------------------------------------------------------------

  async getHousehold(householdId: string): Promise<HouseholdDto> {
    const household = await this.prisma.household.findUnique({ where: { id: householdId } });
    if (!household) throw notFound('Household');
    return toHouseholdDto(household);
  }

  async updateHousehold(householdId: string, dto: UpdateHouseholdDto): Promise<HouseholdDto> {
    if (dto.timezone !== undefined && !isValidTimezone(dto.timezone)) {
      throw validationFailed('That time zone is not recognised', 'timezone');
    }
    const household = await this.prisma.household.update({
      where: { id: householdId },
      data: { name: dto.name, timezone: dto.timezone },
    });
    this.events.emit(householdId, 'household', householdId, 'updated');
    return toHouseholdDto(household);
  }

  // -------------------------------------------------------------------------
  // Members
  // -------------------------------------------------------------------------

  async listMembers(householdId: string): Promise<MemberDto[]> {
    const members = await this.prisma.member.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return members.map(toMemberDto);
  }

  /** Adds a name-only member: someone who is assigned chores but does not sign in. */
  async createNameOnlyMember(householdId: string, displayName: string): Promise<MemberDto> {
    const member = await this.prisma.$transaction(async (tx) => {
      await lockHousehold(tx, householdId);
      await assertRoomForMember(tx, householdId);
      return tx.member.create({ data: { householdId, displayName, role: 'MEMBER' } });
    });
    this.events.emit(householdId, 'member', member.id, 'created');
    return toMemberDto(member);
  }

  async updateMember(
    auth: AuthContext,
    memberId: string,
    dto: UpdateMemberDto,
  ): Promise<MemberDto> {
    const householdId = auth.householdId;
    if (dto.isActive === false) {
      throw validationFailed('Use DELETE to deactivate a member', 'isActive');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockHousehold(tx, householdId);
      const member = await tx.member.findFirst({
        where: { id: memberId, householdId },
        include: { user: { select: { isAppOwner: true } } },
      });
      if (!member) throw notFound('Member');

      if (dto.role !== undefined && dto.role !== member.role) {
        if (member.userId === null && dto.role === 'ADMIN') {
          throw validationFailed('A member who does not sign in cannot be an admin', 'role');
        }
        if (member.role === 'ADMIN' && dto.role === 'MEMBER') {
          // The app owner runs this copy of the app. Only they can step down.
          if (member.user?.isAppOwner && member.id !== auth.memberId) {
            throw forbidden('Only the app owner can give up their own admin role.');
          }
          await this.assertNotLastAdmin(tx, householdId, member.id);
        }
      }
      if (dto.isActive === true && !member.isActive) await assertRoomForMember(tx, householdId);

      return tx.member.update({
        where: { id: member.id },
        data: {
          displayName: dto.displayName,
          role: dto.role,
          ...(dto.isActive === true ? { isActive: true } : {}),
        },
      });
    });
    this.events.emit(householdId, 'member', updated.id, 'updated');
    return toMemberDto(updated);
  }

  /**
   * Deactivates a member. Their history stays in reports. Their sessions end,
   * they leave every rotation, and chores they own become "anyone" chores
   * until reassigned. The household's join link is replaced, so the person
   * removed cannot use the old one to come back.
   */
  async deactivateMember(auth: AuthContext, memberId: string): Promise<void> {
    const householdId = auth.householdId;
    if (memberId === auth.memberId) {
      throw conflict('You cannot remove yourself. Ask another admin to do it.');
    }
    let removedConnection: GoogleConnectionRemoved | null = null;
    // Set inside the transaction, which TypeScript cannot follow.
    let stoppedTimer = null as { id: string; projectId: string } | null;
    const affectedChoreIds = await this.prisma.$transaction(
      async (tx) => {
        await lockHousehold(tx, householdId);
        const member = await tx.member.findFirst({
          where: { id: memberId, householdId },
          include: { user: { select: { isAppOwner: true } }, googleConnection: true },
        });
        if (!member) throw notFound('Member');
        if (!member.isActive) return [];
        if (member.user?.isAppOwner) {
          throw forbidden('The app owner cannot be removed from their household.');
        }
        if (member.role === 'ADMIN') await this.assertNotLastAdmin(tx, householdId, member.id);
        if (member.googleConnection) {
          removedConnection = {
            refreshTokenEnc: member.googleConnection.refreshTokenEnc,
            calendarId: member.googleConnection.calendarId,
          };
        }

        const hadTarget = member.targetSharePct !== null;
        await tx.member.update({
          where: { id: member.id },
          data: { isActive: false, targetSharePct: null },
        });
        // A target split has to add up across active members, so it is cleared
        // for the household to set again.
        if (hadTarget) {
          await tx.member.updateMany({ where: { householdId }, data: { targetSharePct: null } });
        }
        if (member.userId) {
          await this.sessions.endAllForUser(member.userId, undefined, tx);
          await tx.passwordReset.deleteMany({ where: { userId: member.userId, usedAt: null } });
        }
        // Their timer stops: nobody else can stop it for them.
        stoppedTimer = await this.time.stopRunning(tx, member.id, this.clock.now());
        await tx.googleConnection.deleteMany({ where: { memberId: member.id } });
        await tx.calendarFilter.deleteMany({ where: { memberId: member.id } });
        await this.replaceInvite(tx, auth);

        return this.removeFromChores(tx, householdId, member.id);
      },
      // A member in many rotations takes many small updates to remove.
      { timeout: 30_000 },
    );

    this.events.emit(householdId, 'member', memberId, 'updated');
    if (stoppedTimer) {
      this.events.emit(householdId, 'timer', stoppedTimer.id, 'updated');
      this.events.emit(householdId, 'project', stoppedTimer.projectId, 'updated');
    }
    for (const choreId of affectedChoreIds) {
      this.events.emit(householdId, 'chore', choreId, 'updated');
    }
    // Withdraw the app's access at Google too. Best effort, after the change is saved.
    if (removedConnection) this.emitter.emit(GOOGLE_CONNECTION_REMOVED, removedConnection);
  }

  /** Removes a member from every rotation and from chores they own. */
  private async removeFromChores(tx: Tx, householdId: string, memberId: string): Promise<string[]> {
    const affected = new Set<string>();

    const rotations = await tx.choreRotationMember.findMany({
      where: { memberId, chore: { householdId } },
      select: { choreId: true },
    });
    for (const { choreId } of rotations) {
      affected.add(choreId);
      await tx.choreRotationMember.delete({ where: { choreId_memberId: { choreId, memberId } } });
      const remaining = await tx.choreRotationMember.findMany({
        where: { choreId },
        orderBy: { position: 'asc' },
      });
      if (remaining.length === 0) {
        await tx.chore.update({
          where: { id: choreId },
          data: { assignmentKind: 'ANYONE', ownerMemberId: null, rotationRule: null },
        });
        continue;
      }
      // Close the gap in the order. Positions are unique, so move them out of
      // the way first.
      for (const [index, entry] of remaining.entries()) {
        await tx.choreRotationMember.update({
          where: { choreId_memberId: { choreId, memberId: entry.memberId } },
          data: { position: 1000 + index },
        });
      }
      for (const [index, entry] of remaining.entries()) {
        await tx.choreRotationMember.update({
          where: { choreId_memberId: { choreId, memberId: entry.memberId } },
          data: { position: index },
        });
      }
      await tx.chore.updateMany({
        where: { id: choreId, ownerMemberId: memberId },
        data: { ownerMemberId: (remaining[0] as { memberId: string }).memberId },
      });
    }

    const owned = await tx.chore.findMany({
      where: { householdId, ownerMemberId: memberId, assignmentKind: 'FIXED' },
      select: { id: true },
    });
    for (const { id } of owned) affected.add(id);
    await tx.chore.updateMany({
      where: { householdId, ownerMemberId: memberId, assignmentKind: 'FIXED' },
      data: { assignmentKind: 'ANYONE', ownerMemberId: null },
    });

    return [...affected];
  }

  private async assertNotLastAdmin(tx: Tx, householdId: string, memberId: string): Promise<void> {
    const otherAdmins = await tx.member.count({
      where: { householdId, role: 'ADMIN', isActive: true, id: { not: memberId } },
    });
    if (otherAdmins === 0) {
      throw conflict('A household needs at least one admin. Make someone else an admin first.');
    }
  }

  /** Sets each active member's target share. The shares must add up to 100. */
  async setTargetSplit(householdId: string, dto: TargetSplitDto): Promise<MemberDto[]> {
    await this.prisma.$transaction(async (tx) => {
      const active = await tx.member.findMany({ where: { householdId, isActive: true } });
      const activeIds = new Set(active.map((m) => m.id));

      // An empty list clears the split.
      if (dto.shares.length === 0) {
        await tx.member.updateMany({ where: { householdId }, data: { targetSharePct: null } });
        return;
      }

      const seen = new Set<string>();
      for (const share of dto.shares) {
        if (!activeIds.has(share.memberId)) throw notFound('Member');
        if (seen.has(share.memberId)) {
          throw validationFailed('Each member can appear once', 'shares');
        }
        seen.add(share.memberId);
      }
      if (seen.size !== activeIds.size) {
        throw validationFailed('Give every active member a share', 'shares');
      }
      const total = dto.shares.reduce((sum, share) => sum + share.targetSharePct, 0);
      if (total !== 100) {
        throw validationFailed(`Shares must add up to 100. They add up to ${total}.`, 'shares');
      }
      for (const share of dto.shares) {
        await tx.member.update({
          where: { id: share.memberId },
          data: { targetSharePct: share.targetSharePct },
        });
      }
    });
    this.events.emit(householdId, 'member', householdId, 'updated');
    return this.listMembers(householdId);
  }

  // -------------------------------------------------------------------------
  // Links
  // -------------------------------------------------------------------------

  /**
   * The household's current join link. It is made the first time an admin asks
   * for it, and made again if the stored copy can no longer be read, which is
   * what happens when the encryption key has been changed.
   */
  async getInvite(auth: AuthContext): Promise<HouseholdInviteDto> {
    const readable = (current: { tokenEnc: string; createdAt: Date } | null) => {
      if (!current) return null;
      try {
        return {
          token: decrypt(current.tokenEnc, this.config.tokenEncryptionKey, 'household-invite'),
          createdAt: current.createdAt.toISOString(),
        };
      } catch {
        return null;
      }
    };
    const find = (db: Tx | PrismaService) =>
      db.householdInvite.findFirst({
        where: { householdId: auth.householdId, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });

    const existing = readable(await find(this.prisma));
    if (existing) return existing;
    return this.prisma.$transaction(async (tx) => {
      // Two admins opening the page together must end up with the same link.
      await lockHousehold(tx, auth.householdId);
      return readable(await find(tx)) ?? this.replaceInvite(tx, auth);
    });
  }

  /** Revokes the current join link and issues a new one. The old link stops working at once. */
  async resetInvite(auth: AuthContext): Promise<HouseholdInviteDto> {
    return this.prisma.$transaction(async (tx) => {
      await lockHousehold(tx, auth.householdId);
      return this.replaceInvite(tx, auth);
    });
  }

  private async replaceInvite(tx: Tx, auth: AuthContext): Promise<HouseholdInviteDto> {
    await tx.householdInvite.updateMany({
      where: { householdId: auth.householdId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
    const token = newToken();
    const invite = await tx.householdInvite.create({
      data: {
        householdId: auth.householdId,
        tokenHash: hashToken(token),
        tokenEnc: encrypt(token, this.config.tokenEncryptionKey, 'household-invite'),
        createdByMemberId: auth.memberId,
      },
    });
    return { token, createdAt: invite.createdAt.toISOString() };
  }

  /** Issues a link that lets one person create a new household. App owner only. */
  async createSignupInvite(): Promise<IssuedLinkDto> {
    const token = newToken();
    const expiresAt = new Date(this.clock.now().getTime() + SIGNUP_INVITE_LIFETIME_MS);
    await this.prisma.signupInvite.create({ data: { tokenHash: hashToken(token), expiresAt } });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Issues a one-time password reset link for a member. The app sends no
   * email, so the admin shares the link by hand.
   */
  async createPasswordReset(auth: AuthContext, memberId: string): Promise<IssuedLinkDto> {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, householdId: auth.householdId },
      include: { user: { select: { isAppOwner: true } } },
    });
    if (!member) throw notFound('Member');
    if (!member.userId) throw validationFailed('That member does not sign in');
    // A reset link is the key to an account. The app owner's account can invite
    // whole households, so another admin must not be able to take it over.
    if (member.user?.isAppOwner && member.id !== auth.memberId) {
      throw forbidden(
        'The app owner resets their own password. They can make a link from the server if locked out.',
      );
    }
    const userId = member.userId;
    const token = newToken();
    const expiresAt = new Date(this.clock.now().getTime() + PASSWORD_RESET_LIFETIME_MS);
    await this.prisma.$transaction(async (tx) => {
      // Only the newest link works.
      await tx.passwordReset.deleteMany({ where: { userId, usedAt: null } });
      await tx.passwordReset.create({
        data: { userId, tokenHash: hashToken(token), createdByMemberId: auth.memberId, expiresAt },
      });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }

  // -------------------------------------------------------------------------
  // Away periods
  // -------------------------------------------------------------------------

  async listAwayPeriods(householdId: string): Promise<AwayPeriodDto[]> {
    const periods = await this.prisma.awayPeriod.findMany({
      where: { householdId },
      orderBy: [{ startsOn: 'asc' }, { id: 'asc' }],
    });
    return periods.map(toAwayPeriodDto);
  }

  async createAwayPeriod(auth: AuthContext, dto: CreateAwayPeriodDto): Promise<AwayPeriodDto> {
    if (dto.endsOn < dto.startsOn) {
      throw validationFailed('The end date cannot be before the start date', 'endsOn');
    }
    const memberId = dto.memberId ?? auth.memberId;
    await this.assertCanSetAwayFor(auth, memberId);
    const upcoming = await this.prisma.awayPeriod.count({
      where: {
        householdId: auth.householdId,
        endsOn: { gte: isoToDate(this.clock.today(auth.timezone)) },
      },
    });
    if (upcoming >= LIMITS.awayPeriods) {
      throw conflict(
        `A household can have ${LIMITS.awayPeriods} sets of away dates coming up. Remove some first.`,
      );
    }
    const period = await this.prisma.awayPeriod.create({
      data: {
        householdId: auth.householdId,
        memberId,
        startsOn: isoToDate(dto.startsOn),
        endsOn: isoToDate(dto.endsOn),
      },
    });
    this.events.emit(auth.householdId, 'away', period.id, 'created');
    return toAwayPeriodDto(period);
  }

  async deleteAwayPeriod(auth: AuthContext, id: string): Promise<void> {
    const period = await this.prisma.awayPeriod.findFirst({
      where: { id, householdId: auth.householdId },
    });
    if (!period) throw notFound('Away period');
    await this.assertCanSetAwayFor(auth, period.memberId);
    await this.prisma.awayPeriod.delete({ where: { id: period.id } });
    this.events.emit(auth.householdId, 'away', period.id, 'deleted');
  }

  /**
   * People set their own away dates. Anyone can set them for a name-only
   * member, who cannot sign in to do it. Admins can set them for anyone.
   */
  private async assertCanSetAwayFor(auth: AuthContext, memberId: string): Promise<void> {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, householdId: auth.householdId },
    });
    if (!member) throw notFound('Member');
    if (member.id === auth.memberId || auth.role === 'ADMIN' || member.userId === null) return;
    throw forbidden('Only an admin can set away dates for another member.');
  }
}
