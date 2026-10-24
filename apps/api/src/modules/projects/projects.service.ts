import { Injectable } from '@nestjs/common';
import { LIMITS, type ProjectDetailDto, type ProjectDto, type ProjectStatus } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { dateToISOOrNull, isoToDate } from '../../common/dates.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService, type Db } from '../../prisma/prisma.service.js';
import { TimeService } from '../time/time.service.js';
import type { CreateProjectDto, ProjectStepEditDto, UpdateProjectDto } from './dto/projects.dto.js';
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
import { datesForStatus, linkPair, plannedOnColumn, type ProjectDates } from './project-rules.js';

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
      if (dto.parentProjectId) await assertParent(tx, householdId, null, dto.parentProjectId);
      return tx.project.create({
        data: {
          householdId,
          name: dto.name,
          notes: dto.notes ?? null,
          status,
          areaId: dto.areaId ?? null,
          parentProjectId: dto.parentProjectId ?? null,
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
      await assertLists(tx, householdId, { areaIds: [dto.areaId], tagIds: dto.tagIds ?? [] });

      const parentChanges =
        dto.parentProjectId !== undefined && dto.parentProjectId !== existing.parentProjectId;
      if (parentChanges && dto.parentProjectId) {
        await assertParent(tx, householdId, id, dto.parentProjectId);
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
      await assertParent(tx, householdId, null, step.projectId, 'stepId');
      const parent = await findProject(tx, householdId, step.projectId);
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
