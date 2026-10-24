import { Injectable } from '@nestjs/common';
import {
  LIMITS,
  defaultOnCalendar,
  type ChoreDetailDto,
  type ChoreDto,
  type ChoreSort,
  type SubtaskDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { dateToISO, isoToDate } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService, type Db, type Tx } from '../../prisma/prisma.service.js';
import { ChoreStateService, type ChoreFacts } from '../chore-state/chore-state.service.js';
import { normaliseChoreShape, type ChoreShape } from './chore-rules.js';
import type {
  ChoreListQueryDto,
  CreateChoreDto,
  RotationDto,
  SubtaskInputDto,
  UpdateChoreDto,
  UpdateSubtaskDto,
} from './dto/chores.dto.js';
import {
  CHORE_INCLUDE,
  COMPLETION_INCLUDE,
  toChoreDto,
  toCompletionDto,
  toSubtaskDto,
  type ChoreRow,
} from './mappers.js';

const RECENT_COMPLETIONS = 10;

@Injectable()
export class ChoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly state: ChoreStateService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  /**
   * Every chore in the household with its derived state and the engine input
   * behind it. The calendar and reports use the input to project ahead.
   */
  async loadAllWithFacts(
    auth: Pick<AuthContext, 'householdId' | 'timezone'>,
    options: { includeArchived?: boolean; withSuggestions?: boolean; today?: string } = {},
  ): Promise<{ chore: ChoreDto; facts: ChoreFacts }[]> {
    const rows = await this.prisma.chore.findMany({
      where: {
        householdId: auth.householdId,
        ...(options.includeArchived ? {} : { archivedAt: null }),
      },
      include: CHORE_INCLUDE,
    });
    const factsById = await this.state.forChores(auth.householdId, auth.timezone, rows, {
      withSuggestions: options.withSuggestions,
      today: options.today,
    });
    return rows.map((row) => {
      const facts = factsById.get(row.id) as ChoreFacts;
      return { chore: toChoreDto(row, facts.state), facts };
    });
  }

  /** Every chore in the household with its derived state. Shared by the views. */
  async loadAll(
    auth: Pick<AuthContext, 'householdId' | 'timezone'>,
    options: { includeArchived?: boolean; withSuggestions?: boolean } = {},
  ): Promise<ChoreDto[]> {
    return (await this.loadAllWithFacts(auth, options)).map((entry) => entry.chore);
  }

  async list(auth: AuthContext, query: ChoreListQueryDto): Promise<ChoreDto[]> {
    let chores = await this.loadAll(auth, {
      includeArchived: query.archived === true,
      withSuggestions: true,
    });

    if (query.archived === true) chores = chores.filter((c) => c.archivedAt !== null);
    if (query.areaId) chores = chores.filter((c) => c.areaId === query.areaId);
    if (query.projectId) chores = chores.filter((c) => c.projectId === query.projectId);
    if (query.tagId) chores = chores.filter((c) => c.tagIds.includes(query.tagId as string));
    if (query.repeatKind) chores = chores.filter((c) => c.repeatKind === query.repeatKind);
    if (query.status) chores = chores.filter((c) => c.state.status === query.status);
    if (query.assignee === 'anyone') {
      chores = chores.filter((c) => c.assignmentKind === 'ANYONE');
    } else if (query.assignee) {
      const memberId = query.assignee === 'me' ? auth.memberId : query.assignee;
      chores = chores.filter((c) => c.state.turnMemberId === memberId);
    }

    const sort = query.sort ?? 'due';
    const lookups: SortLookups = {};
    if (sort === 'person') {
      const members = await this.prisma.member.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, displayName: true },
      });
      lookups.memberNames = new Map(members.map((m) => [m.id, m.displayName.toLowerCase()]));
    }
    if (sort === 'area') {
      const areas = await this.prisma.area.findMany({
        where: { householdId: auth.householdId },
        select: { id: true, sortOrder: true },
      });
      lookups.areaOrder = new Map(areas.map((a) => [a.id, a.sortOrder]));
    }
    return sortChores(chores, sort, query.order ?? 'asc', lookups);
  }

  async get(auth: AuthContext, id: string): Promise<ChoreDetailDto> {
    const row = await this.findRow(this.prisma, auth.householdId, id);
    return this.toDetail(auth, row);
  }

  private async toDetail(auth: AuthContext, row: ChoreRow): Promise<ChoreDetailDto> {
    const [facts, subtasks, completions] = await Promise.all([
      this.state.forChore(auth.householdId, auth.timezone, row, { withSuggestions: true }),
      this.prisma.subtask.findMany({
        where: { choreId: row.id },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.completion.findMany({
        where: { choreId: row.id, householdId: auth.householdId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_COMPLETIONS,
        include: COMPLETION_INCLUDE,
      }),
    ]);
    return {
      ...toChoreDto(row, facts.state),
      subtasks: subtasks.map(toSubtaskDto),
      recentCompletions: completions.map(toCompletionDto),
    };
  }

  /** One chore as a DTO. Used by other modules after they change its history. */
  async getDto(auth: Pick<AuthContext, 'householdId' | 'timezone'>, id: string): Promise<ChoreDto> {
    const row = await this.findRow(this.prisma, auth.householdId, id);
    const facts = await this.state.forChore(auth.householdId, auth.timezone, row, {
      withSuggestions: true,
    });
    return toChoreDto(row, facts.state);
  }

  /** Looks a chore up by ID inside the household. A miss is "not found". */
  async findRow(db: Db, householdId: string, id: string): Promise<ChoreRow> {
    const row = await db.chore.findFirst({ where: { id, householdId }, include: CHORE_INCLUDE });
    if (!row) throw notFound('Chore');
    return row;
  }

  // -------------------------------------------------------------------------
  // Writing
  // -------------------------------------------------------------------------

  async create(auth: AuthContext, dto: CreateChoreDto): Promise<ChoreDetailDto> {
    const shape = normaliseChoreShape({ ...dto, rotationMemberIds: dto.rotationMemberIds ?? [] });
    const householdId = auth.householdId;
    const now = this.clock.now();

    const row = await this.prisma.$transaction(async (tx) => {
      await assertRoomForChores(tx, householdId, 1);
      await this.assertReferences(tx, householdId, {
        areaId: dto.areaId,
        projectId: dto.projectId,
        tagIds: dto.tagIds,
        memberIds: memberIdsOf(shape),
      });
      const chore = await tx.chore.create({
        data: {
          householdId,
          name: dto.name,
          notes: dto.notes ?? null,
          estimatedMinutes: dto.estimatedMinutes ?? null,
          areaId: dto.areaId ?? null,
          projectId: dto.projectId ?? null,
          onCalendar: dto.onCalendar ?? defaultOnCalendar(shape),
          createdAt: now,
          ...shapeColumns(shape),
          tags: { create: (dto.tagIds ?? []).map((tagId) => ({ tagId })) },
          rotation: {
            create: (shape.rotationMemberIds ?? []).map((memberId, position) => ({
              memberId,
              position,
              addedAt: now,
            })),
          },
          subtasks: {
            create: (dto.subtasks ?? []).map((subtask, position) => ({
              name: subtask.name,
              notes: subtask.notes ?? null,
              estimatedMinutes: subtask.estimatedMinutes ?? null,
              position,
            })),
          },
        },
      });
      return this.findRow(tx, householdId, chore.id);
    });

    this.events.emit(householdId, 'chore', row.id, 'created');
    return this.toDetail(auth, row);
  }

  async update(auth: AuthContext, id: string, dto: UpdateChoreDto): Promise<ChoreDetailDto> {
    const householdId = auth.householdId;
    const now = this.clock.now();

    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await this.findRow(tx, householdId, id);
      // Restoring an archived chore counts against the limit like a new one.
      if (dto.archived === false && existing.archivedAt !== null) {
        await assertRoomForChores(tx, householdId, 1);
      }

      // Check the chore as it will be after the change, not just the fields sent.
      const merged = {
        startDate: dto.startDate ?? dateToISO(existing.startDate),
        repeatKind: dto.repeatKind ?? existing.repeatKind,
        intervalCount: pick(dto.intervalCount, existing.intervalCount),
        intervalUnit: pick(dto.intervalUnit, existing.intervalUnit),
        recurrenceBasis: pick(dto.recurrenceBasis, existing.recurrenceBasis),
        weekdays: dto.weekdays ?? existing.weekdays,
        dayOfMonth: pick(dto.dayOfMonth, existing.dayOfMonth),
        nthWeek: pick(dto.nthWeek, existing.nthWeek),
        nthWeekday: pick(dto.nthWeekday, existing.nthWeekday),
        months: dto.months ?? existing.months,
        assignmentKind: dto.assignmentKind ?? existing.assignmentKind,
        ownerMemberId: pick(dto.ownerMemberId, existing.ownerMemberId),
        rotationRule: pick(dto.rotationRule, existing.rotationRule),
        rotationMemberIds: dto.rotationMemberIds ?? null,
      };
      const shape = normaliseChoreShape(merged);

      if (shape.assignmentKind === 'ROTATING' && shape.rotationMemberIds === null) {
        if (existing.rotation.length === 0) {
          throw validationFailed('Choose who takes turns', 'rotationMemberIds');
        }
        // The stored order stands, and its first member goes first.
        shape.ownerMemberId = (existing.rotation[0] as { memberId: string }).memberId;
      }

      await this.assertReferences(tx, householdId, {
        areaId: dto.areaId,
        projectId: dto.projectId,
        tagIds: dto.tagIds,
        memberIds: memberIdsOf(shape),
      });

      await tx.chore.update({
        where: { id: existing.id },
        data: {
          name: dto.name,
          notes: dto.notes,
          estimatedMinutes: dto.estimatedMinutes,
          areaId: dto.areaId,
          projectId: dto.projectId,
          onCalendar: dto.onCalendar,
          ...(dto.archived === undefined ? {} : { archivedAt: dto.archived ? now : null }),
          ...shapeColumns(shape),
        },
      });

      if (dto.tagIds) {
        await tx.choreTag.deleteMany({ where: { choreId: existing.id } });
        await tx.choreTag.createMany({
          data: dto.tagIds.map((tagId) => ({ choreId: existing.id, tagId })),
        });
      }
      if (shape.rotationMemberIds !== null) {
        await this.replaceRotation(tx, existing.id, shape.rotationMemberIds, now);
      }
      return this.findRow(tx, householdId, existing.id);
    });

    this.events.emit(householdId, 'chore', row.id, 'updated');
    return this.toDetail(auth, row);
  }

  /** Chores are archived, not deleted, so history and reports survive. */
  async archive(auth: AuthContext, id: string): Promise<void> {
    await this.findRow(this.prisma, auth.householdId, id);
    await this.prisma.chore.update({ where: { id }, data: { archivedAt: this.clock.now() } });
    this.events.emit(auth.householdId, 'chore', id, 'deleted');
  }

  /** Replaces the rotation: members in order, and the rule. Makes the chore rotating. */
  async setRotation(auth: AuthContext, id: string, dto: RotationDto): Promise<ChoreDetailDto> {
    return this.update(auth, id, {
      assignmentKind: 'ROTATING',
      rotationRule: dto.rule,
      rotationMemberIds: dto.memberIds,
    } as UpdateChoreDto);
  }

  /**
   * Swaps the rotation list. Members who stay keep the date they joined, so a
   * fewest-done rotation's fair-start window only moves when someone new joins.
   */
  private async replaceRotation(
    tx: Tx,
    choreId: string,
    memberIds: string[],
    now: Date,
  ): Promise<void> {
    const existing = await tx.choreRotationMember.findMany({ where: { choreId } });
    const addedAt = new Map(existing.map((r) => [r.memberId, r.addedAt]));
    await tx.choreRotationMember.deleteMany({ where: { choreId } });
    await tx.choreRotationMember.createMany({
      data: memberIds.map((memberId, position) => ({
        choreId,
        memberId,
        position,
        addedAt: addedAt.get(memberId) ?? now,
      })),
    });
  }

  /**
   * Everything a chore names must belong to the chore's household: its area,
   * project, tags, owner, and rotation members. Members must also be active.
   */
  private async assertReferences(
    tx: Tx,
    householdId: string,
    refs: {
      areaId?: string | null;
      projectId?: string | null;
      tagIds?: string[];
      memberIds: string[];
    },
  ): Promise<void> {
    if (refs.areaId) {
      const area = await tx.area.findFirst({ where: { id: refs.areaId, householdId } });
      if (!area) throw notFound('Area');
    }
    if (refs.projectId) {
      // A chore belongs to real work, never to a template.
      const project = await tx.project.findFirst({
        where: { id: refs.projectId, householdId, isTemplate: false },
      });
      if (!project) throw notFound('Project');
    }
    if (refs.tagIds?.length) {
      const count = await tx.tag.count({ where: { id: { in: refs.tagIds }, householdId } });
      if (count !== new Set(refs.tagIds).size) throw notFound('Tag');
    }
    if (refs.memberIds.length) {
      const unique = [...new Set(refs.memberIds)];
      const count = await tx.member.count({
        where: { id: { in: unique }, householdId, isActive: true },
      });
      if (count !== unique.length) throw notFound('Member');
    }
  }

  // -------------------------------------------------------------------------
  // Subtasks
  // -------------------------------------------------------------------------

  async addSubtask(auth: AuthContext, choreId: string, dto: SubtaskInputDto): Promise<SubtaskDto> {
    await this.findRow(this.prisma, auth.householdId, choreId);
    if ((await this.prisma.subtask.count({ where: { choreId } })) >= LIMITS.subtasksPerChore) {
      throw conflict(`A chore can have ${LIMITS.subtasksPerChore} parts.`);
    }
    const last = await this.prisma.subtask.findFirst({
      where: { choreId },
      orderBy: { position: 'desc' },
    });
    const subtask = await this.prisma.subtask.create({
      data: {
        choreId,
        name: dto.name,
        notes: dto.notes ?? null,
        estimatedMinutes: dto.estimatedMinutes ?? null,
        position: (last?.position ?? -1) + 1,
      },
    });
    this.events.emit(auth.householdId, 'subtask', choreId, 'created');
    return toSubtaskDto(subtask);
  }

  async updateSubtask(auth: AuthContext, id: string, dto: UpdateSubtaskDto): Promise<SubtaskDto> {
    const existing = await this.findSubtask(auth.householdId, id);
    const subtask = await this.prisma.subtask.update({
      where: { id: existing.id },
      data: { name: dto.name, notes: dto.notes, estimatedMinutes: dto.estimatedMinutes },
    });
    this.events.emit(auth.householdId, 'subtask', subtask.choreId, 'updated');
    return toSubtaskDto(subtask);
  }

  async deleteSubtask(auth: AuthContext, id: string): Promise<void> {
    const existing = await this.findSubtask(auth.householdId, id);
    await this.prisma.subtask.delete({ where: { id: existing.id } });
    this.events.emit(auth.householdId, 'subtask', existing.choreId, 'deleted');
  }

  async reorderSubtasks(
    auth: AuthContext,
    choreId: string,
    subtaskIds: string[],
  ): Promise<SubtaskDto[]> {
    await this.findRow(this.prisma, auth.householdId, choreId);
    const subtasks = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.subtask.findMany({ where: { choreId } });
      const known = new Set(existing.map((s) => s.id));
      if (subtaskIds.length !== known.size || subtaskIds.some((id) => !known.has(id))) {
        throw validationFailed('List every subtask of this chore exactly once', 'subtaskIds');
      }
      for (const [position, id] of subtaskIds.entries()) {
        await tx.subtask.update({ where: { id }, data: { position } });
      }
      return tx.subtask.findMany({ where: { choreId }, orderBy: { position: 'asc' } });
    });
    this.events.emit(auth.householdId, 'subtask', choreId, 'updated');
    return subtasks.map(toSubtaskDto);
  }

  async setTick(auth: AuthContext, id: string, ticked: boolean): Promise<SubtaskDto> {
    const existing = await this.findSubtask(auth.householdId, id);
    const subtask = await this.prisma.subtask.update({
      where: { id: existing.id },
      data: ticked
        ? { tickedAt: this.clock.now(), tickedByMemberId: auth.memberId }
        : { tickedAt: null, tickedByMemberId: null },
    });
    this.events.emit(auth.householdId, 'subtask', subtask.choreId, 'updated');
    return toSubtaskDto(subtask);
  }

  /** A subtask is reached through its chore, with the chore's household in the filter. */
  private async findSubtask(householdId: string, id: string) {
    const subtask = await this.prisma.subtask.findFirst({
      where: { id, chore: { householdId } },
    });
    if (!subtask) throw notFound('Subtask');
    return subtask;
  }
}

/** `undefined` means "not sent, keep the stored value". `null` clears it. */
function pick<T>(sent: T | null | undefined, stored: T | null): T | null {
  return sent === undefined ? stored : sent;
}

function memberIdsOf(shape: ChoreShape): string[] {
  const ids = [...(shape.rotationMemberIds ?? [])];
  if (shape.ownerMemberId) ids.push(shape.ownerMemberId);
  return ids;
}

/** The checked shape as database columns, minus the rotation list. */
function shapeColumns(shape: ChoreShape) {
  return {
    startDate: isoToDate(shape.startDate),
    repeatKind: shape.repeatKind,
    intervalCount: shape.intervalCount,
    intervalUnit: shape.intervalUnit,
    recurrenceBasis: shape.recurrenceBasis,
    weekdays: shape.weekdays,
    dayOfMonth: shape.dayOfMonth,
    nthWeek: shape.nthWeek,
    nthWeekday: shape.nthWeekday,
    months: shape.months,
    assignmentKind: shape.assignmentKind,
    ownerMemberId: shape.ownerMemberId,
    rotationRule: shape.rotationRule,
  };
}

const STATUS_RANK: Record<ChoreDto['state']['status'], number> = {
  OVERDUE: 0,
  DUE_TODAY: 1,
  UPCOMING: 2,
  PAUSED: 3,
  NO_DATE: 4,
  FINISHED: 5,
};

export interface SortLookups {
  /** Member ID to lower-case display name, for sorting by person. */
  memberNames?: Map<string, string>;
  /** Area ID to its position, for sorting by area. */
  areaOrder?: Map<string, number>;
}

/** Sorts chores. Chores without the sorted value go last, whichever the direction. */
export function sortChores(
  chores: ChoreDto[],
  sort: ChoreSort,
  order: 'asc' | 'desc',
  lookups: SortLookups = {},
): ChoreDto[] {
  const direction = order === 'desc' ? -1 : 1;
  const byName = (a: ChoreDto, b: ChoreDto) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

  const keyed = <T extends string | number>(key: (c: ChoreDto) => T | null) =>
    [...chores].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka === null && kb === null) return byName(a, b);
      if (ka === null) return 1;
      if (kb === null) return -1;
      if (ka < kb) return -1 * direction;
      if (ka > kb) return 1 * direction;
      return byName(a, b);
    });

  switch (sort) {
    case 'due':
      return keyed((c) => c.state.effectiveDueOn);
    case 'urgency':
      // Most urgent first reads as "ascending", so the natural order is reversed.
      return keyed((c) => (c.state.urgency === null ? null : -c.state.urgency));
    case 'person':
      return keyed((c) =>
        c.state.turnMemberId
          ? (lookups.memberNames?.get(c.state.turnMemberId) ?? c.state.turnMemberId)
          : null,
      );
    case 'area':
      return keyed((c) => (c.areaId ? (lookups.areaOrder?.get(c.areaId) ?? 0) : null));
    case 'minutes':
      return keyed((c) => c.estimatedMinutes);
    case 'lastDone':
      return keyed((c) => c.state.lastDoneOn);
    case 'name':
      return [...chores].sort((a, b) => byName(a, b) * direction);
    default:
      return [...chores].sort(
        (a, b) => STATUS_RANK[a.state.status] - STATUS_RANK[b.state.status] || byName(a, b),
      );
  }
}

/** Refuses new chores once the household holds as many as it may. Archived chores do not count. */
export async function assertRoomForChores(
  db: Db,
  householdId: string,
  adding: number,
): Promise<void> {
  const current = await db.chore.count({ where: { householdId, archivedAt: null } });
  if (current + adding > LIMITS.chores) {
    throw conflict(
      `A household can have ${LIMITS.chores} chores. Archive some you no longer need, then try again.`,
    );
  }
}
