import { Injectable } from '@nestjs/common';
import { LIMITS, type ProjectDetailDto, type ProjectDto, type ProjectStatus } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { dateToISOOrNull, isoToDate } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Db } from '../../prisma/prisma.service.js';
import { TimeService } from '../time/time.service.js';
import type {
  CopyProjectDto,
  CreateProjectDto,
  ProjectStepEditDto,
  UpdateProjectDto,
} from './dto/projects.dto.js';
import {
  PROJECT_DETAIL_INCLUDE,
  PROJECT_INCLUDE,
  toProjectDetailDto,
  toProjectDto,
} from './mappers.js';
import {
  addProjectPeople,
  assertLists,
  assertParent,
  assertPeople,
  findProject,
  findStep,
} from './project-access.js';
import {
  dayMover,
  datesForStatus,
  linkPair,
  plannedOnColumn,
  type ProjectDates,
} from './project-rules.js';

/** What a copy carries over from each project it copies. */
const COPY_INCLUDE = {
  tags: { select: { tagId: true } },
  members: { select: { memberId: true } },
  steps: {
    orderBy: { position: 'asc' },
    include: { tags: { select: { tagId: true } }, members: { select: { memberId: true } } },
  },
  supplies: { orderBy: { position: 'asc' } },
} as const satisfies Prisma.ProjectInclude;

/**
 * Projects: one-off pieces of work with steps, supplies, and a log, which
 * can sit inside one another. They grew out of the project label chores
 * could carry, and chores can still belong to one. Steps, supplies, and the
 * log are in `ProjectPartsService`.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
    private readonly time: TimeService,
  ) {}

  async list(auth: AuthContext): Promise<ProjectDto[]> {
    const [rows, time] = await Promise.all([
      this.prisma.project.findMany({
        where: { householdId: auth.householdId },
        include: PROJECT_INCLUDE,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.time.tracked(this.prisma, auth.householdId),
    ]);
    return rows.map((row) => toProjectDto(row, time));
  }

  async get(auth: AuthContext, id: string): Promise<ProjectDetailDto> {
    return this.loadDetail(this.prisma, auth.householdId, id);
  }

  async create(auth: AuthContext, dto: CreateProjectDto): Promise<ProjectDetailDto> {
    const householdId = auth.householdId;
    const steps = dto.steps ?? [];
    const status = dto.status ?? 'PLANNED';
    const dates = this.checkedDates(
      'PLANNED',
      status,
      { startedOn: null, finishedOn: null },
      dto,
      auth,
    );

    const project = await this.prisma.$transaction(async (tx) => {
      if ((await tx.project.count({ where: { householdId } })) >= LIMITS.projects) {
        throw conflict(`A household can have ${LIMITS.projects} projects.`);
      }
      await assertLists(tx, householdId, {
        areaIds: [dto.areaId, ...steps.map((s) => s.areaId)],
        tagIds: [...(dto.tagIds ?? []), ...steps.flatMap((s) => s.tagIds ?? [])],
      });
      // Everyone on a step is on the project too.
      const people = [
        ...new Set([...(dto.memberIds ?? []), ...steps.flatMap((s) => s.memberIds ?? [])]),
      ];
      await assertPeople(tx, householdId, people);
      // A project made inside a template is part of the template.
      const isTemplate = dto.parentProjectId
        ? (await findProject(tx, householdId, dto.parentProjectId)).isTemplate
        : false;
      if (dto.parentProjectId) {
        await assertParent(
          tx,
          householdId,
          null,
          dto.parentProjectId,
          'parentProjectId',
          isTemplate,
        );
      }
      return tx.project.create({
        data: {
          householdId,
          name: dto.name,
          notes: dto.notes ?? null,
          status,
          areaId: dto.areaId ?? null,
          parentProjectId: dto.parentProjectId ?? null,
          isTemplate,
          ...dateColumns(dates),
          targetOn: dto.targetOn ? isoToDate(dto.targetOn) : null,
          tags: { create: (dto.tagIds ?? []).map((tagId) => ({ tagId })) },
          members: { create: people.map((memberId) => ({ memberId })) },
          steps: {
            create: steps.map((step, position) => ({
              name: step.name,
              notes: step.notes ?? null,
              estimatedMinutes: step.estimatedMinutes ?? null,
              plannedOn: step.plannedOn ? isoToDate(step.plannedOn) : null,
              areaId: step.areaId ?? null,
              position,
              tags: { create: (step.tagIds ?? []).map((tagId) => ({ tagId })) },
              members: {
                create: [...new Set(step.memberIds ?? [])].map((memberId) => ({ memberId })),
              },
            })),
          },
          supplies: {
            create: (dto.supplies ?? []).map((supply, position) => ({
              name: supply.name,
              quantity: supply.quantity ?? null,
              store: supply.store ?? null,
              notes: supply.notes ?? null,
              costCents: supply.costCents ?? null,
              position,
            })),
          },
        },
      });
    });
    this.events.emit(householdId, 'project', project.id, 'created');
    return this.get(auth, project.id);
  }

  async update(auth: AuthContext, id: string, dto: UpdateProjectDto): Promise<ProjectDetailDto> {
    const householdId = auth.householdId;
    await this.prisma.$transaction(async (tx) => {
      const existing = await findProject(tx, householdId, id);
      if (existing.isTemplate && dto.status !== undefined && dto.status !== 'PLANNED') {
        throw validationFailed('A template has no progress. Start a project from it', 'status');
      }
      await assertLists(tx, householdId, { areaIds: [dto.areaId], tagIds: dto.tagIds ?? [] });

      const parentChanges =
        dto.parentProjectId !== undefined && dto.parentProjectId !== existing.parentProjectId;
      if (parentChanges && dto.parentProjectId) {
        await assertParent(
          tx,
          householdId,
          id,
          dto.parentProjectId,
          'parentProjectId',
          existing.isTemplate,
        );
      }
      // A project that fills in a step stops doing so when it moves out of
      // that step's project.
      if (parentChanges && existing.asStep && existing.asStep.projectId !== dto.parentProjectId) {
        await tx.projectStep.update({
          where: { id: existing.asStep.id },
          data: { subProjectId: null },
        });
      }

      const dates = this.checkedDates(
        existing.status,
        dto.status ?? existing.status,
        {
          startedOn: dateToISOOrNull(existing.startedOn),
          finishedOn: dateToISOOrNull(existing.finishedOn),
        },
        dto,
        auth,
      );
      if (dto.tagIds !== undefined) {
        await tx.projectTag.deleteMany({ where: { projectId: id } });
        await tx.projectTag.createMany({
          data: dto.tagIds.map((tagId) => ({ projectId: id, tagId })),
        });
      }
      if (dto.memberIds !== undefined) {
        const current = await tx.projectMember.findMany({ where: { projectId: id } });
        await assertPeople(
          tx,
          householdId,
          dto.memberIds,
          current.map((m) => m.memberId),
        );
        // Someone on a step stays on the project: take them off the step first.
        const onSteps = await tx.projectStepMember.findMany({
          where: { step: { projectId: id } },
          select: { memberId: true },
        });
        await tx.projectMember.deleteMany({ where: { projectId: id } });
        await addProjectPeople(tx, id, [...dto.memberIds, ...onSteps.map((m) => m.memberId)]);
      }
      await tx.project.update({
        where: { id },
        data: {
          name: dto.name,
          notes: dto.notes,
          status: dto.status,
          areaId: dto.areaId,
          parentProjectId: dto.parentProjectId,
          ...dateColumns(dates),
          ...(dto.targetOn === undefined
            ? {}
            : { targetOn: dto.targetOn ? isoToDate(dto.targetOn) : null }),
          ...(dto.archived === undefined
            ? {}
            : { archivedAt: dto.archived ? (existing.archivedAt ?? this.clock.now()) : null }),
        },
      });
      if (dto.steps !== undefined || dto.removeStepIds?.length) {
        await saveSteps(tx, id, dto.steps ?? [], dto.removeStepIds ?? []);
      }
    });
    this.events.emit(householdId, 'project', id, 'updated');
    return this.get(auth, id);
  }

  /**
   * Copies a project, and the projects inside it unless asked not to, as new
   * projects or as templates. A copy has the notes, area, tags, people, steps
   * (with their notes, people, area, and tags), and supplies (none got yet);
   * never time, the log, ticks, start and finish dates, related projects, or
   * chores. Its days follow `dayMover`. A copy of the same kind stays where
   * the original sits; a project made from a template, or a template made
   * from a project, stands on its own.
   */
  async copy(auth: AuthContext, id: string, dto: CopyProjectDto): Promise<ProjectDetailDto> {
    const householdId = auth.householdId;
    const asTemplate = dto.asTemplate ?? false;
    const copyId = await this.prisma.$transaction(async (tx) => {
      const source = await findProject(tx, householdId, id);
      const all = await tx.project.findMany({
        where: { householdId },
        select: { id: true, parentProjectId: true, archivedAt: true },
      });
      // The source, then its parts (archived ones left behind), parents first.
      const ids = [source.id];
      if (dto.includeParts ?? true) {
        for (let i = 0; i < ids.length; i += 1) {
          for (const p of all) {
            if (p.parentProjectId === ids[i] && !p.archivedAt) ids.push(p.id);
          }
        }
      }
      if (all.length + ids.length > LIMITS.projects) {
        throw conflict(`A household can have ${LIMITS.projects} projects.`);
      }
      const rows = await tx.project.findMany({
        where: { id: { in: ids } },
        include: COPY_INCLUDE,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      const move = dayMover(
        rows.flatMap((row) => [row.targetOn, ...row.steps.map((step) => step.plannedOn)]),
        { asTemplate, startOn: dto.startOn ? isoToDate(dto.startOn) : null },
      );
      const sameKind = asTemplate === source.isTemplate;

      const copies = new Map<string, string>();
      const stepCopies = new Map<string, string>();
      for (const sourceId of ids) {
        const row = byId.get(sourceId);
        if (!row) continue;
        const top = sourceId === source.id;
        const name = top
          ? (dto.name ?? (sameKind ? `${row.name} (copy)` : row.name)).slice(0, 120)
          : row.name;
        const parentProjectId = top
          ? sameKind
            ? row.parentProjectId
            : null
          : (copies.get(row.parentProjectId ?? '') ?? null);
        const project = await tx.project.create({
          data: {
            householdId,
            name,
            notes: row.notes,
            status: 'PLANNED',
            areaId: row.areaId,
            parentProjectId,
            isTemplate: asTemplate,
            targetOn: move(row.targetOn),
            tags: { create: row.tags.map((t) => ({ tagId: t.tagId })) },
            members: { create: row.members.map((m) => ({ memberId: m.memberId })) },
          },
        });
        copies.set(sourceId, project.id);
        for (const step of row.steps) {
          const created = await tx.projectStep.create({
            data: {
              projectId: project.id,
              name: step.name,
              notes: step.notes,
              estimatedMinutes: step.estimatedMinutes,
              plannedOn: move(step.plannedOn),
              areaId: step.areaId,
              position: step.position,
              tags: { create: step.tags.map((t) => ({ tagId: t.tagId })) },
              members: { create: step.members.map((m) => ({ memberId: m.memberId })) },
            },
          });
          stepCopies.set(step.id, created.id);
        }
        await tx.projectSupply.createMany({
          data: row.supplies.map((supply) => ({
            projectId: project.id,
            stepId: supply.stepId ? (stepCopies.get(supply.stepId) ?? null) : null,
            name: supply.name,
            quantity: supply.quantity,
            store: supply.store,
            notes: supply.notes,
            costCents: supply.costCents,
            position: supply.position,
          })),
        });
      }
      // A step that was a project of its own is the copy of that project.
      for (const row of rows) {
        for (const step of row.steps) {
          const stepCopy = stepCopies.get(step.id);
          const subCopy = step.subProjectId ? copies.get(step.subProjectId) : undefined;
          if (stepCopy && subCopy) {
            await tx.projectStep.update({
              where: { id: stepCopy },
              data: { subProjectId: subCopy },
            });
          }
        }
      }
      const created = copies.get(source.id);
      if (!created) throw notFound('Project');
      return created;
    });
    this.events.emit(householdId, 'project', copyId, 'created');
    return this.get(auth, copyId);
  }

  /** Projects are archived, not deleted, so their chores and parts keep the link. */
  async archive(auth: AuthContext, id: string): Promise<void> {
    const existing = await findProject(this.prisma, auth.householdId, id);
    if (!existing.archivedAt) {
      await this.prisma.project.update({ where: { id }, data: { archivedAt: this.clock.now() } });
    }
    this.events.emit(auth.householdId, 'project', id, 'deleted');
  }

  /** Replaces the projects this one is related to. The link works both ways. */
  async setRelated(auth: AuthContext, id: string, projectIds: string[]): Promise<ProjectDetailDto> {
    const householdId = auth.householdId;
    await this.prisma.$transaction(async (tx) => {
      await findProject(tx, householdId, id);
      if (projectIds.includes(id)) {
        throw validationFailed('A project cannot be related to itself', 'projectIds');
      }
      const found = await tx.project.count({ where: { id: { in: projectIds }, householdId } });
      if (found !== projectIds.length) throw notFound('Project');
      await tx.projectLink.deleteMany({
        where: { OR: [{ projectAId: id }, { projectBId: id }] },
      });
      await tx.projectLink.createMany({ data: projectIds.map((other) => linkPair(id, other)) });
    });
    this.events.emit(householdId, 'project', id, 'updated');
    return this.get(auth, id);
  }

  /**
   * Turns a step into a project of its own, inside the step's project, so it
   * can have steps, supplies, and a log. It starts with the step's name,
   * notes, area, tags, and people; the step keeps its estimate.
   */
  async makeSubProject(auth: AuthContext, stepId: string): Promise<ProjectDetailDto> {
    const householdId = auth.householdId;
    const project = await this.prisma.$transaction(async (tx) => {
      const step = await findStep(tx, householdId, stepId);
      if (step.subProjectId) throw conflict('This step is already a project.');
      if ((await tx.project.count({ where: { householdId } })) >= LIMITS.projects) {
        throw conflict(`A household can have ${LIMITS.projects} projects.`);
      }
      const parent = await findProject(tx, householdId, step.projectId);
      await assertParent(tx, householdId, null, step.projectId, 'stepId', parent.isTemplate);
      const parentTags = await tx.projectTag.findMany({ where: { projectId: parent.id } });
      const tagIds = step.tags.length
        ? step.tags.map((t) => t.tagId)
        : parentTags.map((t) => t.tagId);
      const status: ProjectStatus = step.doneAt ? 'DONE' : 'PLANNED';
      const dates = datesForStatus(
        'PLANNED',
        status,
        { startedOn: null, finishedOn: null },
        {},
        this.clock.today(auth.timezone),
      );
      const created = await tx.project.create({
        data: {
          householdId,
          name: step.name,
          notes: step.notes,
          status,
          areaId: step.areaId ?? parent.areaId,
          parentProjectId: parent.id,
          isTemplate: parent.isTemplate,
          ...dateColumns(dates),
          tags: { create: tagIds.map((tagId) => ({ tagId })) },
          members: { create: step.members.map((m) => ({ memberId: m.memberId })) },
        },
      });
      await tx.projectStep.update({ where: { id: step.id }, data: { subProjectId: created.id } });
      return created;
    });
    this.events.emit(householdId, 'project', project.id, 'created');
    return this.get(auth, project.id);
  }

  private async loadDetail(db: Db, householdId: string, id: string): Promise<ProjectDetailDto> {
    const row = await db.project.findFirst({
      where: { id, householdId },
      include: PROJECT_DETAIL_INCLUDE,
    });
    if (!row) throw notFound('Project');
    return toProjectDetailDto(row, await this.time.tracked(db, householdId));
  }

  /** The dates after a change, checked to be in order. */
  private checkedDates(
    previous: ProjectStatus,
    next: ProjectStatus,
    stored: ProjectDates,
    sent: Partial<ProjectDates>,
    auth: AuthContext,
  ): ProjectDates {
    const dates = datesForStatus(
      previous,
      next,
      stored,
      { startedOn: sent.startedOn, finishedOn: sent.finishedOn },
      this.clock.today(auth.timezone),
    );
    if (dates.startedOn && dates.finishedOn && dates.finishedOn < dates.startedOn) {
      throw validationFailed('A project cannot finish before it starts', 'finishedOn');
    }
    return dates;
  }
}

function dateColumns(dates: ProjectDates) {
  return {
    startedOn: dates.startedOn ? isoToDate(dates.startedOn) : null,
    finishedOn: dates.finishedOn ? isoToDate(dates.finishedOn) : null,
  };
}

/**
 * Saves the edit form's steps: removes the ones taken out, renames,
 * re-estimates, and orders the rest, and adds the new ones. Steps the form
 * did not know about, added by someone else meanwhile, keep their place
 * after the listed ones.
 */
async function saveSteps(
  tx: Db,
  projectId: string,
  steps: ProjectStepEditDto[],
  removeStepIds: string[],
): Promise<void> {
  const ids = steps.flatMap((step) => (step.id ? [step.id] : []));
  if (new Set(ids).size !== ids.length) {
    throw validationFailed('List each step once', 'steps');
  }
  const removed = new Set(removeStepIds);
  if (ids.some((stepId) => removed.has(stepId))) {
    throw validationFailed('A step cannot be both kept and removed', 'steps');
  }
  // Scoped to this project, so a step of another project is never touched.
  await tx.projectStep.deleteMany({ where: { projectId, id: { in: removeStepIds } } });

  const existing = await tx.projectStep.findMany({
    where: { projectId },
    orderBy: { position: 'asc' },
    select: { id: true },
  });
  const known = new Set(existing.map((step) => step.id));
  if (ids.some((stepId) => !known.has(stepId))) throw notFound('Step');
  const newCount = steps.length - ids.length;
  if (existing.length + newCount > LIMITS.stepsPerProject) {
    throw conflict(`A project can have ${LIMITS.stepsPerProject} steps.`);
  }

  const listed = new Set(ids);
  const unlisted = existing.filter((step) => !listed.has(step.id));
  for (const [position, step] of steps.entries()) {
    if (step.id) {
      await tx.projectStep.update({
        where: { id: step.id },
        data: {
          name: step.name,
          estimatedMinutes: step.estimatedMinutes,
          ...plannedOnColumn(step.plannedOn),
          position,
        },
      });
    } else {
      await tx.projectStep.create({
        data: {
          projectId,
          name: step.name,
          estimatedMinutes: step.estimatedMinutes ?? null,
          plannedOn: step.plannedOn ? isoToDate(step.plannedOn) : null,
          position,
        },
      });
    }
  }
  for (const [offset, step] of unlisted.entries()) {
    await tx.projectStep.update({
      where: { id: step.id },
      data: { position: steps.length + offset },
    });
  }
}
