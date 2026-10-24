import { LIMITS } from '@chores/shared';
import { STEP_INCLUDE } from './mappers.js';
import { conflict, notFound, validationFailed } from '../../common/errors.js';
import type { Db } from '../../prisma/prisma.service.js';
import { parentProblem } from './project-rules.js';

// Every lookup filters on the household, directly or through the project, so
// a record in another household is simply not found.

export async function findProject(db: Db, householdId: string, id: string) {
  const project = await db.project.findFirst({
    where: { id, householdId },
    include: { asStep: { select: { id: true, projectId: true } } },
  });
  if (!project) throw notFound('Project');
  return project;
}

export async function findStep(db: Db, householdId: string, id: string) {
  const step = await db.projectStep.findFirst({
    where: { id, project: { householdId } },
    include: STEP_INCLUDE,
  });
  if (!step) throw notFound('Step');
  return step;
}

/** A project that time can be tracked on: any but a template. */
export async function findWorkProject(db: Db, householdId: string, id: string) {
  const project = await findProject(db, householdId, id);
  if (project.isTemplate) {
    throw conflict('A template is not timed. Start a project from it first.');
  }
  return project;
}

/** Time, supplies, and log entries can be tied to a step of their own project only. */
export async function assertStepOf(db: Db, projectId: string, stepId: string): Promise<void> {
  const step = await db.projectStep.findFirst({ where: { id: stepId, projectId } });
  if (!step) throw notFound('Step');
}

/** The area and tags a project or step names must be the household's own. */
export async function assertLists(
  db: Db,
  householdId: string,
  refs: { areaIds: (string | null | undefined)[]; tagIds: string[] },
): Promise<void> {
  const areaIds = [...new Set(refs.areaIds.filter((id): id is string => !!id))];
  if (areaIds.length) {
    const count = await db.area.count({ where: { id: { in: areaIds }, householdId } });
    if (count !== areaIds.length) throw notFound('Area');
  }
  const tagIds = [...new Set(refs.tagIds)];
  if (tagIds.length) {
    const count = await db.tag.count({ where: { id: { in: tagIds }, householdId } });
    if (count !== tagIds.length) throw notFound('Tag');
  }
}

/**
 * The people named on a project or step must be the household's own. Someone
 * already on it stays after they are made inactive; only active members can
 * be added.
 */
export async function assertPeople(
  db: Db,
  householdId: string,
  memberIds: string[],
  already: string[] = [],
): Promise<void> {
  const added = [...new Set(memberIds)].filter((id) => !already.includes(id));
  if (!added.length) return;
  const count = await db.member.count({
    where: { id: { in: added }, householdId, isActive: true },
  });
  if (count !== added.length) throw notFound('Member');
}

/** Adds people to a project, keeping whoever is on it already. */
export async function addProjectPeople(db: Db, projectId: string, memberIds: string[]) {
  if (!memberIds.length) return;
  await db.projectMember.createMany({
    data: [...new Set(memberIds)].map((memberId) => ({ projectId, memberId })),
    skipDuplicates: true,
  });
}

/**
 * Checks that `id` (null for a new project) can go inside `parentId`: the
 * parent is the household's, and the move makes no loop and no tree deeper
 * than the limit.
 */
export async function assertParent(
  db: Db,
  householdId: string,
  id: string | null,
  parentId: string,
  field = 'parentProjectId',
  isTemplate = false,
): Promise<void> {
  if (parentId === id) throw validationFailed('A project cannot be part of itself', field);
  const parent = await findProject(db, householdId, parentId);
  if (parent.isTemplate !== isTemplate) {
    throw validationFailed(
      isTemplate
        ? 'A template can only be part of another template'
        : 'A project cannot be part of a template',
      field,
    );
  }
  const nodes = await db.project.findMany({
    where: { householdId },
    select: { id: true, parentProjectId: true },
  });
  const problem = parentProblem(nodes, id, parentId, LIMITS.projectDepth);
  if (problem === 'loop') {
    throw validationFailed('A project cannot be part of one of its own parts', field);
  }
  if (problem === 'too-deep') {
    throw validationFailed(
      `Projects can go ${LIMITS.projectDepth} levels deep. Put this one higher up`,
      field,
    );
  }
}
