import { randomUUID } from 'node:crypto';
import {
  LIMITS,
  PROJECT_STATUSES,
  isISODate,
  type CreateProjectBody,
  type CreateTimeEntryBody,
  type ISODate,
  type ProjectDto,
  type ProjectStepChange,
  type ProjectStepInput,
  type ProjectSupplyInput,
  type ProjectUpdates,
} from '@chores/shared';
import { zonedInstant } from '../../common/dates.js';
import {
  CreateProjectDto,
  ProjectStepInputDto,
  ProjectSupplyInputDto,
  UpdateProjectDto,
  UpdateProjectStepDto,
} from '../projects/dto/projects.dto.js';
import { parentProblem } from '../projects/project-rules.js';
import { CreateTimeEntryDto } from '../time/dto/time.dto.js';
import { spanProblem } from '../time/time-rules.js';
import {
  MAX_NOTES,
  MAX_PROPOSALS,
  MAX_REPLY_LENGTH,
  check,
  clip,
  int,
  isRecord,
  listNames,
  member,
  str,
  strs,
  suggestionsOf,
  type Raw,
} from './proposals.js';

/** What a projects answer is checked against: the household's projects as they are now. */
export interface ProjectFacts {
  today: ISODate;
  now: Date;
  timezone: string;
  /** Who is talking: "I spent two hours" means them. */
  speakerId: string;
  memberIds: ReadonlySet<string>;
  areaIds: ReadonlySet<string>;
  tagIds: ReadonlySet<string>;
  areaByName?: ReadonlyMap<string, string>;
  tagByName?: ReadonlyMap<string, string>;
  /** Projects that are not archived, by id. */
  projects: ReadonlyMap<string, ProjectDto>;
  /** Every project, archived ones included, for checking a new parent. */
  tree: readonly { id: string; parentProjectId: string | null }[];
  /** Steps of the household's projects, by id. */
  steps: ReadonlyMap<string, { projectId: string; name: string }>;
}

type NewNames = { newAreaName: string | null; newTagNames: string[] };

export type ProjectProposal =
  | ({ kind: 'create_project'; id: string; heard: string; body: CreateProjectBody } & NewNames)
  | ({
      kind: 'update_project';
      id: string;
      heard: string;
      projectId: string;
      updates: ProjectUpdates;
    } & NewNames)
  | ({
      kind: 'log_time';
      id: string;
      heard: string;
      projectId: string;
      projectName: string;
      stepName: string | null;
      body: CreateTimeEntryBody;
      timeGuessed: boolean;
    } & NewNames);

export type CheckedProjectProposal = ProjectProposal & { replaces: string | null };

export interface CheckedProjectAnswer {
  reply: string;
  proposals: CheckedProjectProposal[];
  notUnderstood: string[];
  suggestions: string[];
}

/** An unsaved project proposal still on screen, as far as the checks need to know. */
export interface PendingProjectDraft {
  id: string;
  kind: 'create_project' | 'update_project' | 'log_time';
  projectId: string | null;
}

const MAX_TIME_ENTRY_MINUTES = LIMITS.timeEntryHours * 60;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const records = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** The steps a proposal lists, each one checked the way the step endpoint checks it. */
function stepsOf(raw: unknown, label: string): ProjectStepInput[] | string {
  const steps: ProjectStepInput[] = [];
  for (const step of records(raw).slice(0, LIMITS.stepsPerProject)) {
    const name = str(step.name);
    if (!name) continue;
    const minutes = int(step.estimatedMinutes);
    const body: ProjectStepInput = {
      name,
      notes: str(step.notes),
      estimatedMinutes: minutes !== null && minutes > 0 ? minutes : null,
    };
    const problem = check(ProjectStepInputDto, body);
    if (problem) return `${label}: ${problem}`;
    steps.push(body);
  }
  return steps;
}

function suppliesOf(raw: unknown, label: string): ProjectSupplyInput[] | string {
  const supplies: ProjectSupplyInput[] = [];
  for (const supply of records(raw).slice(0, LIMITS.suppliesPerProject)) {
    const name = str(supply.name);
    if (!name) continue;
    const cost = int(supply.costCents);
    const body: ProjectSupplyInput = {
      name,
      quantity: str(supply.quantity),
      costCents: cost !== null && cost > 0 ? cost : null,
    };
    const problem = check(ProjectSupplyInputDto, body);
    if (problem) return `${label}: ${problem}`;
    supplies.push(body);
  }
  return supplies;
}

/** The area and tags a proposal names, kept only when they are the household's. */
function listsOf(raw: Raw, facts: ProjectFacts, currentTagIds: string[] | null) {
  const named = listNames(raw, facts);
  const areaId = named.existingAreaId ?? str(raw.areaId);
  const tagIds = strs(raw.tagIds);
  return {
    areaId: areaId && facts.areaIds.has(areaId) ? areaId : null,
    tagIds:
      tagIds || named.existingTagIds.length
        ? [...new Set([...(tagIds ?? currentTagIds ?? []), ...named.existingTagIds])].filter((id) =>
            facts.tagIds.has(id),
          )
        : null,
    newAreaName: named.newAreaName,
    newTagNames: named.newTagNames,
  };
}

/** A parent that exists, and would make no loop and no tree too deep. */
function parentOf(raw: Raw, facts: ProjectFacts, id: string | null): string | null | 'bad' {
  const parentId = str(raw.parentProjectId);
  if (!parentId) return null;
  if (!facts.projects.has(parentId)) return 'bad';
  return parentProblem(facts.tree, id, parentId, LIMITS.projectDepth) ? 'bad' : parentId;
}

function toCreateProject(raw: Raw, heard: string, facts: ProjectFacts): ProjectProposal | string {
  const name = str(raw.name);
  if (!name) return `A new project had no name${heard ? `: "${heard}"` : ''}.`;
  const steps = stepsOf(raw.steps, name);
  if (typeof steps === 'string') return steps;
  const supplies = suppliesOf(raw.supplies, name);
  if (typeof supplies === 'string') return supplies;
  const lists = listsOf(raw, facts, null);
  const parentProjectId = parentOf(raw, facts, null);
  if (parentProjectId === 'bad') return `${name}: the project it is part of could not be used.`;
  const targetOn = str(raw.targetOn);
  const body: CreateProjectBody = {
    name,
    notes: str(raw.notes),
    status: member(raw.status, PROJECT_STATUSES) ?? 'PLANNED',
    areaId: lists.areaId,
    tagIds: lists.tagIds ?? [],
    parentProjectId,
    targetOn: targetOn && isISODate(targetOn) ? targetOn : null,
    steps,
    supplies,
  };
  const problem = check(CreateProjectDto, body);
  if (problem) return `${name}: ${problem}`;
  return {
    kind: 'create_project',
    id: randomUUID(),
    heard,
    body,
    // A new area only stands in for none: an existing one the model also chose wins.
    newAreaName: body.areaId ? null : lists.newAreaName,
    newTagNames: lists.newTagNames,
  };
}

function toUpdateProject(
  raw: Raw,
  heard: string,
  facts: ProjectFacts,
): ProjectProposal | string | null {
  const projectId = str(raw.projectId);
  const project = projectId ? facts.projects.get(projectId) : undefined;
  if (!projectId || !project) {
    return `Could not find the project to change${heard ? `: "${heard}"` : ''}.`;
  }
  const label = project.name;
  const changes: ProjectUpdates['changes'] = {};
  const name = str(raw.name);
  if (name && name !== project.name) changes.name = name;
  const notes = str(raw.notes);
  if (notes) changes.notes = notes;
  const status = member(raw.status, PROJECT_STATUSES);
  if (status && status !== project.status) changes.status = status;
  const lists = listsOf(raw, facts, project.tagIds);
  if (lists.areaId && lists.areaId !== project.areaId) changes.areaId = lists.areaId;
  if (lists.tagIds && [...lists.tagIds].sort().join() !== [...project.tagIds].sort().join()) {
    changes.tagIds = lists.tagIds;
  }
  // New tags join the tags the project keeps, so the full list goes with them.
  if (lists.newTagNames.length > 0 && !changes.tagIds) changes.tagIds = [...project.tagIds];
  const parentProjectId = parentOf(raw, facts, projectId);
  if (parentProjectId === 'bad') return `${label}: the project it is part of could not be used.`;
  if (parentProjectId && parentProjectId !== project.parentProjectId) {
    changes.parentProjectId = parentProjectId;
  }
  const targetOn = str(raw.targetOn);
  if (targetOn && isISODate(targetOn) && targetOn !== project.targetOn) changes.targetOn = targetOn;

  const addSteps = stepsOf(raw.steps, label);
  if (typeof addSteps === 'string') return addSteps;
  const addSupplies = suppliesOf(raw.supplies, label);
  if (typeof addSupplies === 'string') return addSupplies;

  const stepChanges: ProjectStepChange[] = [];
  for (const change of records(raw.stepChanges)) {
    const stepId = str(change.stepId);
    const step = stepId ? facts.steps.get(stepId) : undefined;
    if (!stepId || !step || step.projectId !== projectId) {
      return `${label}: one of the steps to change is not in this project.`;
    }
    const minutes = int(change.estimatedMinutes);
    const done = change.done === 'done' ? true : change.done === 'not_done' ? false : undefined;
    const stepName = str(change.name);
    const stepNotes = str(change.notes);
    const fields: Omit<ProjectStepChange, 'stepId'> = {
      ...(stepName ? { name: stepName } : {}),
      ...(stepNotes ? { notes: stepNotes } : {}),
      ...(minutes !== null && minutes > 0 ? { estimatedMinutes: minutes } : {}),
      ...(done !== undefined ? { done } : {}),
    };
    if (Object.keys(fields).length === 0) continue;
    const problem = check(UpdateProjectStepDto, fields);
    if (problem) return `${step.name}: ${problem}`;
    stepChanges.push({ stepId, ...fields });
  }

  const logNote = str(raw.logNote);
  const newAreaName = changes.areaId ? null : lists.newAreaName;
  const updates: ProjectUpdates = {
    changes,
    addSteps,
    stepChanges,
    addSupplies,
    logNote: logNote ? logNote.slice(0, LIMITS.projectText) : null,
  };
  const nothing =
    Object.keys(changes).length === 0 &&
    addSteps.length === 0 &&
    stepChanges.length === 0 &&
    addSupplies.length === 0 &&
    !updates.logNote &&
    !newAreaName &&
    lists.newTagNames.length === 0;
  if (nothing) return null;
  const problem = check(UpdateProjectDto, changes);
  if (problem) return `${label}: ${problem}`;
  return {
    kind: 'update_project',
    id: randomUUID(),
    heard,
    projectId,
    updates,
    newAreaName,
    newTagNames: lists.newTagNames,
  };
}

/**
 * Time someone says they spent. Without a time of day, it is placed to end
 * now when it was today, or from noon on an earlier day, and marked as a
 * guess for the person to check.
 */
function toLogTime(raw: Raw, heard: string, facts: ProjectFacts): ProjectProposal | string {
  const projectId = str(raw.projectId);
  const project = projectId ? facts.projects.get(projectId) : undefined;
  if (!projectId || !project) {
    return `Could not find the project the time was spent on${heard ? `: "${heard}"` : ''}.`;
  }
  const label = project.name;
  const minutes = int(raw.minutes);
  if (minutes === null || minutes <= 0) return `${label}: say how long it took.`;
  if (minutes > MAX_TIME_ENTRY_MINUTES) {
    return `${label}: one entry can be ${LIMITS.timeEntryHours} hours at most. Give each day separately.`;
  }
  const named = str(raw.memberId);
  if (named && !facts.memberIds.has(named))
    return `${label}: the person named is not in this household.`;
  const stepId = str(raw.stepId);
  const step = stepId ? facts.steps.get(stepId) : undefined;
  if (stepId && (!step || step.projectId !== projectId)) {
    return `${label}: that step is not in this project.`;
  }

  const date = str(raw.date) ?? facts.today;
  if (!isISODate(date)) return `${label}: the day is not a date.`;
  if (date > facts.today) return `${label}: time can't be logged on a day still to come.`;
  const startTime = str(raw.startTime);
  if (startTime && !HHMM.test(startTime)) return `${label}: the start time is not a time of day.`;

  const span = minutes * 60_000;
  let startedAt: Date;
  if (startTime) startedAt = zonedInstant(date, startTime, facts.timezone);
  // Ending now, to the minute, reads as a time someone would have written down.
  else if (date === facts.today)
    startedAt = new Date(Math.floor(facts.now.getTime() / 60_000) * 60_000 - span);
  else startedAt = zonedInstant(date, '12:00', facts.timezone);
  const endedAt = new Date(startedAt.getTime() + span);
  const problem = spanProblem(startedAt, endedAt, facts.now);
  if (problem)
    return `${label}: ${problem.message.charAt(0).toLowerCase()}${problem.message.slice(1)}.`;

  const body: CreateTimeEntryBody = {
    projectId,
    stepId: step ? stepId : null,
    memberId: named ?? facts.speakerId,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    note: null,
  };
  const invalid = check(CreateTimeEntryDto, body);
  if (invalid) return `${label}: ${invalid}`;
  return {
    kind: 'log_time',
    id: randomUUID(),
    heard,
    projectId,
    projectName: project.name,
    stepName: step?.name ?? null,
    body,
    timeGuessed: !startTime,
    newAreaName: null,
    newTagNames: [],
  };
}

/** A pending draft's fields, kept to plain values of a sensible size, for the model to see. */
function plainCopy(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.slice(0, 2000);
  if (depth > 3) return null;
  if (Array.isArray(value)) return value.slice(0, 60).map((v) => plainCopy(v, depth + 1));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 40)
        .map(([key, v]) => [key.slice(0, 40), plainCopy(v, depth + 1)]),
    );
  }
  return null;
}

/**
 * Reads the unsaved project proposals the browser sends back. As with chores,
 * they are shown to the model as context only, never saved. Drafts for a
 * project outside the household are dropped.
 */
export function readProjectDrafts(
  raw: readonly unknown[],
  facts: ProjectFacts,
): { pending: PendingProjectDraft[]; forModel: Record<string, unknown>[] } {
  const pending: PendingProjectDraft[] = [];
  const forModel: Record<string, unknown>[] = [];
  for (const draft of raw) {
    if (!isRecord(draft)) continue;
    const id = str(draft.id);
    if (!id || id.length > 64 || pending.some((d) => d.id === id)) continue;
    if (draft.kind === 'create_project') {
      pending.push({ id, kind: 'create_project', projectId: null });
      forModel.push({ id, action: 'create_project', ...(plainCopy(draft.body) as object) });
    } else if (draft.kind === 'update_project' || draft.kind === 'log_time') {
      const projectId = str(draft.projectId);
      if (!projectId || !facts.projects.has(projectId)) continue;
      pending.push({ id, kind: draft.kind, projectId });
      forModel.push({
        id,
        action: draft.kind,
        projectId,
        ...(plainCopy(draft.kind === 'update_project' ? draft.updates : draft.body) as object),
      });
    }
  }
  return { pending, forModel };
}

/**
 * Turns the model's answer about projects into proposals the household can
 * apply. Anything that names a record outside the household, or would not
 * save, becomes a note instead. A second change to the same project replaces
 * the pending one. Nothing here writes to the database.
 */
export function checkProjectAnswer(
  answer: unknown,
  facts: ProjectFacts,
  pending: readonly PendingProjectDraft[] = [],
): CheckedProjectAnswer {
  const notUnderstood: string[] = [];
  const proposals: CheckedProjectProposal[] = [];
  if (!isRecord(answer)) {
    return {
      reply: '',
      proposals,
      notUnderstood: ['The answer could not be read.'],
      suggestions: [],
    };
  }
  const pendingIds = new Set(pending.map((draft) => draft.id));
  const pendingUpdates = new Map(
    pending
      .filter((draft) => draft.kind === 'update_project' && draft.projectId)
      .map((draft) => [draft.projectId as string, draft.id]),
  );
  const replaced = new Set<string>();
  const updated = new Set<string>();
  for (const raw of records(answer.changes)) {
    if (proposals.length >= MAX_PROPOSALS) {
      notUnderstood.push(`Only the first ${MAX_PROPOSALS} changes are shown.`);
      break;
    }
    const heard = clip(str(raw.heard) ?? '');
    const result =
      raw.action === 'create_project'
        ? toCreateProject(raw, heard, facts)
        : raw.action === 'update_project'
          ? toUpdateProject(raw, heard, facts)
          : raw.action === 'log_time'
            ? toLogTime(raw, heard, facts)
            : null;
    if (result === null) continue;
    if (typeof result === 'string') {
      notUnderstood.push(clip(result));
      continue;
    }
    if (result.kind === 'update_project') {
      if (updated.has(result.projectId)) continue;
      updated.add(result.projectId);
    }
    let replaces = str(raw.replaces);
    if (replaces && !pendingIds.has(replaces)) replaces = null;
    if (!replaces && result.kind === 'update_project') {
      replaces = pendingUpdates.get(result.projectId) ?? null;
    }
    if (replaces && replaced.has(replaces)) replaces = null;
    if (replaces) replaced.add(replaces);
    proposals.push({ ...result, replaces });
  }
  return {
    reply: clip(str(answer.reply) ?? '', MAX_REPLY_LENGTH),
    proposals,
    notUnderstood: notUnderstood.slice(0, MAX_NOTES),
    suggestions: suggestionsOf(answer),
  };
}
