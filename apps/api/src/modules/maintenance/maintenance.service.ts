import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Clock } from '../../common/clock.js';
import { AppConfig } from '../../config/app-config.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SessionService } from '../auth/session.service.js';

const KEEP_FINISHED_JOBS_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP_SPENT_LINKS_MS = 30 * 24 * 60 * 60 * 1000;

/** Daily housekeeping: rows that have served their purpose are removed. */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger('Maintenance');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly clock: Clock,
    private readonly config: AppConfig,
  ) {}

  @Cron('17 4 * * *')
  async daily(): Promise<void> {
    if (!this.config.backgroundJobs) return;
    try {
      await this.cleanUp();
    } catch (error) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : error);
    }
  }

  async cleanUp(): Promise<{ sessions: number; jobs: number; links: number }> {
    const now = this.clock.now();
    const sessions = await this.sessions.deleteExpired();
    const jobs = await this.prisma.calendarSyncJob.deleteMany({
      where: {
        status: { in: ['DONE', 'FAILED'] },
        finishedAt: { lt: new Date(now.getTime() - KEEP_FINISHED_JOBS_MS) },
      },
    });
    const spentBefore = new Date(now.getTime() - KEEP_SPENT_LINKS_MS);
    const resets = await this.prisma.passwordReset.deleteMany({
      where: { expiresAt: { lt: spentBefore } },
    });
    const signups = await this.prisma.signupInvite.deleteMany({
      where: { expiresAt: { lt: spentBefore } },
    });
    const invites = await this.prisma.householdInvite.deleteMany({
      where: { revokedAt: { lt: spentBefore } },
    });
    return { sessions, jobs: jobs.count, links: resets.count + signups.count + invites.count };
  }
}
