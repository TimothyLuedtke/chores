import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  LIMITS,
  type StartTimerDto as StartTimerResult,
  type TimeEntryDto,
  type TimersDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { isoToDate, todayInZone } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { AppConfig } from '../../config/app-config.service.js';
import { addDays, diffDays } from '../../engine/index.js';
import type { TimeEntry } from '../../generated/prisma/client.js';
import { PrismaService, type Db, type Tx } from '../../prisma/prisma.service.js';
import { assertStepOf, findWorkProject } from '../projects/project-access.js';
import type {
  CreateTimeEntryDto,
  SplitTimeEntryDto,
  StartTimerDto,
  StopTimerDto,
  TimeEntryQueryDto,
  UpdateTimeEntryDto,
} from './dto/time.dto.js';
import { minutesBetween, overlaps, rollUp, spanProblem, splitSpan, stopAt } from './time-rules.js';

/** Minutes tracked in a household, by project and by step. */
export interface TrackedTime {
  /** On each project itself. */
  own: Map<string, number>;
  /** On each project and every project inside it. */
  total: Map<string, number>;
  byStep: Map<string, number>;
}

/** What a time entry is shown with: its step's name, so no screen needs the project too. */
const ENTRY_INCLUDE = { step: { select: { name: true } } } as const;
type TimeEntryRow = TimeEntry & { step: { name: string } | null };

export function toTimeEntryDto(entry: TimeEntryRow, now: Date): TimeEntryDto {
  return {
    id: entry.id,
    projectId: entry.projectId,
    stepId: entry.stepId,
    stepName: entry.step?.name ?? null,
    memberId: entry.memberId,
    startedAt: entry.startedAt.toISOString(),
    endedAt: entry.endedAt?.toISOString() ?? null,
    running: entry.endedAt === null,
    minutes: Math.max(0, minutesBetween(entry.startedAt, entry.endedAt ?? now)),
    source: entry.source,
    note: entry.note,
    needsReview: entry.needsReview,
    editedAt: entry.editedAt?.toISOString() ?? null,
    createdAt: entry.createdAt.toISOString(),
  };
}

/**
 * Timers and time entries on projects. A running timer is an entry with no
 * end; its start is the server's clock, so it survives reloads and reads the
 * same on every device. Each person has at most one, which the database
 * enforces. Anyone in the household can correct anyone's time, as with
 * check-offs.
 */
@Injectable()
export class TimeService {
  private readonly logger = new Logger('Timers');

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
    private readonly config: AppConfig,
  ) {}

  async running(auth: AuthContext): Promise<TimersDto> {
    const now = this.clock.now();
    const entries = await this.prisma.timeEntry.findMany({
      where: { householdId: auth.householdId, endedAt: null },
      include: ENTRY_INCLUDE,
      orderBy: { startedAt: 'asc' },
    });
    return { now: now.toISOString(), running: entries.map((e) => toTimeEntryDto(e, now)) };
  }

  /**
   * Starts the caller's timer. One already running is stopped at the same
   * moment, so starting another is a switch. A project still being planned
   * goes in progress.
   */
  async start(auth: AuthContext, dto: StartTimerDto): Promise<StartTimerResult> {
    const now = this.clock.now();
    let result: { started: TimeEntryRow; stopped: TimeEntryRow | null };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        await lockMember(tx, auth.householdId, auth.memberId);
        const project = await findWorkProject(tx, auth.householdId, dto.projectId);
        if (dto.stepId) await assertStepOf(tx, project.id, dto.stepId);
        // One started since this request arrived is another device's, not one to switch from.
        const newer = await tx.timeEntry.findFirst({
          where: { memberId: auth.memberId, endedAt: null, startedAt: { gte: now } },
        });
        if (newer) throw startedElsewhere();
        const stopped = await this.stopRunning(tx, auth.memberId, now);
        if (project.status === 'PLANNED') {
          await tx.project.update({
            where: { id: project.id },
            data: {
              status: 'IN_PROGRESS',
              startedOn: project.startedOn ?? isoToDate(todayInZone(auth.timezone, now)),
            },
          });
        }
        const started = await tx.timeEntry.create({
          data: {
            householdId: auth.householdId,
            projectId: project.id,
            stepId: dto.stepId ?? null,
            memberId: auth.memberId,
            startedAt: now,
            source: 'TIMER',
            note: dto.note ?? null,
          },
          include: ENTRY_INCLUDE,
        });
        return { started, stopped };
      });
    } catch (error) {
      // The database's own guard against a second running timer.
      if ((error as { code?: string }).code === 'P2002') throw startedElsewhere();
      throw error;
    }
    this.events.emit(auth.householdId, 'timer', result.started.id, 'created');
    this.events.emit(auth.householdId, 'project', result.started.projectId, 'updated');
    if (result.stopped) {
      this.events.emit(auth.householdId, 'project', result.stopped.projectId, 'updated');
    }
    return {
      started: toTimeEntryDto(result.started, now),
      stopped: result.stopped ? toTimeEntryDto(result.stopped, now) : null,
    };
  }

  /** Stops the caller's timer, now or at the time they say they stopped. */
  async stop(auth: AuthContext, dto: StopTimerDto): Promise<TimeEntryDto> {
    const now = this.clock.now();
    const running = await this.prisma.timeEntry.findFirst({
      where: { householdId: auth.householdId, memberId: auth.memberId, endedAt: null },
    });
    if (!running) throw conflict('No timer is running.');
    let data: { endedAt: Date; needsReview: boolean };
    if (dto.endedAt) {
      const endedAt = new Date(dto.endedAt);
      const problem = spanProblem(running.startedAt, endedAt, now);
      if (problem) throw validationFailed(problem.message, problem.field);
      data = { endedAt, needsReview: false };
    } else {
      data = stopAt(running.startedAt, now);
    }
    const entry = await this.prisma.timeEntry.update({
      where: { id: running.id },
      data,
      include: ENTRY_INCLUDE,
    });
    this.announce(auth.householdId, entry, 'updated');
    return toTimeEntryDto(entry, now);
  }

  /** Entries started on household-local dates from `from` to `to`, newest first. */
  async list(auth: AuthContext, query: TimeEntryQueryDto): Promise<TimeEntryDto[]> {
    if (query.to < query.from) throw validationFailed('"to" cannot be before "from"', 'to');
    if (diffDays(query.to, query.from) >= LIMITS.timeEntryDays) {
      throw validationFailed('That period is too long', 'to');
    }
    const now = this.clock.now();
    // A day either side covers every time zone; the exact local dates are checked below.
    const rows = await this.prisma.timeEntry.findMany({
      where: {
        householdId: auth.householdId,
        projectId: query.projectId,
        memberId: query.memberId,
        startedAt: {
          gte: isoToDate(addDays(query.from, -1)),
          lt: isoToDate(addDays(query.to, 2)),
        },
      },
      include: ENTRY_INCLUDE,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    });
    return rows
      .filter((row) => {
        const day = todayInZone(auth.timezone, row.startedAt);
        return day >= query.from && day <= query.to;
      })
      .map((row) => toTimeEntryDto(row, now));
  }

  /** Time entered by hand, for the caller or someone else in the household. */
  async create(auth: AuthContext, dto: CreateTimeEntryDto): Promise<TimeEntryDto> {
    const now = this.clock.now();
    const startedAt = new Date(dto.startedAt);
    const endedAt = new Date(dto.endedAt);
    const problem = spanProblem(startedAt, endedAt, now);
    if (problem) throw validationFailed(problem.message, problem.field);
    const memberId = dto.memberId ?? auth.memberId;

    const entry = await this.prisma.$transaction(async (tx) => {
      const project = await findWorkProject(tx, auth.householdId, dto.projectId);
      if (dto.stepId) await assertStepOf(tx, project.id, dto.stepId);
      const member = await tx.member.findFirst({
        where: { id: memberId, householdId: auth.householdId, isActive: true },
      });
      if (!member) throw notFound('Member');
      await assertNoOverlap(tx, memberId, { startedAt, endedAt }, null, now);
      return tx.timeEntry.create({
        data: {
          householdId: auth.householdId,
          projectId: project.id,
          stepId: dto.stepId ?? null,
          memberId,
          startedAt,
          endedAt,
          source: 'MANUAL',
          note: dto.note ?? null,
        },
        include: ENTRY_INCLUDE,
      });
    });
    this.announce(auth.householdId, entry, 'created');
    return toTimeEntryDto(entry, now);
  }

  /**
   * Corrects an entry: its times, project, step, or note. Ending a running
   * timer stops it. Any correction clears the flag on a forgotten timer.
   */
  async update(auth: AuthContext, id: string, dto: UpdateTimeEntryDto): Promise<TimeEntryDto> {
    const now = this.clock.now();
    const { entry, movedFrom } = await this.prisma.$transaction(async (tx) => {
      const existing = await this.findEntry(tx, auth.householdId, id);
      const projectId = dto.projectId ?? existing.projectId;
      if (dto.projectId && dto.projectId !== existing.projectId) {
        await findWorkProject(tx, auth.householdId, dto.projectId);
      }
      // A step belongs to one project: moving the entry leaves its step behind.
      const stepId =
        dto.stepId !== undefined
          ? dto.stepId
          : projectId === existing.projectId
            ? existing.stepId
            : null;
      if (stepId) await assertStepOf(tx, projectId, stepId);

      const startedAt = dto.startedAt ? new Date(dto.startedAt) : existing.startedAt;
      const endedAt = dto.endedAt ? new Date(dto.endedAt) : existing.endedAt;
      const problem = spanProblem(startedAt, endedAt, now);
      if (problem) throw validationFailed(problem.message, problem.field);
      await assertNoOverlap(tx, existing.memberId, { startedAt, endedAt }, existing.id, now);

      const updated = await tx.timeEntry.update({
        where: { id },
        data: {
          projectId,
          stepId,
          startedAt,
          endedAt,
          note: dto.note,
          needsReview: false,
          editedAt: now,
        },
        include: ENTRY_INCLUDE,
      });
      return { entry: updated, movedFrom: existing.projectId };
    });
    this.announce(auth.householdId, entry, 'updated');
    if (movedFrom !== entry.projectId) {
      this.events.emit(auth.householdId, 'project', movedFrom, 'updated');
    }
    return toTimeEntryDto(entry, now);
  }

  /**
   * Shares a finished stretch of time between the project's steps, for time
   * tracked on the project as a whole while working through several steps.
   * The entry becomes one entry per step, back to back in the same span, so
   * the total and the person's day are unchanged.
   */
  async split(auth: AuthContext, id: string, dto: SplitTimeEntryDto): Promise<TimeEntryDto[]> {
    const now = this.clock.now();
    const created = await this.prisma.$transaction(async (tx) => {
      const entry = await this.findEntry(tx, auth.householdId, id);
      if (!entry.endedAt) throw conflict('Stop the timer before sharing its time between steps.');
      const stepIds = [...new Set(dto.parts.map((p) => p.stepId).filter((s): s is string => !!s))];
      const found = await tx.projectStep.count({
        where: { id: { in: stepIds }, projectId: entry.projectId },
      });
      if (found !== stepIds.length) throw notFound('Step');
      const spans = splitSpan(entry.startedAt, entry.endedAt, dto.parts, entry.stepId);
      if (typeof spans === 'string') throw validationFailed(spans, 'parts');
      await tx.timeEntry.delete({ where: { id: entry.id } });
      const rows: TimeEntryRow[] = [];
      for (const span of spans) {
        rows.push(
          await tx.timeEntry.create({
            data: {
              householdId: entry.householdId,
              projectId: entry.projectId,
              memberId: entry.memberId,
              source: entry.source,
              note: entry.note,
              stepId: span.stepId,
              startedAt: span.startedAt,
              endedAt: span.endedAt,
              editedAt: now,
            },
            include: ENTRY_INCLUDE,
          }),
        );
      }
      return { entry, rows };
    });
    this.announce(auth.householdId, created.entry, 'deleted');
    for (const row of created.rows) this.events.emit(auth.householdId, 'timer', row.id, 'created');
    return created.rows.map((row) => toTimeEntryDto(row, now));
  }

  async remove(auth: AuthContext, id: string): Promise<void> {
    const existing = await this.findEntry(this.prisma, auth.householdId, id);
    await this.prisma.timeEntry.delete({ where: { id } });
    this.announce(auth.householdId, existing, 'deleted');
  }

  /** Minutes tracked in the household, running timers counted up to now. */
  async tracked(db: Db, householdId: string): Promise<TrackedTime> {
    const now = this.clock.now();
    const [rows, projects] = await Promise.all([
      db.$queryRaw<{ projectId: string; stepId: string | null; seconds: number }[]>`
        SELECT "projectId", "stepId",
          SUM(EXTRACT(EPOCH FROM (COALESCE("endedAt", ${now.toISOString()}::timestamp) - "startedAt")))::float8 AS "seconds"
        FROM "TimeEntry"
        WHERE "householdId" = ${householdId}
        GROUP BY "projectId", "stepId"`,
      db.project.findMany({ where: { householdId }, select: { id: true, parentProjectId: true } }),
    ]);
    const own = new Map<string, number>();
    const byStep = new Map<string, number>();
    for (const row of rows) {
      const minutes = Math.max(0, row.seconds / 60);
      own.set(row.projectId, (own.get(row.projectId) ?? 0) + minutes);
      if (row.stepId) byStep.set(row.stepId, minutes);
    }
    const round = (m: Map<string, number>) =>
      new Map([...m].map(([k, v]) => [k, Math.round(v * 10) / 10]));
    return { own: round(own), total: rollUp(projects, own), byStep: round(byStep) };
  }

  /** Every few minutes: timers left running past the limit are stopped there. */
  @Cron('*/10 * * * *')
  async stopForgottenJob(): Promise<void> {
    if (!this.config.backgroundJobs) return;
    try {
      await this.stopForgotten();
    } catch (error) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : error);
    }
  }

  async stopForgotten(): Promise<number> {
    const now = this.clock.now();
    const before = new Date(now.getTime() - LIMITS.timerHours * 60 * 60 * 1000);
    const forgotten = await this.prisma.timeEntry.findMany({
      where: { endedAt: null, startedAt: { lt: before } },
    });
    for (const entry of forgotten) {
      const updated = await this.prisma.timeEntry.update({
        where: { id: entry.id },
        data: stopAt(entry.startedAt, now),
      });
      this.announce(updated.householdId, updated, 'updated');
    }
    if (forgotten.length > 0) this.logger.log(`Stopped ${forgotten.length} forgotten timers`);
    return forgotten.length;
  }

  /** Stops a member's running timer, if any, as part of a larger change. */
  async stopRunning(tx: Tx, memberId: string, now: Date): Promise<TimeEntryRow | null> {
    const running = await tx.timeEntry.findFirst({ where: { memberId, endedAt: null } });
    if (!running) return null;
    return tx.timeEntry.update({
      where: { id: running.id },
      data: stopAt(running.startedAt, now),
      include: ENTRY_INCLUDE,
    });
  }

  private async findEntry(db: Db, householdId: string, id: string) {
    const entry = await db.timeEntry.findFirst({ where: { id, householdId } });
    if (!entry) throw notFound('Time entry');
    return entry;
  }

  /** A time entry changes its timer, if it ran, and its project's totals. */
  private announce(
    householdId: string,
    entry: TimeEntry,
    action: 'created' | 'updated' | 'deleted',
  ) {
    this.events.emit(householdId, 'timer', entry.id, action);
    this.events.emit(householdId, 'project', entry.projectId, 'updated');
  }
}

const startedElsewhere = () => conflict('A timer was just started on another device. Try again.');

/**
 * Makes one person's timer starts wait for each other. Without it, two at once
 * could each hold what the other needed next, the project or the running entry,
 * and the database ended one of them with an error. The household comes first,
 * as it does when a member is removed.
 */
async function lockMember(tx: Tx, householdId: string, memberId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Household" WHERE id = ${householdId} FOR KEY SHARE`;
  await tx.$queryRaw`SELECT id FROM "Member" WHERE id = ${memberId} FOR NO KEY UPDATE`;
}

/**
 * One person cannot be in two places at once, so their entries may not
 * overlap. That keeps every minute counted once in their totals.
 */
async function assertNoOverlap(
  db: Db,
  memberId: string,
  span: { startedAt: Date; endedAt: Date | null },
  exceptId: string | null,
  now: Date,
): Promise<void> {
  const spanEnd = span.endedAt ?? now;
  const candidates = await db.timeEntry.findMany({
    where: {
      memberId,
      id: exceptId ? { not: exceptId } : undefined,
      startedAt: { lt: spanEnd },
      OR: [{ endedAt: null }, { endedAt: { gt: span.startedAt } }],
    },
    include: { project: { select: { name: true } } },
    take: 1,
  });
  const clash = candidates.find((c) => overlaps(c, span, now));
  if (clash) {
    throw conflict(`That overlaps time already logged on "${clash.project.name}".`);
  }
}
