import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { LiveEntity } from '@chores/shared';
import { Clock } from '../../common/clock.js';
import { DOMAIN_CHANGED, type DomainChange } from '../../common/events/domain-events.js';
import { PrismaService, type Db } from '../../prisma/prisma.service.js';

/** A burst of edits within this window becomes one sync. */
export const CHANGE_DELAY_MS = 10_000;

/** The changes that can alter what belongs on someone's calendar. */
const RELEVANT: ReadonlySet<LiveEntity> = new Set([
  'chore',
  'completion',
  'subtask',
  'away',
  'member',
  'household',
]);

/**
 * Queues Google Calendar syncs. A sync always runs in the background, so a
 * Google failure never blocks a check-off.
 */
@Injectable()
export class SyncQueue {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /**
   * Queues a sync for one connection. A connection has at most one pending
   * job: queueing again only brings it forward, or upgrades it to a full sync.
   */
  async enqueue(
    connectionId: string,
    options: { delayMs?: number; full?: boolean } = {},
    db: Db = this.prisma,
  ): Promise<void> {
    const runAfter = new Date(this.clock.now().getTime() + (options.delayMs ?? 0));
    const pending = await db.calendarSyncJob.findFirst({
      where: { connectionId, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
    });
    if (pending) {
      const sooner = runAfter < pending.runAfter;
      const upgrade = Boolean(options.full) && !pending.full;
      if (sooner || upgrade) {
        await db.calendarSyncJob.update({
          where: { id: pending.id },
          data: { runAfter: sooner ? runAfter : pending.runAfter, full: pending.full || upgrade },
        });
      }
      return;
    }
    await db.calendarSyncJob.create({
      data: { connectionId, runAfter, full: options.full ?? false, createdAt: this.clock.now() },
    });
  }

  /** Queues a sync for every connected member of a household. */
  async enqueueHousehold(
    householdId: string,
    options: { delayMs?: number; full?: boolean } = {},
  ): Promise<void> {
    const connections = await this.prisma.googleConnection.findMany({
      where: { member: { householdId, isActive: true } },
      select: { id: true },
    });
    for (const { id } of connections) await this.enqueue(id, options);
  }

  /** After a change commits, queue a sync for everyone it could affect. */
  @OnEvent(DOMAIN_CHANGED, { async: true })
  async onDomainChanged(change: DomainChange): Promise<void> {
    if (!RELEVANT.has(change.entity)) return;
    await this.enqueueHousehold(change.householdId, { delayMs: CHANGE_DELAY_MS });
  }

  async hasPending(connectionId: string): Promise<boolean> {
    const count = await this.prisma.calendarSyncJob.count({
      where: { connectionId, status: { in: ['PENDING', 'RUNNING'] } },
    });
    return count > 0;
  }
}
