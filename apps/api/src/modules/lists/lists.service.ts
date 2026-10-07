import { Injectable } from '@nestjs/common';
import {
  LIMITS,
  defaultOnCalendar,
  type AreaDto,
  type CadencePresetDto as CadencePresetView,
  type ProjectDto,
  type StarterChoreDto,
  type TagDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { isoToDate } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import type { Area, CadencePreset, Project, Tag } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { assertRoomForChores } from '../chores/chores.service.js';
import type {
  CadencePresetDto,
  ImportStarterChoresDto,
  UpdateAreaDto,
  UpdateCadencePresetDto,
  UpdateProjectDto,
} from './dto/lists.dto.js';
import { STARTER_CHORES } from './starter-chores.js';

const toArea = (a: Area): AreaDto => ({ id: a.id, name: a.name, sortOrder: a.sortOrder });
const toTag = (t: Tag): TagDto => ({ id: t.id, name: t.name });
const toPreset = (p: CadencePreset): CadencePresetView => ({
  id: p.id,
  name: p.name,
  intervalCount: p.intervalCount,
  intervalUnit: p.intervalUnit,
});
const toProject = (p: Project): ProjectDto => ({
  id: p.id,
  name: p.name,
  archivedAt: p.archivedAt?.toISOString() ?? null,
});

/**
 * Areas, tags, interval presets, and projects: the choices offered in the
 * chore form. Every lookup by ID also filters on the household, so a record
 * in another household is simply not found.
 */
@Injectable()
export class ListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  // -- Areas ----------------------------------------------------------------

  async listAreas(householdId: string): Promise<AreaDto[]> {
    const areas = await this.prisma.area.findMany({
      where: { householdId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return areas.map(toArea);
  }

  async createArea(householdId: string, name: string): Promise<AreaDto> {
    await this.assertRoom('areas', await this.prisma.area.count({ where: { householdId } }));
    const last = await this.prisma.area.findFirst({
      where: { householdId },
      orderBy: { sortOrder: 'desc' },
    });
    const area = await this.prisma.area.create({
      data: { householdId, name, sortOrder: (last?.sortOrder ?? -1) + 1 },
    });
    this.events.emit(householdId, 'list', area.id, 'created');
    return toArea(area);
  }

  async updateArea(householdId: string, id: string, dto: UpdateAreaDto): Promise<AreaDto> {
    await this.findOrThrow('area', householdId, id);
    const area = await this.prisma.area.update({
      where: { id },
      data: { name: dto.name, sortOrder: dto.sortOrder },
    });
    this.events.emit(householdId, 'list', id, 'updated');
    return toArea(area);
  }

  /** Chores in the area keep existing and simply lose their area. */
  async deleteArea(householdId: string, id: string): Promise<void> {
    await this.findOrThrow('area', householdId, id);
    await this.prisma.area.delete({ where: { id } });
    this.events.emit(householdId, 'list', id, 'deleted');
  }

  // -- Tags -----------------------------------------------------------------

  async listTags(householdId: string): Promise<TagDto[]> {
    const tags = await this.prisma.tag.findMany({
      where: { householdId },
      orderBy: { name: 'asc' },
    });
    return tags.map(toTag);
  }

  async createTag(householdId: string, name: string): Promise<TagDto> {
    await this.assertRoom('tags', await this.prisma.tag.count({ where: { householdId } }));
    const tag = await this.prisma.tag.create({ data: { householdId, name } });
    this.events.emit(householdId, 'list', tag.id, 'created');
    return toTag(tag);
  }

  async updateTag(householdId: string, id: string, name: string): Promise<TagDto> {
    await this.findOrThrow('tag', householdId, id);
    const tag = await this.prisma.tag.update({ where: { id }, data: { name } });
    this.events.emit(householdId, 'list', id, 'updated');
    return toTag(tag);
  }

  async deleteTag(householdId: string, id: string): Promise<void> {
    await this.findOrThrow('tag', householdId, id);
    await this.prisma.tag.delete({ where: { id } });
    this.events.emit(householdId, 'list', id, 'deleted');
  }

  // -- Interval presets -----------------------------------------------------

  async listPresets(householdId: string): Promise<CadencePresetView[]> {
    const presets = await this.prisma.cadencePreset.findMany({ where: { householdId } });
    const unitDays = { DAY: 1, WEEK: 7, MONTH: 30.4375, YEAR: 365.25 } as const;
    return presets
      .map(toPreset)
      .sort(
        (a, b) =>
          a.intervalCount * unitDays[a.intervalUnit] - b.intervalCount * unitDays[b.intervalUnit] ||
          a.name.localeCompare(b.name),
      );
  }

  async createPreset(householdId: string, dto: CadencePresetDto): Promise<CadencePresetView> {
    await this.assertRoom(
      'presets',
      await this.prisma.cadencePreset.count({ where: { householdId } }),
    );
    const preset = await this.prisma.cadencePreset.create({
      data: {
        householdId,
        name: dto.name,
        intervalCount: dto.intervalCount,
        intervalUnit: dto.intervalUnit,
      },
    });
    this.events.emit(householdId, 'list', preset.id, 'created');
    return toPreset(preset);
  }

  async updatePreset(
    householdId: string,
    id: string,
    dto: UpdateCadencePresetDto,
  ): Promise<CadencePresetView> {
    await this.findOrThrow('cadencePreset', householdId, id);
    const preset = await this.prisma.cadencePreset.update({
      where: { id },
      data: { name: dto.name, intervalCount: dto.intervalCount, intervalUnit: dto.intervalUnit },
    });
    this.events.emit(householdId, 'list', id, 'updated');
    return toPreset(preset);
  }

  async deletePreset(householdId: string, id: string): Promise<void> {
    await this.findOrThrow('cadencePreset', householdId, id);
    await this.prisma.cadencePreset.delete({ where: { id } });
    this.events.emit(householdId, 'list', id, 'deleted');
  }

  // -- Projects -------------------------------------------------------------

  async listProjects(householdId: string): Promise<ProjectDto[]> {
    const projects = await this.prisma.project.findMany({
      where: { householdId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return projects.map(toProject);
  }

  async createProject(householdId: string, name: string): Promise<ProjectDto> {
    await this.assertRoom('projects', await this.prisma.project.count({ where: { householdId } }));
    const project = await this.prisma.project.create({ data: { householdId, name } });
    this.events.emit(householdId, 'list', project.id, 'created');
    return toProject(project);
  }

  async updateProject(householdId: string, id: string, dto: UpdateProjectDto): Promise<ProjectDto> {
    await this.findOrThrow('project', householdId, id);
    const project = await this.prisma.project.update({
      where: { id },
      data: {
        name: dto.name,
        ...(dto.archived === undefined
          ? {}
          : { archivedAt: dto.archived ? this.clock.now() : null }),
      },
    });
    this.events.emit(householdId, 'list', id, 'updated');
    return toProject(project);
  }

  /** Projects are archived, not deleted, so their tasks keep their label. */
  async archiveProject(householdId: string, id: string): Promise<void> {
    await this.findOrThrow('project', householdId, id);
    await this.prisma.project.update({ where: { id }, data: { archivedAt: this.clock.now() } });
    this.events.emit(householdId, 'list', id, 'deleted');
  }

  // -- Starter chores -------------------------------------------------------

  starterChores(): StarterChoreDto[] {
    return [...STARTER_CHORES];
  }

  /** Each list has room for a set number of entries. */
  private assertRoom(what: string, current: number): void {
    if (current >= LIMITS.listItems) {
      throw conflict(`A household can have ${LIMITS.listItems} ${what}. Remove some first.`);
    }
  }

  /**
   * Copies the chosen starter chores into the household. Each becomes a
   * normal chore, open to anyone, that repeats from the day it was last done.
   */
  async importStarterChores(
    auth: AuthContext,
    dto: ImportStarterChoresDto,
  ): Promise<{ created: number }> {
    const chosen = dto.keys.map((key) => {
      const starter = STARTER_CHORES.find((s) => s.key === key);
      if (!starter) throw validationFailed(`"${key}" is not a starter chore`, 'keys');
      return starter;
    });
    const startDate = isoToDate(dto.startDate ?? this.clock.today(auth.timezone));
    const householdId = auth.householdId;

    const createdIds = await this.prisma.$transaction(async (tx) => {
      await assertRoomForChores(tx, householdId, chosen.length);
      const areas = new Map(
        (await tx.area.findMany({ where: { householdId } })).map((a) => [a.name, a]),
      );
      const tags = new Map(
        (await tx.tag.findMany({ where: { householdId } })).map((t) => [t.name, t]),
      );
      let nextSort = Math.max(-1, ...[...areas.values()].map((a) => a.sortOrder)) + 1;
      const ids: string[] = [];

      for (const starter of chosen) {
        let area = areas.get(starter.area);
        if (!area) {
          area = await tx.area.create({
            data: { householdId, name: starter.area, sortOrder: nextSort++ },
          });
          areas.set(area.name, area);
        }
        const tagIds: string[] = [];
        for (const tagName of starter.tags) {
          let tag = tags.get(tagName);
          if (!tag) {
            tag = await tx.tag.create({ data: { householdId, name: tagName } });
            tags.set(tag.name, tag);
          }
          tagIds.push(tag.id);
        }
        const chore = await tx.chore.create({
          data: {
            householdId,
            name: starter.name,
            estimatedMinutes: starter.estimatedMinutes,
            areaId: area.id,
            startDate,
            repeatKind: 'INTERVAL',
            intervalCount: starter.intervalCount,
            intervalUnit: starter.intervalUnit,
            recurrenceBasis: 'COMPLETION_DATE',
            assignmentKind: 'ANYONE',
            onCalendar: defaultOnCalendar({
              repeatKind: 'INTERVAL',
              intervalCount: starter.intervalCount,
              intervalUnit: starter.intervalUnit,
              weekdays: [],
              months: [],
            }),
            tags: { create: tagIds.map((tagId) => ({ tagId })) },
          },
        });
        ids.push(chore.id);
      }
      return ids;
    });

    this.events.emit(householdId, 'list', householdId, 'updated');
    for (const id of createdIds) this.events.emit(householdId, 'chore', id, 'created');
    return { created: createdIds.length };
  }

  // -------------------------------------------------------------------------

  private async findOrThrow(
    model: 'area' | 'tag' | 'cadencePreset' | 'project',
    householdId: string,
    id: string,
  ): Promise<void> {
    const where = { id, householdId };
    const found =
      model === 'area'
        ? await this.prisma.area.findFirst({ where, select: { id: true } })
        : model === 'tag'
          ? await this.prisma.tag.findFirst({ where, select: { id: true } })
          : model === 'cadencePreset'
            ? await this.prisma.cadencePreset.findFirst({ where, select: { id: true } })
            : await this.prisma.project.findFirst({ where, select: { id: true } });
    if (!found) throw notFound();
  }
}
