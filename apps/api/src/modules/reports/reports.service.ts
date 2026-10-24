import { Injectable } from '@nestjs/common';
import type {
  HistoryReportDto,
  ISODate,
  ReportFilters,
  ReportSource,
  SplitReportDto,
  WorkloadItem,
  WorkloadReportDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { isoToDate, todayInZone } from '../../common/dates.js';
import { validationFailed } from '../../common/errors.js';
import { addDays, diffDays, projectOccurrences } from '../../engine/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import { minutesBetween } from '../time/time-rules.js';
import type { HistoryQueryDto, SplitQueryDto } from './dto/reports.dto.js';
import {
  buildHistory,
  buildSplit,
  filterFigures,
  type ProjectLabel,
  type WorkFigures,
} from './report-math.js';

const MAX_RANGE_DAYS = 366 * 3;

/**
 * What each person has done, what is coming up, and how the split compares
 * with the household's target. Totals are always added up from the records:
 * chore check-offs and project time entries, which never overlap. Reports use
 * who did the work, never who logged it.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly clock: Clock,
  ) {}

  async history(auth: AuthContext, query: HistoryQueryDto): Promise<HistoryReportDto> {
    assertRange(query.from, query.to);
    const filters = filtersOf(query, 'all');
    const groupBy = query.groupBy ?? 'area';
    const [figures, members, areas, tags, projects] = await Promise.all([
      this.loadFigures(auth, query.from, query.to, filters.source),
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.area.findMany({ where: { householdId: auth.householdId } }),
      this.prisma.tag.findMany({ where: { householdId: auth.householdId } }),
      this.loadProjects(auth.householdId),
    ]);
    const built = buildHistory(
      filterFigures(figures, filters, projects),
      members.map((m) => m.id),
      {
        groupBy,
        labels: {
          areas: new Map(areas.map((a) => [a.id, a.name])),
          tags: new Map(tags.map((t) => [t.id, t.name])),
          projects,
        },
        projectRoot: filters.projectIds.length === 1 ? (filters.projectIds[0] ?? null) : null,
        weekStart: query.weekStart ?? 1,
      },
      filters.memberIds.length > 0 ? new Set(filters.memberIds) : null,
    );
    return { from: query.from, to: query.to, groupBy, filters, ...built };
  }

  /** A fair share of housework: chores only, unless asked to count project time too. */
  async split(auth: AuthContext, query: SplitQueryDto): Promise<SplitReportDto> {
    assertRange(query.from, query.to);
    const filters = filtersOf(query, 'chores');
    const [figures, members, projects] = await Promise.all([
      this.loadFigures(auth, query.from, query.to, filters.source),
      this.prisma.member.findMany({
        where: { householdId: auth.householdId, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.loadProjects(auth.householdId),
    ]);
    return {
      from: query.from,
      to: query.to,
      source: filters.source,
      ...buildSplit(filterFigures(figures, filters, projects), members),
    };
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

  /** Every project with its parent, archived ones included: their time still counts. */
  private async loadProjects(householdId: string): Promise<Map<string, ProjectLabel>> {
    const rows = await this.prisma.project.findMany({
      where: { householdId },
      select: { id: true, name: true, parentProjectId: true },
    });
    return new Map(rows.map((p) => [p.id, { name: p.name, parentProjectId: p.parentProjectId }]));
  }

  /** Check-offs and project time in the period, as far as the source asks for them. */
  private async loadFigures(
    auth: AuthContext,
    from: ISODate,
    to: ISODate,
    source: ReportSource,
  ): Promise<WorkFigures[]> {
    const [chores, projects] = await Promise.all([
      source === 'projects' ? [] : this.loadCompletions(auth.householdId, from, to),
      source === 'chores' ? [] : this.loadTimeEntries(auth, from, to),
    ]);
    return [...chores, ...projects];
  }

  private async loadCompletions(
    householdId: string,
    from: ISODate,
    to: ISODate,
  ): Promise<WorkFigures[]> {
    const rows = await this.prisma.completion.findMany({
      where: { householdId, doneOn: { gte: isoToDate(from), lte: isoToDate(to) } },
      include: {
        participants: true,
        chore: {
          select: { name: true, areaId: true, projectId: true, tags: { select: { tagId: true } } },
        },
      },
    });
    return rows.map((row) => ({
      source: 'chore',
      date: row.doneOn.toISOString().slice(0, 10),
      itemKey: row.choreId,
      itemLabel: row.chore.name,
      areaId: row.chore.areaId,
      tagIds: row.chore.tags.map((t) => t.tagId),
      projectId: row.chore.projectId,
      estimatedMinutes: row.estimatedMinutes,
      actualMinutes: row.actualMinutes,
      participantIds: row.participants.map((p) => p.memberId),
    }));
  }

  /**
   * Project time that started on household-local dates in the period. A
   * running timer counts up to now. A step's own area and tags win over its
   * project's.
   */
  private async loadTimeEntries(
    auth: AuthContext,
    from: ISODate,
    to: ISODate,
  ): Promise<WorkFigures[]> {
    const now = this.clock.now();
    const listFields = { areaId: true, tags: { select: { tagId: true } } } as const;
    // A day either side covers every time zone; the exact local dates are checked below.
    const rows = await this.prisma.timeEntry.findMany({
      where: {
        householdId: auth.householdId,
        startedAt: { gte: isoToDate(addDays(from, -1)), lt: isoToDate(addDays(to, 2)) },
      },
      include: {
        step: { select: { name: true, ...listFields } },
        project: { select: { name: true, ...listFields } },
      },
    });
    return rows.flatMap((row): WorkFigures[] => {
      const date = todayInZone(auth.timezone, row.startedAt);
      if (date < from || date > to) return [];
      const stepTags = row.step?.tags.map((t) => t.tagId) ?? [];
      return [
        {
          source: 'project',
          date,
          itemKey: row.stepId ?? `project:${row.projectId}`,
          itemLabel: row.step ? `${row.project.name}: ${row.step.name}` : row.project.name,
          areaId: row.step?.areaId ?? row.project.areaId,
          tagIds: stepTags.length > 0 ? stepTags : row.project.tags.map((t) => t.tagId),
          projectId: row.projectId,
          estimatedMinutes: null,
          actualMinutes: Math.max(0, minutesBetween(row.startedAt, row.endedAt ?? now)),
          participantIds: [row.memberId],
        },
      ];
    });
  }
}

/** The filters a report was asked for, with the source defaulting as each report needs. */
function filtersOf(
  query: HistoryQueryDto | SplitQueryDto,
  defaultSource: ReportSource,
): ReportFilters {
  return {
    source: query.source ?? defaultSource,
    memberIds: 'members' in query ? (query.members ?? []) : [],
    areaIds: query.areas ?? [],
    tagIds: query.tags ?? [],
    projectIds: query.projects ?? [],
  };
}

function assertRange(from: ISODate, to: ISODate): void {
  if (to < from) throw validationFailed('"to" cannot be before "from"', 'to');
  if (diffDays(to, from) > MAX_RANGE_DAYS) {
    throw validationFailed('That period is too long', 'to');
  }
}
