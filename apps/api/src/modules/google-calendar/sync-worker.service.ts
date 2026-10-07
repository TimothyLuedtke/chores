import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';
import { Clock } from '../../common/clock.js';
import { hourInZone } from '../../common/dates.js';
import { AppConfig } from '../../config/app-config.service.js';
import { Prisma, type CalendarSyncJob } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CalendarSyncService } from './calendar-sync.service.js';
import { GoogleApiError } from './google-api.js';
import { SyncQueue } from './sync-queue.service.js';

/** A failed sync is retried after 1, 5, and 30 minutes, then given up on. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];
const BATCH_SIZE = 10;
const STALE_AFTER_MS = 10 * 60_000;
/** The local hour at which each household gets its daily full sync. */
const DAILY_RUN_HOUR = 5;

export const RECONNECT_MESSAGE =
  'Google no longer accepts this connection. Connect Google Calendar again to resume.';

/**
 * Runs queued syncs inside the app's own process: no queue service, just a
 * job table and a timer.
 */
@Injectable()
export class SyncWorker {
  private readonly logger = new Logger('CalendarSync');
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: CalendarSyncService,
    private readonly queue: SyncQueue,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  @Interval(15_000)
  async tick(): Promise<void> {
    if (!this.config.backgroundJobs) return;
    await this.runDue();
  }

  /** Every hour, queue a full sync for households where it is early morning. */
  @Cron('5 * * * *')
  async hourly(): Promise<void> {
    if (!this.config.backgroundJobs) return;
    await this.queueDailyRuns();
  }

  /**
   * Claims the jobs that are due and runs each one. Returns how many ran.
   * Ticks never overlap, so one connection is never synced twice at once.
   */
  async runDue(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    try {
      await this.requeueStale();
      const jobs = await this.claim();
      for (const job of jobs) await this.run(job);
      return jobs.length;
    } catch (error) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : error);
      return 0;
    } finally {
      this.busy = false;
    }
  }

  /**
   * The daily run rolls overdue chores into today's summary and puts back
   * anything moved or deleted in Google. It runs between 5 and 6 a.m. in each
   * household's own time zone.
   */
  async queueDailyRuns(): Promise<number> {
    const now = this.clock.now();
    const connections = await this.prisma.googleConnection.findMany({
      where: { member: { isActive: true } },
      select: { id: true, member: { select: { household: { select: { timezone: true } } } } },
    });
    let queued = 0;
    for (const connection of connections) {
      if (hourInZone(connection.member.household.timezone, now) !== DAILY_RUN_HOUR) continue;
      await this.queue.enqueue(connection.id, { full: true });
      queued += 1;
    }
    return queued;
  }

  /**
   * Takes the due jobs for this worker. `FOR UPDATE SKIP LOCKED` means two
   * workers can never take the same job.
   */
  private async claim(): Promise<CalendarSyncJob[]> {
    const now = this.clock.now();
    return this.prisma.$queryRaw<CalendarSyncJob[]>(Prisma.sql`
      UPDATE "CalendarSyncJob"
      SET "status" = 'RUNNING', "startedAt" = ${now}, "attempts" = "attempts" + 1
      WHERE "id" IN (
        SELECT "id" FROM "CalendarSyncJob"
        WHERE "status" = 'PENDING' AND "runAfter" <= ${now}
        ORDER BY "runAfter" ASC
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *`);
  }

  /** A job left running by a process that died goes back in the queue. */
  private async requeueStale(): Promise<void> {
    const cutoff = new Date(this.clock.now().getTime() - STALE_AFTER_MS);
    await this.prisma.calendarSyncJob.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: cutoff } },
      data: { status: 'PENDING' },
    });
  }

  private async run(job: CalendarSyncJob): Promise<void> {
    const now = () => this.clock.now();
    try {
      const result = await this.sync.sync(job.connectionId, job.full);
      await this.prisma.calendarSyncJob.update({
        where: { id: job.id },
        data: { status: 'DONE', finishedAt: now(), lastError: null },
      });
      await this.prisma.googleConnection.updateMany({
        where: { id: job.connectionId },
        data: { lastSyncAt: now(), lastSyncStatus: 'OK', lastSyncDetail: result.detail },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const authFailure = error instanceof GoogleApiError && error.kind === 'AUTH';
      const retryDelay = authFailure ? undefined : RETRY_DELAYS_MS[job.attempts - 1];

      if (retryDelay !== undefined) {
        await this.prisma.calendarSyncJob.update({
          where: { id: job.id },
          data: {
            status: 'PENDING',
            runAfter: new Date(now().getTime() + retryDelay),
            lastError: message,
          },
        });
        this.logger.warn(`Sync for connection ${job.connectionId} failed, will retry: ${message}`);
        return;
      }

      // Out of retries, or the token was revoked: stop and tell the member.
      await this.prisma.calendarSyncJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', finishedAt: now(), lastError: message },
      });
      await this.prisma.googleConnection.updateMany({
        where: { id: job.connectionId },
        data: {
          lastSyncAt: now(),
          lastSyncStatus: 'ERROR',
          // Google's own words are safe to show. Anything else is an internal
          // error, which belongs in the log and not on someone's settings page.
          lastSyncDetail: authFailure
            ? RECONNECT_MESSAGE
            : error instanceof GoogleApiError
              ? `Google said: ${message}`
              : 'Something went wrong on our side. It will be tried again at the next change.',
        },
      });
      this.logger.error(`Sync for connection ${job.connectionId} failed: ${message}`);
    }
  }
}
