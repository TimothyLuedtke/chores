import type {
  ProjectDetailDto,
  ProjectDto,
  ProjectNoteDto,
  ProjectStepDto,
  ProjectSupplyDto,
} from '@chores/shared';
import { dateToISOOrNull } from '../../common/dates.js';
import type {
  Prisma,
  ProjectNote,
  ProjectStep,
  ProjectSupply,
} from '../../generated/prisma/client.js';
import type { TrackedTime } from '../time/time.service.js';
import { plannedMinutes } from './project-rules.js';

/** The relations to load for a step. */
export const STEP_INCLUDE = {
  tags: { select: { tagId: true } },
  members: { select: { memberId: true } },
} as const satisfies Prisma.ProjectStepInclude;

/** The relations to load for a project as the list shows it. */
export const PROJECT_INCLUDE = {
  tags: { select: { tagId: true } },
  members: { select: { memberId: true } },
  steps: { select: { doneAt: true, estimatedMinutes: true } },
  asStep: { select: { id: true } },
} as const satisfies Prisma.ProjectInclude;

/** The relations to load for a project's own page. */
export const PROJECT_DETAIL_INCLUDE = {
  tags: { select: { tagId: true } },
  members: { select: { memberId: true } },
  asStep: { select: { id: true } },
  steps: { orderBy: { position: 'asc' }, include: STEP_INCLUDE },
  supplies: { orderBy: { position: 'asc' } },
  log: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
  linksA: { select: { projectBId: true } },
  linksB: { select: { projectAId: true } },
  chores: { select: { id: true, name: true, archivedAt: true }, orderBy: { name: 'asc' } },
} as const satisfies Prisma.ProjectInclude;

export type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof PROJECT_INCLUDE }>;
export type ProjectDetailRow = Prisma.ProjectGetPayload<{
  include: typeof PROJECT_DETAIL_INCLUDE;
}>;
type StepRow = ProjectStep & { tags: { tagId: string }[]; members: { memberId: string }[] };

export function toProjectDto(row: ProjectRow | ProjectDetailRow, time: TrackedTime): ProjectDto {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    areaId: row.areaId,
    tagIds: row.tags.map((t) => t.tagId),
    memberIds: row.members.map((m) => m.memberId).sort(),
    parentProjectId: row.parentProjectId,
    parentStepId: row.asStep?.id ?? null,
    startedOn: dateToISOOrNull(row.startedOn),
    finishedOn: dateToISOOrNull(row.finishedOn),
    targetOn: dateToISOOrNull(row.targetOn),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    isTemplate: row.isTemplate,
    createdAt: row.createdAt.toISOString(),
    stepCount: row.steps.length,
    stepsDone: row.steps.filter((s) => s.doneAt !== null).length,
    plannedMinutes: plannedMinutes(row.steps),
    trackedMinutes: time.own.get(row.id) ?? 0,
    totalTrackedMinutes: time.total.get(row.id) ?? 0,
  };
}

export function toProjectDetailDto(row: ProjectDetailRow, time: TrackedTime): ProjectDetailDto {
  return {
    ...toProjectDto(row, time),
    notes: row.notes,
    steps: row.steps.map((step) => toStepDto(step, time.byStep.get(step.id) ?? 0)),
    supplies: row.supplies.map(toSupplyDto),
    log: row.log.map(toNoteDto),
    relatedProjectIds: [
      ...row.linksA.map((l) => l.projectBId),
      ...row.linksB.map((l) => l.projectAId),
    ].sort(),
    chores: row.chores.map((c) => ({ id: c.id, name: c.name, archived: c.archivedAt !== null })),
  };
}

export function toStepDto(step: StepRow, trackedMinutes: number): ProjectStepDto {
  return {
    id: step.id,
    projectId: step.projectId,
    name: step.name,
    notes: step.notes,
    estimatedMinutes: step.estimatedMinutes,
    position: step.position,
    areaId: step.areaId,
    tagIds: step.tags.map((t) => t.tagId),
    memberIds: step.members.map((m) => m.memberId).sort(),
    plannedOn: dateToISOOrNull(step.plannedOn),
    done: step.doneAt !== null,
    doneAt: step.doneAt?.toISOString() ?? null,
    doneByMemberId: step.doneByMemberId,
    subProjectId: step.subProjectId,
    trackedMinutes,
  };
}

export function toSupplyDto(supply: ProjectSupply): ProjectSupplyDto {
  return {
    id: supply.id,
    projectId: supply.projectId,
    stepId: supply.stepId,
    name: supply.name,
    quantity: supply.quantity,
    store: supply.store,
    notes: supply.notes,
    costCents: supply.costCents,
    position: supply.position,
    have: supply.haveAt !== null,
    haveAt: supply.haveAt?.toISOString() ?? null,
  };
}

export function toNoteDto(note: ProjectNote): ProjectNoteDto {
  return {
    id: note.id,
    projectId: note.projectId,
    stepId: note.stepId,
    authorMemberId: note.authorMemberId,
    text: note.text,
    createdAt: note.createdAt.toISOString(),
    editedAt: note.editedAt?.toISOString() ?? null,
  };
}
