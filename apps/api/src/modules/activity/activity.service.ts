import { Injectable } from '@nestjs/common';
import type { ChoreDto, CompletionDto, CompletionPage, CompletionResultDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { dateToISO, isoToDate } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import { ChoreStateService, type ChoreFacts } from '../chore-state/chore-state.service.js';
import { ChoresService } from '../chores/chores.service.js';
import {
  COMPLETION_INCLUDE,
  effectiveEstimate,
  toCompletionDto,
  type ChoreRow,
} from '../chores/mappers.js';
import type { CreateCompletionDto, UpdateCompletionDto } from './dto/activity.dto.js';

const DEFAULT_PAGE_SIZE = 20;

/**
 * The history that all derived state is computed from: check-offs, skips,
 * and snoozes. Each write locks the chore's row first, so two people acting
 * on the same chore at the same moment are handled one after the other.
 */
@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly state: ChoreStateService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  // -------------------------------------------------------------------------
  // Check-off
  // -------------------------------------------------------------------------

  async complete(
    auth: AuthContext,
    choreId: string,
    dto: CreateCompletionDto,
  ): Promise<CompletionResultDto> {
    const householdId = auth.householdId;
    const today = this.clock.today(auth.timezone);
    const doneOn = dto.doneOn ?? today;
    if (doneOn > today) throw validationFailed('The date cannot be in the future', 'doneOn');
    const participantIds = [...new Set(dto.doneBy ?? [auth.memberId])];

    const completionId = await this.prisma.$transaction(async (tx) => {
      const { row, facts } = await this.lockAndLoad(tx, auth, choreId);
      if (row.archivedAt) throw conflict('That chore is archived.');
      if (facts.state.status === 'FINISHED') throw conflict('That task is already finished.');

      // The caller says which occurrence it is checking off. If someone else
      // got there first, the occurrence has moved on and this one is refused.
      if (
        dto.occurrenceDueOn !== undefined &&
        dto.occurrenceDueOn !== null &&
        dto.occurrenceDueOn !== facts.state.dueOn
      ) {
        throw conflict('That was already checked off.');
      }

      const lastSettled = facts.input.lastSettled;
      if (lastSettled && doneOn < lastSettled.settledOn) {
        throw validationFailed('That date is before the last time this was done', 'doneOn');
      }

      const members = await tx.member.count({
        where: { id: { in: participantIds }, householdId, isActive: true },
      });
      if (members !== participantIds.length) throw notFound('Member');

      const completion = await tx.completion.create({
        data: {
          householdId,
          choreId: row.id,
          doneOn: isoToDate(doneOn),
          occurrenceDueOn: facts.state.dueOn ? isoToDate(facts.state.dueOn) : null,
          estimatedMinutes: effectiveEstimate(row.estimatedMinutes, row.subtasks),
          actualMinutes: dto.actualMinutes ?? null,
          loggedByMemberId: auth.memberId,
          // Whose turn it was. The rotation rules need this for "done together".
          turnMemberId: facts.state.turnMemberId,
          createdAt: this.clock.now(),
          participants: { create: participantIds.map((memberId) => ({ memberId })) },
        },
      });

      // Every tick clears when the chore is completed, ready for next time.
      await tx.subtask.updateMany({
        where: { choreId: row.id },
        data: { tickedAt: null, tickedByMemberId: null },
      });
      return completion.id;
    });

    this.events.emit(householdId, 'completion', choreId, 'created');
    const [completion, chore] = await Promise.all([
      this.findCompletion(householdId, completionId),
      this.chores.getDto(auth, choreId),
    ]);
    return { completion: toCompletionDto(completion), chore };
  }

  async listCompletions(
    auth: AuthContext,
    choreId: string,
    cursor: string | undefined,
    limit = DEFAULT_PAGE_SIZE,
  ): Promise<CompletionPage> {
    await this.chores.findRow(this.prisma, auth.householdId, choreId);
    // The cursor must be one of this chore's own entries. Anything else, such
    // as an ID from another household, is simply not found.
    if (cursor) {
      const start = await this.prisma.completion.findFirst({
        where: { id: cursor, choreId, householdId: auth.householdId },
        select: { id: true },
      });
      if (!start) throw notFound('Completion');
    }
    const rows = await this.prisma.completion.findMany({
      where: { choreId, householdId: auth.householdId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: COMPLETION_INCLUDE,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map(toCompletionDto),
      nextCursor: rows.length > limit ? (page[page.length - 1] as { id: string }).id : null,
    };
  }

  /** Changes the date or the actual minutes of a completion. */
  async updateCompletion(
    auth: AuthContext,
    id: string,
    dto: UpdateCompletionDto,
  ): Promise<CompletionDto> {
    const householdId = auth.householdId;
    const existing = await this.findCompletion(householdId, id);

    if (dto.doneOn !== undefined) {
      if (dto.doneOn > this.clock.today(auth.timezone)) {
        throw validationFailed('The date cannot be in the future', 'doneOn');
      }
      // A completion stays in order between the ones before and after it.
      const [previous, next] = await Promise.all([
        this.prisma.completion.findFirst({
          where: {
            choreId: existing.choreId,
            OR: [
              { createdAt: { lt: existing.createdAt } },
              { createdAt: existing.createdAt, id: { lt: existing.id } },
            ],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.prisma.completion.findFirst({
          where: {
            choreId: existing.choreId,
            OR: [
              { createdAt: { gt: existing.createdAt } },
              { createdAt: existing.createdAt, id: { gt: existing.id } },
            ],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
      if (previous && dto.doneOn < dateToISO(previous.doneOn)) {
        throw validationFailed('That date is before the time it was done before this', 'doneOn');
      }
      if (next && dto.doneOn > dateToISO(next.doneOn)) {
        throw validationFailed('That date is after the next time it was done', 'doneOn');
      }
    }

    await this.prisma.completion.update({
      where: { id: existing.id },
      data: {
        ...(dto.doneOn === undefined ? {} : { doneOn: isoToDate(dto.doneOn) }),
        ...(dto.actualMinutes === undefined ? {} : { actualMinutes: dto.actualMinutes }),
      },
    });
    this.events.emit(householdId, 'completion', existing.choreId, 'updated');
    return toCompletionDto(await this.findCompletion(householdId, id));
  }

  /** Undoes a check-off. The due date and turn are recalculated from what remains. */
  async deleteCompletion(auth: AuthContext, id: string): Promise<ChoreDto> {
    const existing = await this.findCompletion(auth.householdId, id);
    await this.prisma.completion.delete({ where: { id: existing.id } });
    this.events.emit(auth.householdId, 'completion', existing.choreId, 'deleted');
    return this.chores.getDto(auth, existing.choreId);
  }

  private async findCompletion(householdId: string, id: string) {
    const completion = await this.prisma.completion.findFirst({
      where: { id, householdId },
      include: COMPLETION_INCLUDE,
    });
    if (!completion) throw notFound('Completion');
    return completion;
  }

  // -------------------------------------------------------------------------
  // Skip
  // -------------------------------------------------------------------------

  /** Drops the current occurrence and moves the chore to its next due date. */
  async skip(auth: AuthContext, choreId: string): Promise<ChoreDto> {
    const today = this.clock.today(auth.timezone);
    await this.prisma.$transaction(async (tx) => {
      const { row, facts } = await this.lockAndLoad(tx, auth, choreId);
      if (row.archivedAt) throw conflict('That chore is archived.');
      if (row.repeatKind === 'ONE_TIME') {
        throw conflict('A one-time task cannot be skipped. Archive it instead.');
      }
      const dueOn = facts.state.dueOn;
      if (!dueOn) throw conflict('That chore has no due date to skip.');

      const data = {
        skippedOn: isoToDate(today),
        byMemberId: auth.memberId,
        createdAt: this.clock.now(),
      };
      await tx.choreSkip.upsert({
        where: { choreId_occurrenceDueOn: { choreId: row.id, occurrenceDueOn: isoToDate(dueOn) } },
        create: { choreId: row.id, occurrenceDueOn: isoToDate(dueOn), ...data },
        update: data,
      });
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  /** Undoes the latest skip, if nothing has happened to the chore since. */
  async unskip(auth: AuthContext, choreId: string): Promise<ChoreDto> {
    await this.prisma.$transaction(async (tx) => {
      const { row } = await this.lockAndLoad(tx, auth, choreId);
      const latestSkip = await tx.choreSkip.findFirst({
        where: { choreId: row.id },
        orderBy: { createdAt: 'desc' },
      });
      const latestCompletion = await tx.completion.findFirst({
        where: { choreId: row.id },
        orderBy: { createdAt: 'desc' },
      });
      if (!latestSkip) throw conflict('There is no skip to undo.');
      if (latestCompletion && latestCompletion.createdAt > latestSkip.createdAt) {
        throw conflict('That chore has been done since it was skipped.');
      }
      await tx.choreSkip.delete({ where: { id: latestSkip.id } });
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  // -------------------------------------------------------------------------
  // Snooze
  // -------------------------------------------------------------------------

  /** Pushes the current occurrence to a later date. Later occurrences are unchanged. */
  async snooze(auth: AuthContext, choreId: string, until: string): Promise<ChoreDto> {
    const today = this.clock.today(auth.timezone);
    await this.prisma.$transaction(async (tx) => {
      const { row, facts } = await this.lockAndLoad(tx, auth, choreId);
      if (row.archivedAt) throw conflict('That chore is archived.');
      const dueOn = facts.state.dueOn;
      if (!dueOn) throw conflict('That chore has no due date to snooze.');
      if (until <= dueOn) throw validationFailed('Pick a date after the due date', 'until');
      if (until < today) throw validationFailed('Pick today or a later date', 'until');

      const data = {
        snoozedUntil: isoToDate(until),
        byMemberId: auth.memberId,
        createdAt: this.clock.now(),
      };
      await tx.choreSnooze.upsert({
        where: { choreId_occurrenceDueOn: { choreId: row.id, occurrenceDueOn: isoToDate(dueOn) } },
        create: { choreId: row.id, occurrenceDueOn: isoToDate(dueOn), ...data },
        update: data,
      });
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  async unsnooze(auth: AuthContext, choreId: string): Promise<ChoreDto> {
    await this.prisma.$transaction(async (tx) => {
      const { row, facts } = await this.lockAndLoad(tx, auth, choreId);
      if (!facts.state.dueOn) return;
      await tx.choreSnooze.deleteMany({
        where: { choreId: row.id, occurrenceDueOn: isoToDate(facts.state.dueOn) },
      });
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  // -------------------------------------------------------------------------
  // Schedule suggestions
  // -------------------------------------------------------------------------

  /** Applies the suggested interval to the chore. */
  async acceptSuggestion(auth: AuthContext, choreId: string): Promise<ChoreDto> {
    await this.prisma.$transaction(async (tx) => {
      const { row, facts } = await this.lockAndLoad(tx, auth, choreId, true);
      const suggestion = facts.state.suggestion;
      if (!suggestion) throw conflict('There is no suggestion to apply.');
      await tx.chore.update({
        where: { id: row.id },
        data: {
          intervalCount: suggestion.intervalCount,
          intervalUnit: suggestion.intervalUnit,
          suggestionDismissedAt: null,
        },
      });
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  /** Hides the suggestion until five more completions exist. */
  async dismissSuggestion(auth: AuthContext, choreId: string): Promise<ChoreDto> {
    await this.chores.findRow(this.prisma, auth.householdId, choreId);
    await this.prisma.chore.update({
      where: { id: choreId },
      data: { suggestionDismissedAt: this.clock.now() },
    });
    this.events.emit(auth.householdId, 'chore', choreId, 'updated');
    return this.chores.getDto(auth, choreId);
  }

  // -------------------------------------------------------------------------

  /**
   * Locks the chore's row for the rest of the transaction, then loads it and
   * its state. The household is in the lock's filter, so a chore in another
   * household is simply not found.
   */
  private async lockAndLoad(
    tx: Tx,
    auth: AuthContext,
    choreId: string,
    withSuggestions = false,
  ): Promise<{ row: ChoreRow; facts: ChoreFacts }> {
    const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "Chore"
      WHERE "id" = ${choreId} AND "householdId" = ${auth.householdId}
      FOR UPDATE`);
    if (locked.length === 0) throw notFound('Chore');
    const row = await this.chores.findRow(tx, auth.householdId, choreId);
    const facts = await this.state.forChore(
      auth.householdId,
      auth.timezone,
      row,
      { withSuggestions },
      tx,
    );
    return { row, facts };
  }
}
