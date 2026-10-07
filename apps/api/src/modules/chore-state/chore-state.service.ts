import { Injectable } from '@nestjs/common';
import type { ISODate } from '@chores/shared';
import { Clock } from '../../common/clock.js';
import { dateToISO, todayInZone } from '../../common/dates.js';
import {
  computeState,
  fewestDoneCounts,
  type AwayFact,
  type CompletionFact,
  type EngineChore,
  type EngineInput,
  type EngineState,
  type SettledEvent,
  type SnoozeFact,
  type SuggestionFacts,
} from '../../engine/index.js';
import { Prisma, type Chore, type ChoreRotationMember } from '../../generated/prisma/client.js';
import { PrismaService, type Db } from '../../prisma/prisma.service.js';

/** A chore row with the relation the engine needs. */
export type ChoreForState = Chore & { rotation: ChoreRotationMember[] };

/** A chore's derived state, with the engine input it was computed from. */
export interface ChoreFacts {
  input: EngineInput;
  state: EngineState;
}

export interface StateOptions {
  /** Also work out schedule suggestions. Two extra queries. */
  withSuggestions?: boolean;
  /** Compute as of this date instead of today. */
  today?: ISODate;
}

interface LatestCompletionRow {
  id: string;
  choreId: string;
  doneOn: Date;
  occurrenceDueOn: Date | null;
  turnMemberId: string | null;
  createdAt: Date;
}

interface LatestSkipRow {
  choreId: string;
  occurrenceDueOn: Date;
  skippedOn: Date;
  createdAt: Date;
}

/** Maps a chore row to the fields the scheduling rules read. */
export function toEngineChore(chore: ChoreForState, timezone: string): EngineChore {
  return {
    startDate: dateToISO(chore.startDate),
    repeatKind: chore.repeatKind,
    intervalCount: chore.intervalCount,
    intervalUnit: chore.intervalUnit,
    recurrenceBasis: chore.recurrenceBasis,
    weekdays: chore.weekdays,
    dayOfMonth: chore.dayOfMonth,
    nthWeek: chore.nthWeek,
    nthWeekday: chore.nthWeekday,
    months: chore.months,
    assignmentKind: chore.assignmentKind,
    ownerMemberId: chore.ownerMemberId,
    rotationRule: chore.rotationRule,
    rotation: chore.rotation.map((r) => ({ memberId: r.memberId, position: r.position })),
    createdOn: todayInZone(timezone, chore.createdAt),
  };
}

/**
 * Loads the facts about chores and runs the scheduling engine. This is the
 * only place that talks to both the database and the engine: services load
 * facts here, and the engine decides.
 *
 * Facts for any number of chores are loaded in a fixed number of queries, so
 * list endpoints run the engine in memory.
 */
@Injectable()
export class ChoreStateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async forChores(
    householdId: string,
    timezone: string,
    chores: ChoreForState[],
    options: StateOptions = {},
    db: Db = this.prisma,
  ): Promise<Map<string, ChoreFacts>> {
    const result = new Map<string, ChoreFacts>();
    if (chores.length === 0) return result;

    const today = options.today ?? this.clock.today(timezone);
    const ids = chores.map((c) => c.id);
    const idList = Prisma.join(ids);

    // A transaction has one connection, so its queries run one at a time.
    // Outside a transaction they run together on the pool.
    const parallel = db === this.prisma;
    const [latestCompletions, latestSkips, snoozeRows, awayRows] = await runAll(parallel, [
      () =>
        db.$queryRaw<LatestCompletionRow[]>(Prisma.sql`
        SELECT DISTINCT ON (c."choreId")
          c."id", c."choreId", c."doneOn", c."occurrenceDueOn", c."turnMemberId", c."createdAt"
        FROM "Completion" c
        WHERE c."householdId" = ${householdId} AND c."choreId" IN (${idList})
        ORDER BY c."choreId", c."createdAt" DESC, c."id" DESC`),
      () =>
        db.$queryRaw<LatestSkipRow[]>(Prisma.sql`
        SELECT DISTINCT ON (s."choreId")
          s."choreId", s."occurrenceDueOn", s."skippedOn", s."createdAt"
        FROM "ChoreSkip" s
        JOIN "Chore" ch ON ch."id" = s."choreId"
        WHERE ch."householdId" = ${householdId} AND s."choreId" IN (${idList})
        ORDER BY s."choreId", s."createdAt" DESC, s."id" DESC`),
      () => db.choreSnooze.findMany({ where: { choreId: { in: ids }, chore: { householdId } } }),
      () => db.awayPeriod.findMany({ where: { householdId } }),
    ] as const);

    const participantRows = latestCompletions.length
      ? await db.completionParticipant.findMany({
          where: { completionId: { in: latestCompletions.map((c) => c.id) } },
          orderBy: { memberId: 'asc' },
        })
      : [];
    const participantsByCompletion = groupBy(participantRows, (p) => p.completionId);
    const completionByChore = new Map(latestCompletions.map((c) => [c.choreId, c]));
    const skipByChore = new Map(latestSkips.map((s) => [s.choreId, s]));
    const snoozesByChore = groupBy(snoozeRows, (s) => s.choreId);
    const away: AwayFact[] = awayRows.map((a) => ({
      memberId: a.memberId,
      startsOn: dateToISO(a.startsOn),
      endsOn: dateToISO(a.endsOn),
    }));

    const countsByChore = await this.loadFewestDoneCounts(householdId, chores, db);
    const suggestionsByChore = options.withSuggestions
      ? await this.loadSuggestionFacts(householdId, chores, db)
      : new Map<string, SuggestionFacts>();

    for (const chore of chores) {
      const completion = completionByChore.get(chore.id);
      const skip = skipByChore.get(chore.id);

      const lastCompletion: CompletionFact | null = completion
        ? {
            doneOn: dateToISO(completion.doneOn),
            participantIds: (participantsByCompletion.get(completion.id) ?? []).map(
              (p) => p.memberId,
            ),
            turnMemberId: completion.turnMemberId,
          }
        : null;

      // The most recently created completion or skip settles the schedule.
      let lastSettled: SettledEvent | null = null;
      if (completion && (!skip || completion.createdAt >= skip.createdAt)) {
        lastSettled = {
          kind: 'COMPLETION',
          occurrenceDueOn: completion.occurrenceDueOn
            ? dateToISO(completion.occurrenceDueOn)
            : null,
          settledOn: dateToISO(completion.doneOn),
        };
      } else if (skip) {
        lastSettled = {
          kind: 'SKIP',
          occurrenceDueOn: dateToISO(skip.occurrenceDueOn),
          settledOn: dateToISO(skip.skippedOn),
        };
      }

      const snoozes: SnoozeFact[] = (snoozesByChore.get(chore.id) ?? []).map((s) => ({
        occurrenceDueOn: dateToISO(s.occurrenceDueOn),
        snoozedUntil: dateToISO(s.snoozedUntil),
      }));

      const input: EngineInput = {
        chore: toEngineChore(chore, timezone),
        lastSettled,
        lastCompletion,
        snoozes,
        away,
        fewestDoneCounts: countsByChore.get(chore.id),
        suggestion: suggestionsByChore.get(chore.id),
        today,
      };
      result.set(chore.id, { input, state: computeState(input) });
    }
    return result;
  }

  async forChore(
    householdId: string,
    timezone: string,
    chore: ChoreForState,
    options: StateOptions = {},
    db: Db = this.prisma,
  ): Promise<ChoreFacts> {
    const facts = await this.forChores(householdId, timezone, [chore], options, db);
    return facts.get(chore.id) as ChoreFacts;
  }

  /** Completion counts for chores on the fewest-done rule. */
  private async loadFewestDoneCounts(
    householdId: string,
    chores: ChoreForState[],
    db: Db,
  ): Promise<Map<string, Record<string, number>>> {
    const result = new Map<string, Record<string, number>>();
    const fewest = chores.filter(
      (c) => c.assignmentKind === 'ROTATING' && c.rotationRule === 'FEWEST_DONE',
    );
    if (fewest.length === 0) return result;

    const completions = await db.completion.findMany({
      where: { householdId, choreId: { in: fewest.map((c) => c.id) } },
      select: { choreId: true, createdAt: true, participants: { select: { memberId: true } } },
    });
    const byChore = groupBy(completions, (c) => c.choreId);
    for (const chore of fewest) {
      result.set(
        chore.id,
        fewestDoneCounts(
          chore.rotation,
          (byChore.get(chore.id) ?? []).map((c) => ({
            createdAt: c.createdAt,
            participantIds: c.participants.map((p) => p.memberId),
          })),
        ),
      );
    }
    return result;
  }

  /** What schedule suggestions are computed from, for the chores that can have one. */
  private async loadSuggestionFacts(
    householdId: string,
    chores: ChoreForState[],
    db: Db,
  ): Promise<Map<string, SuggestionFacts>> {
    const result = new Map<string, SuggestionFacts>();
    const eligible = chores.filter(
      (c) => c.repeatKind === 'INTERVAL' && c.recurrenceBasis === 'COMPLETION_DATE',
    );
    if (eligible.length === 0) return result;
    const idList = Prisma.join(eligible.map((c) => c.id));

    const [counts, recent] = await runAll(db === this.prisma, [
      () =>
        db.$queryRaw<{ choreId: string; total: number; since: number }[]>(Prisma.sql`
        SELECT c."choreId",
          COUNT(*)::int AS "total",
          (COUNT(*) FILTER (
            WHERE ch."suggestionDismissedAt" IS NULL OR c."createdAt" > ch."suggestionDismissedAt"
          ))::int AS "since"
        FROM "Completion" c
        JOIN "Chore" ch ON ch."id" = c."choreId"
        WHERE c."householdId" = ${householdId} AND c."choreId" IN (${idList})
        GROUP BY c."choreId"`),
      () =>
        db.$queryRaw<{ choreId: string; doneOn: Date }[]>(Prisma.sql`
        SELECT x."choreId", x."doneOn" FROM (
          SELECT c."choreId", c."doneOn",
            ROW_NUMBER() OVER (
              PARTITION BY c."choreId" ORDER BY c."doneOn" DESC, c."createdAt" DESC
            ) AS rn
          FROM "Completion" c
          WHERE c."householdId" = ${householdId} AND c."choreId" IN (${idList})
        ) x
        WHERE x.rn <= 10`),
    ] as const);

    const recentByChore = groupBy(recent, (r) => r.choreId);
    const dismissed = new Map(eligible.map((c) => [c.id, c.suggestionDismissedAt !== null]));
    for (const row of counts) {
      result.set(row.choreId, {
        recentDoneOn: (recentByChore.get(row.choreId) ?? []).map((r) => dateToISO(r.doneOn)),
        totalCompletions: row.total,
        completionsSinceDismissal: dismissed.get(row.choreId) ? row.since : null,
      });
    }
    return result;
  }
}

type Thunks = readonly (() => Promise<unknown>)[];
type Results<T extends Thunks> = { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };

/** Runs queries together, or one after another when they share a connection. */
async function runAll<T extends Thunks>(parallel: boolean, thunks: T): Promise<Results<T>> {
  if (parallel) return (await Promise.all(thunks.map((thunk) => thunk()))) as Results<T>;
  const results: unknown[] = [];
  for (const thunk of thunks) results.push(await thunk());
  return results as Results<T>;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}
