import { Injectable } from '@nestjs/common';
import {
  LIMITS,
  type ComingUpStepDto,
  type ToBuyDto,
  type ProjectNoteDto,
  type ProjectStepDto,
  type ProjectSupplyDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { Clock } from '../../common/clock.js';
import { conflict, forbidden, notFound, validationFailed } from '../../common/errors.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService, type Tx } from '../../prisma/prisma.service.js';
import { isoToDate } from '../../common/dates.js';
import { TimeService } from '../time/time.service.js';
import type {
  CreateProjectNoteDto,
  CreateProjectSupplyDto,
  ProjectStepInputDto,
  UpdateProjectNoteDto,
  UpdateProjectStepDto,
  UpdateProjectSupplyDto,
} from './dto/projects.dto.js';
import { STEP_INCLUDE, toNoteDto, toStepDto, toSupplyDto } from './mappers.js';
import { plannedOnColumn } from './project-rules.js';
import {
  addProjectPeople,
  assertLists,
  assertParent,
  assertPeople,
  assertStepOf,
  findProject,
  findStep,
} from './project-access.js';

/** Coming up looks this many days ahead, besides everything late. */
const COMING_UP_DAYS = 7;
const COMING_UP_LIMIT = 200;
const TO_BUY_LIMIT = 1000;

/**
 * A project's steps, supplies, and log. Each change is announced as a change
 * to its project, which is what every screen shows them in.
 */
@Injectable()
export class ProjectPartsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
    private readonly time: TimeService,
  ) {}

  // -------------------------------------------------------------------------
  // Steps
  // -------------------------------------------------------------------------

  /**
   * Steps not yet done that are planned for the coming week or are late, from
   * projects still under way: not done, not archived. Soonest first.
   */
  async comingUp(auth: AuthContext): Promise<ComingUpStepDto[]> {
    const today = isoToDate(this.clock.today(auth.timezone));
    const until = new Date(today.getTime() + COMING_UP_DAYS * 24 * 60 * 60 * 1000);
    const [steps, time] = await Promise.all([
      this.prisma.projectStep.findMany({
        where: {
          project: {
            householdId: auth.householdId,
            archivedAt: null,
            isTemplate: false,
            status: { not: 'DONE' },
          },
          doneAt: null,
          plannedOn: { not: null, lte: until },
        },
        include: { ...STEP_INCLUDE, project: { select: { name: true } } },
        orderBy: [{ plannedOn: 'asc' }, { projectId: 'asc' }, { position: 'asc' }],
        take: COMING_UP_LIMIT,
      }),
      this.time.tracked(this.prisma, auth.householdId),
    ]);
    return steps.map((step) => ({
      step: toStepDto(step, time.byStep.get(step.id) ?? 0),
      projectName: step.project.name,
    }));
  }

  async addStep(
    auth: AuthContext,
    projectId: string,
    dto: ProjectStepInputDto,
  ): Promise<ProjectStepDto> {
    const step = await this.prisma.$transaction(async (tx) => {
      await findProject(tx, auth.householdId, projectId);
      if ((await tx.projectStep.count({ where: { projectId } })) >= LIMITS.stepsPerProject) {
        throw conflict(`A project can have ${LIMITS.stepsPerProject} steps.`);
      }
      await assertLists(tx, auth.householdId, { areaIds: [dto.areaId], tagIds: dto.tagIds ?? [] });
      const people = [...new Set(dto.memberIds ?? [])];
      await assertPeople(tx, auth.householdId, people);
      await addProjectPeople(tx, projectId, people);
      const last = await tx.projectStep.findFirst({
        where: { projectId },
        orderBy: { position: 'desc' },
      });
      return tx.projectStep.create({
        data: {
          projectId,
          name: dto.name,
          notes: dto.notes ?? null,
          estimatedMinutes: dto.estimatedMinutes ?? null,
          plannedOn: dto.plannedOn ? isoToDate(dto.plannedOn) : null,
          areaId: dto.areaId ?? null,
          position: (last?.position ?? -1) + 1,
          tags: { create: (dto.tagIds ?? []).map((tagId) => ({ tagId })) },
          members: { create: people.map((memberId) => ({ memberId })) },
        },
        include: STEP_INCLUDE,
      });
    });
    this.events.emit(auth.householdId, 'project', projectId, 'updated');
    return toStepDto(step, 0);
  }

  async updateStep(
    auth: AuthContext,
    id: string,
    dto: UpdateProjectStepDto,
  ): Promise<ProjectStepDto> {
    const step = await this.prisma.$transaction(async (tx) => {
      const existing = await findStep(tx, auth.householdId, id);
      await assertLists(tx, auth.householdId, { areaIds: [dto.areaId], tagIds: dto.tagIds ?? [] });
      if (dto.subProjectId) await this.assertCanFillStep(tx, auth, existing, dto.subProjectId);
      if (dto.tagIds !== undefined) {
        await tx.projectStepTag.deleteMany({ where: { stepId: id } });
        await tx.projectStepTag.createMany({
          data: dto.tagIds.map((tagId) => ({ stepId: id, tagId })),
        });
      }
      if (dto.memberIds !== undefined) {
        const people = [...new Set(dto.memberIds)];
        await assertPeople(
          tx,
          auth.householdId,
          people,
          existing.members.map((m) => m.memberId),
        );
        await tx.projectStepMember.deleteMany({ where: { stepId: id } });
        await tx.projectStepMember.createMany({
          data: people.map((memberId) => ({ stepId: id, memberId })),
        });
        await addProjectPeople(tx, existing.projectId, people);
      }
      const doneChanges = dto.done !== undefined && dto.done !== (existing.doneAt !== null);
      return tx.projectStep.update({
        where: { id },
        data: {
          name: dto.name,
          notes: dto.notes,
          estimatedMinutes: dto.estimatedMinutes,
          ...plannedOnColumn(dto.plannedOn),
          areaId: dto.areaId,
          subProjectId: dto.subProjectId,
          ...(doneChanges
            ? dto.done
              ? { doneAt: this.clock.now(), doneByMemberId: auth.memberId }
              : { doneAt: null, doneByMemberId: null }
            : {}),
        },
        include: STEP_INCLUDE,
      });
    });
    this.events.emit(auth.householdId, 'project', step.projectId, 'updated');
    const time = await this.time.tracked(this.prisma, auth.householdId);
    return toStepDto(step, time.byStep.get(step.id) ?? 0);
  }

  /** A project that became the step's own stays, still inside the step's project. */
  async deleteStep(auth: AuthContext, id: string): Promise<void> {
    const existing = await findStep(this.prisma, auth.householdId, id);
    await this.prisma.projectStep.delete({ where: { id } });
    this.events.emit(auth.householdId, 'project', existing.projectId, 'updated');
  }

  async reorderSteps(
    auth: AuthContext,
    projectId: string,
    stepIds: string[],
  ): Promise<ProjectStepDto[]> {
    const steps = await this.prisma.$transaction(async (tx) => {
      await findProject(tx, auth.householdId, projectId);
      const existing = await tx.projectStep.findMany({ where: { projectId } });
      const known = new Set(existing.map((s) => s.id));
      if (stepIds.length !== known.size || stepIds.some((id) => !known.has(id))) {
        throw validationFailed('List every step of this project exactly once', 'stepIds');
      }
      for (const [position, id] of stepIds.entries()) {
        await tx.projectStep.update({ where: { id }, data: { position } });
      }
      return tx.projectStep.findMany({
        where: { projectId },
        orderBy: { position: 'asc' },
        include: STEP_INCLUDE,
      });
    });
    this.events.emit(auth.householdId, 'project', projectId, 'updated');
    const time = await this.time.tracked(this.prisma, auth.householdId);
    return steps.map((step) => toStepDto(step, time.byStep.get(step.id) ?? 0));
  }

  /**
   * A step can be filled in by a project inside the step's project, or by one
   * with no parent yet, which moves inside it. One project fills one step.
   */
  private async assertCanFillStep(
    tx: Tx,
    auth: AuthContext,
    step: { id: string; projectId: string },
    subProjectId: string,
  ): Promise<void> {
    const target = await findProject(tx, auth.householdId, subProjectId);
    if (target.asStep && target.asStep.id !== step.id) {
      throw conflict('That project is already a step of another project.');
    }
    if (target.parentProjectId === step.projectId) return;
    if (target.parentProjectId !== null) {
      throw validationFailed('That project is already part of another project', 'subProjectId');
    }
    await assertParent(
      tx,
      auth.householdId,
      target.id,
      step.projectId,
      'subProjectId',
      target.isTemplate,
    );
    await tx.project.update({
      where: { id: target.id },
      data: { parentProjectId: step.projectId },
    });
  }

  // -------------------------------------------------------------------------
  // Supplies
  // -------------------------------------------------------------------------

  /**
   * Everything still to get, from projects under way (not done, archived, or
   * a template), project by project in the order they list it.
   */
  async toBuy(auth: AuthContext): Promise<ToBuyDto[]> {
    const supplies = await this.prisma.projectSupply.findMany({
      where: {
        haveAt: null,
        project: {
          householdId: auth.householdId,
          archivedAt: null,
          isTemplate: false,
          status: { not: 'DONE' },
        },
      },
      include: { project: { select: { name: true } }, step: { select: { name: true } } },
      orderBy: [{ project: { name: 'asc' } }, { projectId: 'asc' }, { position: 'asc' }],
      take: TO_BUY_LIMIT,
    });
    return supplies.map((supply) => ({
      supply: toSupplyDto(supply),
      projectName: supply.project.name,
      stepName: supply.step?.name ?? null,
    }));
  }

  async addSupply(
    auth: AuthContext,
    projectId: string,
    dto: CreateProjectSupplyDto,
  ): Promise<ProjectSupplyDto> {
    const supply = await this.prisma.$transaction(async (tx) => {
      await findProject(tx, auth.householdId, projectId);
      if ((await tx.projectSupply.count({ where: { projectId } })) >= LIMITS.suppliesPerProject) {
        throw conflict(`A project can have ${LIMITS.suppliesPerProject} supplies.`);
      }
      if (dto.stepId) await assertStepOf(tx, projectId, dto.stepId);
      const last = await tx.projectSupply.findFirst({
        where: { projectId },
        orderBy: { position: 'desc' },
      });
      return tx.projectSupply.create({
        data: {
          projectId,
          stepId: dto.stepId ?? null,
          name: dto.name,
          quantity: dto.quantity ?? null,
          store: dto.store ?? null,
          notes: dto.notes ?? null,
          costCents: dto.costCents ?? null,
          position: (last?.position ?? -1) + 1,
        },
      });
    });
    this.events.emit(auth.householdId, 'project', projectId, 'updated');
    return toSupplyDto(supply);
  }

  async updateSupply(
    auth: AuthContext,
    id: string,
    dto: UpdateProjectSupplyDto,
  ): Promise<ProjectSupplyDto> {
    const existing = await this.findSupply(auth.householdId, id);
    if (dto.stepId) await assertStepOf(this.prisma, existing.projectId, dto.stepId);
    const haveChanges = dto.have !== undefined && dto.have !== (existing.haveAt !== null);
    const supply = await this.prisma.projectSupply.update({
      where: { id },
      data: {
        name: dto.name,
        quantity: dto.quantity,
        store: dto.store,
        notes: dto.notes,
        costCents: dto.costCents,
        stepId: dto.stepId,
        ...(haveChanges ? { haveAt: dto.have ? this.clock.now() : null } : {}),
      },
    });
    this.events.emit(auth.householdId, 'project', supply.projectId, 'updated');
    return toSupplyDto(supply);
  }

  async deleteSupply(auth: AuthContext, id: string): Promise<void> {
    const existing = await this.findSupply(auth.householdId, id);
    await this.prisma.projectSupply.delete({ where: { id } });
    this.events.emit(auth.householdId, 'project', existing.projectId, 'updated');
  }

  private async findSupply(householdId: string, id: string) {
    const supply = await this.prisma.projectSupply.findFirst({
      where: { id, project: { householdId } },
    });
    if (!supply) throw notFound('Supply');
    return supply;
  }

  // -------------------------------------------------------------------------
  // Log
  // -------------------------------------------------------------------------

  async addNote(
    auth: AuthContext,
    projectId: string,
    dto: CreateProjectNoteDto,
  ): Promise<ProjectNoteDto> {
    const note = await this.prisma.$transaction(async (tx) => {
      await findProject(tx, auth.householdId, projectId);
      if ((await tx.projectNote.count({ where: { projectId } })) >= LIMITS.notesPerProject) {
        throw conflict(`A project's log can have ${LIMITS.notesPerProject} entries.`);
      }
      if (dto.stepId) await assertStepOf(tx, projectId, dto.stepId);
      return tx.projectNote.create({
        data: {
          projectId,
          stepId: dto.stepId ?? null,
          authorMemberId: auth.memberId,
          text: dto.text,
        },
      });
    });
    this.events.emit(auth.householdId, 'project', projectId, 'updated');
    return toNoteDto(note);
  }

  async updateNote(
    auth: AuthContext,
    id: string,
    dto: UpdateProjectNoteDto,
  ): Promise<ProjectNoteDto> {
    const existing = await this.findOwnNote(auth, id);
    const note = await this.prisma.projectNote.update({
      where: { id },
      data: { text: dto.text, editedAt: this.clock.now() },
    });
    this.events.emit(auth.householdId, 'project', existing.projectId, 'updated');
    return toNoteDto(note);
  }

  async deleteNote(auth: AuthContext, id: string): Promise<void> {
    const existing = await this.findOwnNote(auth, id);
    await this.prisma.projectNote.delete({ where: { id } });
    this.events.emit(auth.householdId, 'project', existing.projectId, 'updated');
  }

  /** A log entry is its writer's: only they, or an admin, can change or remove it. */
  private async findOwnNote(auth: AuthContext, id: string) {
    const note = await this.prisma.projectNote.findFirst({
      where: { id, project: { householdId: auth.householdId } },
    });
    if (!note) throw notFound('Log entry');
    if (note.authorMemberId !== auth.memberId && auth.role !== 'ADMIN') {
      throw forbidden('Only whoever wrote this, or an admin, can change it.');
    }
    return note;
  }
}
