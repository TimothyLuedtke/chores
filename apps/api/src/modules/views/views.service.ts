import { Injectable } from '@nestjs/common';
import {
  DEFAULT_CALENDAR_FILTERS,
  LIMITS,
  type AreaViewDto,
  type CalendarEntryDto,
  type CalendarFeedDto,
  type CalendarFilters,
  type CalendarStepDto,
  type ChoreDto,
  type ISODate,
  type TagViewDto,
  type TodayViewDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { dateToISO, isoToDate } from '../../common/dates.js';
import { validationFailed } from '../../common/errors.js';
import { addDays, diffDays, projectOccurrences } from '../../engine/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import { entryBase, filterCalendarEntries, filterCalendarSteps } from './calendar.js';
import type { CalendarFilterDto, CalendarQueryDto } from './dto/views.dto.js';

const MAX_CALENDAR_DAYS = 400;
const DUE_SOON_DAYS = 7;

const byDueThenName = (a: ChoreDto, b: ChoreDto) =>
  (a.state.effectiveDueOn ?? '9999').localeCompare(b.state.effectiveDueOn ?? '9999') ||
  a.name.localeCompare(b.name);

const isDueNow = (chore: ChoreDto) =>
  chore.state.status === 'DUE_TODAY' || chore.state.status === 'OVERDUE';

/** Read-only views over the household's chores. Nothing here writes, apart from the saved filter. */
@Injectable()
export class ViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly clock: Clock,
  ) {}

  /**
   * Chores due today or overdue for the caller, the ones open to anyone, and
   * the ones that fall to a member who does not sign in.
   */
  async today(auth: AuthContext): Promise<TodayViewDto> {
    const chores = (await this.chores.loadAll(auth)).filter(isDueNow);
    const nameOnly = new Set(
      (
        await this.prisma.member.findMany({
          where: { householdId: auth.householdId, isActive: true, userId: null },
          select: { id: true },
        })
      ).map((member) => member.id),
    );
    return {
      today: this.clock.today(auth.timezone),
      mine: chores.filter((c) => c.state.turnMemberId === auth.memberId).sort(byDueThenName),
      anyone: chores.filter((c) => c.state.turnMemberId === null).sort(byDueThenName),
      forOthers: chores
        .filter((c) => c.state.turnMemberId !== null && nameOnly.has(c.state.turnMemberId))
        .sort(byDueThenName),
    };
  }

  /**
   * Each area with its urgency level: the average urgency of its chores, each
   * capped at 1, with a count of overdue chores. Chores are most urgent first.
   */
  async areas(auth: AuthContext): Promise<AreaViewDto[]> {
    const [areas, chores] = await Promise.all([
      this.prisma.area.findMany({
        where: { householdId: auth.householdId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.chores.loadAll(auth),
    ]);
    const live = chores.filter((c) => c.state.status !== 'FINISHED');

    const build = (areaId: string | null): Omit<AreaViewDto, 'area'> => {
      const inArea = live
        .filter((c) => c.areaId === areaId)
        .sort(
          (a, b) =>
            (b.state.urgency ?? -1) - (a.state.urgency ?? -1) || a.name.localeCompare(b.name),
        );
      const urgencies = inArea
        .map((c) => c.state.urgency)
        .filter((u): u is number => u !== null)
        .map((u) => Math.min(1, u));
      return {
        urgency: urgencies.length
          ? Math.round((urgencies.reduce((sum, u) => sum + u, 0) / urgencies.length) * 1000) / 1000
          : null,
        overdueCount: inArea.filter((c) => c.state.status === 'OVERDUE').length,
        chores: inArea,
      };
    };

    const views: AreaViewDto[] = areas.map((area) => ({
      area: { id: area.id, name: area.name, sortOrder: area.sortOrder },
      ...build(area.id),
    }));
    const unassigned = build(null);
    if (unassigned.chores.length > 0) views.push({ area: null, ...unassigned });
    return views;
  }

  /** Chores due soon, grouped by tag. A chore with several tags appears under each. */
  async tags(auth: AuthContext, days = DUE_SOON_DAYS): Promise<TagViewDto[]> {
    const horizon = addDays(this.clock.today(auth.timezone), days);
    const [tags, chores] = await Promise.all([
      this.prisma.tag.findMany({
        where: { householdId: auth.householdId },
        orderBy: { name: 'asc' },
      }),
      this.chores.loadAll(auth),
    ]);
    const dueSoon = chores
      .filter((c) => c.state.effectiveDueOn !== null && c.state.effectiveDueOn <= horizon)
      .sort(byDueThenName);

    const views: TagViewDto[] = tags
      .map((tag) => ({
        tag: { id: tag.id, name: tag.name },
        chores: dueSoon.filter((c) => c.tagIds.includes(tag.id)),
      }))
      .filter((view) => view.chores.length > 0);
    const untagged = dueSoon.filter((c) => c.tagIds.length === 0);
    if (untagged.length > 0) views.push({ tag: null, chores: untagged });
    return views;
  }

  /** Chores with no due date, ready to check off whenever they get done. */
  async asNeeded(auth: AuthContext): Promise<ChoreDto[]> {
    return (await this.chores.loadAll(auth))
      .filter((c) => c.state.status === 'NO_DATE')
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // -------------------------------------------------------------------------
  // Calendar
  // -------------------------------------------------------------------------

  /** Everything on the calendar between two dates: due, completed, and projected. */
  async calendar(auth: AuthContext, query: CalendarQueryDto): Promise<CalendarFeedDto> {
    if (query.to < query.from) throw validationFailed('"to" cannot be before "from"', 'to');
    if (diffDays(query.to, query.from) > MAX_CALENDAR_DAYS) {
      throw validationFailed(`Ask for at most ${MAX_CALENDAR_DAYS} days at a time`, 'to');
    }
    const today = this.clock.today(auth.timezone);
    const filters = withDefaults(query);
    const entries: CalendarEntryDto[] = [];
    let truncated = false;

    // A chore the filters hide whatever its date needs no projecting.
    const hiddenFrequencies = new Set(filters.hideFrequencies);
    const areaIds = new Set(filters.areaIds);
    const tagIds = new Set(filters.tagIds);
    const projectIds = new Set(filters.projectIds);
    const couldShow = (chore: ChoreDto) =>
      !(chore.frequency && hiddenFrequencies.has(chore.frequency)) &&
      (areaIds.size === 0 || (chore.areaId !== null && areaIds.has(chore.areaId))) &&
      (projectIds.size === 0 || (chore.projectId !== null && projectIds.has(chore.projectId))) &&
      (tagIds.size === 0 || chore.tagIds.some((id) => tagIds.has(id))) &&
      (filters.minMinutes === null || (chore.estimatedMinutes ?? 0) >= filters.minMinutes);

    // History includes archived chores: they were still done.
    const loaded = await this.chores.loadAllWithFacts(auth, {
      includeArchived: filters.showCompleted,
    });
    for (const { chore, facts } of loaded) {
      const { state } = chore;
      if (chore.archivedAt !== null || state.effectiveDueOn === null) continue;
      const base = entryBase(chore);

      if (state.effectiveDueOn >= query.from && state.effectiveDueOn <= query.to) {
        entries.push({
          ...base,
          kind: 'DUE',
          date: state.effectiveDueOn,
          memberIds: state.turnMemberId ? [state.turnMemberId] : [],
          status: state.status,
          completionId: null,
        });
      }
      if (filters.showProjected && couldShow(chore)) {
        // One request returns a bounded amount, however many chores there are.
        const room = LIMITS.calendarEntries - entries.length;
        if (room <= 0) {
          truncated = true;
          continue;
        }
        const projections = projectOccurrences(
          facts.input,
          facts.state,
          query.to,
          Math.min(400, room),
        );
        for (const projected of projections) {
          if (projected.effectiveDueOn < query.from) continue;
          entries.push({
            ...base,
            kind: 'PROJECTED',
            date: projected.effectiveDueOn,
            memberIds: projected.turnMemberId ? [projected.turnMemberId] : [],
            status: null,
            completionId: null,
          });
        }
      }
    }

    if (filters.showCompleted) {
      const choreById = new Map(loaded.map((entry) => [entry.chore.id, entry.chore]));
      const completions = await this.prisma.completion.findMany({
        where: {
          householdId: auth.householdId,
          doneOn: { gte: isoToDate(query.from), lte: isoToDate(query.to) },
        },
        include: { participants: true },
        orderBy: [{ doneOn: 'asc' }, { createdAt: 'asc' }],
      });
      for (const completion of completions) {
        const chore = choreById.get(completion.choreId);
        if (!chore) continue;
        entries.push({
          ...entryBase(chore),
          estimatedMinutes: completion.actualMinutes ?? completion.estimatedMinutes,
          kind: 'COMPLETED',
          date: dateToISO(completion.doneOn),
          memberIds: completion.participants.map((p) => p.memberId).sort(),
          status: null,
          completionId: completion.id,
        });
      }
    }

    const filtered = filterCalendarEntries(filters.source === 'projects' ? [] : entries, filters, {
      today,
      callerMemberId: auth.memberId,
    });
    const steps =
      filters.source === 'chores' ? [] : await this.calendarSteps(auth, query, filters, today);
    filtered.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.choreName.localeCompare(b.choreName),
    );
    return { from: query.from, to: query.to, today, entries: filtered, steps, truncated };
  }

  /**
   * Project steps planned for days in the range, from projects that are not
   * archived or templates. A done project's unfinished steps are left out:
   * the project is over.
   */
  private async calendarSteps(
    auth: AuthContext,
    query: CalendarQueryDto,
    filters: CalendarFilters,
    today: ISODate,
  ): Promise<CalendarStepDto[]> {
    const [rows, tree] = await Promise.all([
      this.prisma.projectStep.findMany({
        where: {
          plannedOn: { gte: isoToDate(query.from), lte: isoToDate(query.to) },
          project: { householdId: auth.householdId, archivedAt: null, isTemplate: false },
        },
        include: {
          tags: { select: { tagId: true } },
          members: { select: { memberId: true } },
          project: {
            select: { name: true, areaId: true, status: true, tags: { select: { tagId: true } } },
          },
        },
        orderBy: [{ plannedOn: 'asc' }, { project: { name: 'asc' } }, { position: 'asc' }],
        take: LIMITS.calendarEntries,
      }),
      this.prisma.project.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, parentProjectId: true },
      }),
    ]);
    const parentOf = new Map(tree.map((p) => [p.id, p.parentProjectId]));
    const ancestorsOf = (projectId: string) => {
      const found: string[] = [];
      for (let at = parentOf.get(projectId); at && !found.includes(at); at = parentOf.get(at)) {
        found.push(at);
      }
      return found;
    };
    const steps: CalendarStepDto[] = rows
      .filter((row) => row.doneAt !== null || row.project.status !== 'DONE')
      .flatMap((row) =>
        row.plannedOn
          ? [
              {
                stepId: row.id,
                stepName: row.name,
                projectId: row.projectId,
                projectName: row.project.name,
                date: dateToISO(row.plannedOn),
                done: row.doneAt !== null,
                memberIds: row.members.map((m) => m.memberId).sort(),
                areaId: row.areaId ?? row.project.areaId,
                tagIds: row.tags.length
                  ? row.tags.map((t) => t.tagId)
                  : row.project.tags.map((t) => t.tagId),
                estimatedMinutes: row.estimatedMinutes,
              },
            ]
          : [],
      );
    return filterCalendarSteps(steps, filters, {
      today,
      callerMemberId: auth.memberId,
      ancestorsOf,
    });
  }

  /** The caller's saved calendar filters, or the defaults if they have none. */
  async getCalendarFilter(auth: AuthContext): Promise<CalendarFilters> {
    const saved = await this.prisma.calendarFilter.findUnique({
      where: { memberId: auth.memberId },
    });
    return withDefaults((saved?.filters ?? {}) as Partial<CalendarFilters>);
  }

  async saveCalendarFilter(auth: AuthContext, dto: CalendarFilterDto): Promise<CalendarFilters> {
    const filters = withDefaults(dto);
    await this.prisma.calendarFilter.upsert({
      where: { memberId: auth.memberId },
      create: { memberId: auth.memberId, filters: { ...filters } },
      update: { filters: { ...filters } },
    });
    return filters;
  }
}

const KIND_ORDER = { COMPLETED: 0, DUE: 1, PROJECTED: 2 } as const;

/** Fills in the default for every filter that was not sent. */
function withDefaults(partial: Partial<CalendarFilters>): CalendarFilters {
  const d = DEFAULT_CALENDAR_FILTERS;
  return {
    source: partial.source ?? d.source,
    whose: partial.whose ?? d.whose,
    showCompleted: partial.showCompleted ?? d.showCompleted,
    showProjected: partial.showProjected ?? d.showProjected,
    hideFrequencies: partial.hideFrequencies ?? [...d.hideFrequencies],
    timeframe: partial.timeframe ?? d.timeframe,
    areaIds: partial.areaIds ?? [],
    tagIds: partial.tagIds ?? [],
    projectIds: partial.projectIds ?? [],
    minMinutes: partial.minMinutes ?? null,
  };
}
