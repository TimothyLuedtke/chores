import { Injectable } from '@nestjs/common';
import type {
  HistoryReportDto,
  ISODate,
  ReportGroup,
  SplitReportDto,
  WorkloadItem,
  WorkloadReportDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { isoToDate } from '../../common/dates.js';
import { validationFailed } from '../../common/errors.js';
import { addDays, diffDays, projectOccurrences } from '../../engine/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import { buildHistory, buildSplit, type CompletionFigures } from './report-math.js';

const MAX_RANGE_DAYS = 366 * 3;

/**
 * What each person has done, what is coming up, and how the split compares
 * with the household's target. Totals are always added up from completions.
 * Reports use who did the chore, never who logged it.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly clock: Clock,
  ) {}

  async history(
    auth: AuthContext,
    from: ISODate,
    to: ISODate,
    groupBy: ReportGroup = 'area',
  ): Promise<HistoryReportDto> {
    assertRange(from, to);
    const [completions, members, areas, tags] = await Promise.all([
      this.loadCompletions(auth.householdId, from, to),
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.area.findMany({ where: { householdId: auth.householdId } }),
      this.prisma.tag.findMany({ where: { householdId: auth.householdId } }),
    ]);
    return {
      from,
      to,
      groupBy,
      members: buildHistory(
        completions,
        members.map((m) => m.id),
        groupBy,
        {
          areas: new Map(areas.map((a) => [a.id, a.name])),
          tags: new Map(tags.map((t) => [t.id, t.name])),
        },
      ),
    };
  }

  async split(auth: AuthContext, from: ISODate, to: ISODate): Promise<SplitReportDto> {
    assertRange(from, to);
    const [completions, members] = await Promise.all([
      this.loadCompletions(auth.householdId, from, to),
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return { from, to, ...buildSplit(completions, members) };
  }

  /**
   * Each person's upcoming chores for the next 7 or 30 days, with total
   * estimated minutes. Overdue chores count, because they still need doing.
   * Chores open to anyone are listed separately.
   */
  async workload(auth: AuthContext, days = 7): Promise<WorkloadReportDto> {
    const today = this.clock.today(auth.timezone);
    const to = addDays(today, days - 1);
    const [loaded, members] = await Promise.all([
      this.chores.loadAllWithFacts(auth),
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const perMember = new Map<string, WorkloadItem[]>(members.map((m) => [m.id, []]));
    const anyone: WorkloadItem[] = [];
    const place = (memberId: string | null, item: WorkloadItem) => {
      if (memberId === null) anyone.push(item);
      else if (perMember.has(memberId)) perMember.get(memberId)?.push(item);
    };

    for (const { chore, facts } of loaded) {
      const { state } = chore;
      if (state.effectiveDueOn === null || state.effectiveDueOn > to) continue;
      const base = {
        choreId: chore.id,
        choreName: chore.name,
        estimatedMinutes: chore.estimatedMinutes,
      };
      place(state.turnMemberId, {
        ...base,
        date: state.effectiveDueOn,
        overdue: state.status === 'OVERDUE',
      });
      for (const projected of projectOccurrences(facts.input, facts.state, to)) {
        place(projected.turnMemberId, { ...base, date: projected.effectiveDueOn, overdue: false });
      }
    }

    const summarise = (items: WorkloadItem[]) => {
      const sorted = [...items].sort(
        (a, b) => a.date.localeCompare(b.date) || a.choreName.localeCompare(b.choreName),
      );
      return {
        count: sorted.length,
        totalMinutes: sorted.reduce((sum, item) => sum + (item.estimatedMinutes ?? 0), 0),
        items: sorted,
      };
    };

    return {
      from: today,
      to,
      days,
      members: members.map((m) => ({ memberId: m.id, ...summarise(perMember.get(m.id) ?? []) })),
      anyone: summarise(anyone),
    };
  }

  private async loadCompletions(
    householdId: string,
    from: ISODate,
    to: ISODate,
  ): Promise<CompletionFigures[]> {
    const rows = await this.prisma.completion.findMany({
      where: { householdId, doneOn: { gte: isoToDate(from), lte: isoToDate(to) } },
      include: {
        participants: true,
        chore: { select: { name: true, areaId: true, tags: { select: { tagId: true } } } },
      },
    });
    return rows.map((row) => ({
      choreId: row.choreId,
      choreName: row.chore.name,
      areaId: row.chore.areaId,
      tagIds: row.chore.tags.map((t) => t.tagId),
      estimatedMinutes: row.estimatedMinutes,
      actualMinutes: row.actualMinutes,
      participantIds: row.participants.map((p) => p.memberId),
    }));
  }
}

function assertRange(from: ISODate, to: ISODate): void {
  if (to < from) throw validationFailed('"to" cannot be before "from"', 'to');
  if (diffDays(to, from) > MAX_RANGE_DAYS) {
    throw validationFailed('That period is too long', 'to');
  }
}
