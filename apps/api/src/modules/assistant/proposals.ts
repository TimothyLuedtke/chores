import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import {
  ASSIGNMENT_KINDS,
  INTERVAL_UNITS,
  LIMITS,
  RECURRENCE_BASES,
  REPEAT_KINDS,
  ROTATION_RULES,
  type AssistantChanges,
  type ChoreDto,
  type CreateChoreBody,
  type ISODate,
} from '@chores/shared';
import { AppError } from '../../common/errors.js';
import {
  normaliseChoreShape,
  type ChoreShape,
  type ChoreShapeInput,
} from '../chores/chore-rules.js';
import { CreateChoreDto, UpdateChoreDto } from '../chores/dto/chores.dto.js';

/** What the model's answer is checked against: the household as it is now. */
export interface HouseholdFacts {
  today: ISODate;
  memberIds: ReadonlySet<string>;
  areaIds: ReadonlySet<string>;
  tagIds: ReadonlySet<string>;
  /** Chores that are not archived, by id. */
  chores: ReadonlyMap<string, ChoreDto>;
}

export type CheckedProposal =
  | { kind: 'create'; id: string; heard: string; body: CreateChoreBody }
  | { kind: 'update'; id: string; heard: string; choreId: string; changes: AssistantChanges };

export interface CheckedAnswer {
  proposals: CheckedProposal[];
  notUnderstood: string[];
}

/** More than anyone says at once, and few enough to review on a phone. */
const MAX_PROPOSALS = 50;
const MAX_NOTES = 20;
const MAX_NOTE_LENGTH = 300;

const SCHEDULE_KEYS = [
  'startDate',
  'repeatKind',
  'intervalCount',
  'intervalUnit',
  'recurrenceBasis',
  'weekdays',
  'dayOfMonth',
  'nthWeek',
  'nthWeekday',
  'months',
] as const;
const ASSIGNMENT_KEYS = ['assignmentKind', 'ownerMemberId', 'rotationRule'] as const;

// The answer is untrusted JSON. These read one field and return null for
// anything that is not the expected type, and for the empty values ("", 0,
// and []) the model uses to mean "not said".
type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
const int = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value !== 0 ? value : null;
const nonEmpty = <T>(values: T[]): T[] | null => (values.length > 0 ? values : null);
const ints = (value: unknown): number[] | null =>
  Array.isArray(value)
    ? nonEmpty(value.filter((v): v is number => typeof v === 'number' && Number.isInteger(v)))
    : null;
const strs = (value: unknown): string[] | null =>
  Array.isArray(value) ? nonEmpty(value.map(str).filter((v): v is string => v !== null)) : null;
const member = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
const clip = (note: string) =>
  note.length > MAX_NOTE_LENGTH ? `${note.slice(0, MAX_NOTE_LENGTH - 1)}…` : note;

/** The first problem class-validator finds, as one plain sentence. */
function firstProblem(errors: ValidationError[]): string | null {
  for (const error of errors) {
    const message = Object.values(error.constraints ?? {})[0];
    if (message) return message;
    const nested = firstProblem(error.children ?? []);
    if (nested) return nested;
  }
  return null;
}

/** Runs the same checks the chore endpoints run, so a proposal that passes here saves. */
function check<T extends object>(dto: new () => T, body: object): string | null {
  const instance = plainToInstance(dto, body);
  return firstProblem(
    validateSync(instance, { whitelist: true, forbidNonWhitelisted: true, stopAtFirstError: true }),
  );
}

function shapeOrProblem(input: ChoreShapeInput): ChoreShape | string {
  try {
    return normaliseChoreShape(input);
  } catch (error) {
    if (error instanceof AppError) return error.message;
    throw error;
  }
}

function scheduleOf(shape: ChoreShape) {
  return {
    startDate: shape.startDate,
    repeatKind: shape.repeatKind,
    intervalCount: shape.intervalCount,
    intervalUnit: shape.intervalUnit,
    recurrenceBasis: shape.recurrenceBasis,
    weekdays: shape.weekdays,
    dayOfMonth: shape.dayOfMonth,
    nthWeek: shape.nthWeek,
    nthWeekday: shape.nthWeekday,
    months: shape.months,
  };
}

const rotationOf = (chore: ChoreDto) =>
  [...chore.rotation].sort((a, b) => a.position - b.position).map((entry) => entry.memberId);

/** The people fields, keeping only members of this household. */
function people(raw: Raw, facts: HouseholdFacts) {
  const owner = str(raw.ownerMemberId);
  return {
    assignmentKind: member(raw.assignmentKind, ASSIGNMENT_KINDS),
    ownerMemberId: owner && facts.memberIds.has(owner) ? owner : null,
    unknownOwner: owner !== null && !facts.memberIds.has(owner),
    rotationRule: member(raw.rotationRule, ROTATION_RULES),
    rotationMemberIds: strs(raw.rotationMemberIds)?.filter((id) => facts.memberIds.has(id)) ?? null,
  };
}

function schedule(raw: Raw) {
  return {
    startDate: str(raw.startDate),
    repeatKind: member(raw.repeatKind, REPEAT_KINDS),
    intervalCount: int(raw.intervalCount),
    intervalUnit: member(raw.intervalUnit, INTERVAL_UNITS),
    recurrenceBasis: member(raw.recurrenceBasis, RECURRENCE_BASES),
    weekdays: ints(raw.weekdays),
    dayOfMonth: int(raw.dayOfMonth),
    nthWeek: int(raw.nthWeek),
    nthWeekday: int(raw.nthWeekday),
    months: ints(raw.months),
  };
}

function toCreate(raw: Raw, heard: string, facts: HouseholdFacts): CheckedProposal | string {
  const name = str(raw.name);
  if (!name) return `A new chore had no name${heard ? `: "${heard}"` : ''}.`;
  const when = schedule(raw);
  const who = people(raw, facts);
  if (who.unknownOwner) return `${name}: the person named is not in this household.`;

  // A rotation with nobody left in it, or a fixed chore with nobody, is open to anyone instead.
  let assignmentKind = who.assignmentKind ?? 'ANYONE';
  if (assignmentKind === 'FIXED' && !who.ownerMemberId) assignmentKind = 'ANYONE';
  if (assignmentKind === 'ROTATING' && !who.rotationMemberIds?.length) assignmentKind = 'ANYONE';

  const shape = shapeOrProblem({
    ...when,
    startDate: when.startDate ?? facts.today,
    repeatKind: when.repeatKind ?? 'AS_NEEDED',
    weekdays: when.weekdays ?? [],
    months: when.months ?? [],
    assignmentKind,
    ownerMemberId: who.ownerMemberId,
    rotationRule: who.rotationRule,
    rotationMemberIds: who.rotationMemberIds ?? [],
  });
  if (typeof shape === 'string') return `${name}: ${shape}`;

  const areaId = str(raw.areaId);
  const subtasks = (strs(raw.subtasks) ?? [])
    .slice(0, LIMITS.subtasksPerChore)
    .map((subtaskName) => ({ name: subtaskName }));
  const body: CreateChoreBody = {
    name,
    notes: str(raw.notes),
    estimatedMinutes: int(raw.estimatedMinutes),
    areaId: areaId && facts.areaIds.has(areaId) ? areaId : null,
    tagIds: [...new Set(strs(raw.tagIds) ?? [])].filter((id) => facts.tagIds.has(id)),
    ...scheduleOf(shape),
    assignmentKind: shape.assignmentKind,
    ownerMemberId: shape.assignmentKind === 'FIXED' ? shape.ownerMemberId : null,
    rotationRule: shape.rotationRule,
    ...(shape.assignmentKind === 'ROTATING'
      ? { rotationMemberIds: shape.rotationMemberIds ?? [] }
      : {}),
    ...(subtasks.length > 0 ? { subtasks } : {}),
  };
  const problem = check(CreateChoreDto, body);
  if (problem) return `${name}: ${problem}`;
  return { kind: 'create', id: randomUUID(), heard, body };
}

function toUpdate(raw: Raw, heard: string, facts: HouseholdFacts): CheckedProposal | string | null {
  const choreId = str(raw.choreId);
  const chore = choreId ? facts.chores.get(choreId) : undefined;
  if (!choreId || !chore) {
    return `Could not find the chore to change${heard ? `: "${heard}"` : ''}.`;
  }
  const label = chore.name;
  const when = schedule(raw);
  const who = people(raw, facts);
  if (who.unknownOwner) return `${label}: the person named is not in this household.`;

  const changes: AssistantChanges = {};
  const name = str(raw.name);
  if (name) changes.name = name;
  const notes = str(raw.notes);
  if (notes) changes.notes = notes;
  const minutes = int(raw.estimatedMinutes);
  if (minutes !== null) changes.estimatedMinutes = minutes;
  const areaId = str(raw.areaId);
  if (areaId && facts.areaIds.has(areaId)) changes.areaId = areaId;
  const tagIds = strs(raw.tagIds);
  if (tagIds) changes.tagIds = [...new Set(tagIds)].filter((id) => facts.tagIds.has(id));

  // Keep only what differs from the chore as it is.
  const current: Record<string, unknown> = {
    ...chore,
    estimatedMinutes: chore.ownEstimatedMinutes,
  };
  const differs = (key: string, value: unknown) =>
    JSON.stringify(value) !== JSON.stringify(current[key]);
  for (const key of Object.keys(changes) as (keyof AssistantChanges)[]) {
    const value = key === 'tagIds' ? [...(changes.tagIds ?? [])].sort() : changes[key];
    const was = key === 'tagIds' ? [...chore.tagIds].sort() : current[key];
    if (JSON.stringify(value) === JSON.stringify(was)) delete changes[key];
  }

  const scheduleSaid = SCHEDULE_KEYS.some((key) => when[key] !== null && differs(key, when[key]));
  const rotationSaid =
    who.rotationMemberIds !== null &&
    who.rotationMemberIds.length > 0 &&
    JSON.stringify(who.rotationMemberIds) !== JSON.stringify(rotationOf(chore));
  const assignmentSaid =
    rotationSaid ||
    (who.assignmentKind !== null && who.assignmentKind !== chore.assignmentKind) ||
    (who.ownerMemberId !== null && who.ownerMemberId !== chore.ownerMemberId) ||
    (who.rotationRule !== null && who.rotationRule !== chore.rotationRule);

  if (scheduleSaid || assignmentSaid) {
    // The chore as it would be, checked whole, the same way the update endpoint checks it.
    const assignmentKind =
      who.assignmentKind ??
      (rotationSaid ? 'ROTATING' : who.ownerMemberId ? 'FIXED' : chore.assignmentKind);
    const shape = shapeOrProblem({
      startDate: when.startDate ?? chore.startDate,
      repeatKind: when.repeatKind ?? chore.repeatKind,
      intervalCount: when.intervalCount ?? chore.intervalCount,
      intervalUnit: when.intervalUnit ?? chore.intervalUnit,
      recurrenceBasis: when.recurrenceBasis ?? chore.recurrenceBasis,
      weekdays: when.weekdays ?? chore.weekdays,
      dayOfMonth: when.dayOfMonth ?? chore.dayOfMonth,
      nthWeek: when.nthWeek ?? chore.nthWeek,
      nthWeekday: when.nthWeekday ?? chore.nthWeekday,
      months: when.months ?? chore.months,
      assignmentKind,
      ownerMemberId: who.ownerMemberId ?? chore.ownerMemberId,
      rotationRule: who.rotationRule ?? chore.rotationRule,
      rotationMemberIds: rotationSaid ? who.rotationMemberIds : null,
    });
    if (typeof shape === 'string') return `${label}: ${shape}`;
    if (
      shape.assignmentKind === 'ROTATING' &&
      shape.rotationMemberIds === null &&
      chore.rotation.length === 0
    ) {
      return `${label}: say who takes turns.`;
    }
    // The schedule fields only mean something together, so a change to one
    // sends them all. The same goes for who does the chore.
    if (scheduleSaid) Object.assign(changes, scheduleOf(shape));
    if (assignmentSaid) {
      for (const key of ASSIGNMENT_KEYS) {
        (changes as Record<string, unknown>)[key] =
          key === 'ownerMemberId' && shape.assignmentKind !== 'FIXED' ? null : shape[key];
      }
      if (shape.rotationMemberIds !== null && shape.assignmentKind === 'ROTATING') {
        changes.rotationMemberIds = shape.rotationMemberIds;
      }
    }
  }

  if (Object.keys(changes).length === 0) return null;
  const problem = check(UpdateChoreDto, changes);
  if (problem) return `${label}: ${problem}`;
  return { kind: 'update', id: randomUUID(), heard, choreId, changes };
}

/**
 * Turns the model's answer into proposals the household can apply. Anything
 * that names a record outside the household, or would not save, becomes a
 * note instead. Nothing here writes to the database.
 */
export function checkAnswer(answer: unknown, facts: HouseholdFacts): CheckedAnswer {
  const notUnderstood: string[] = [];
  const proposals: CheckedProposal[] = [];
  if (!isRecord(answer)) return { proposals, notUnderstood: ['The answer could not be read.'] };

  const seen = new Set<string>();
  const changes = Array.isArray(answer.changes) ? answer.changes.filter(isRecord) : [];
  for (const raw of changes) {
    if (proposals.length >= MAX_PROPOSALS) {
      notUnderstood.push(
        `Only the first ${MAX_PROPOSALS} changes are shown. Add the rest afterwards.`,
      );
      break;
    }
    const heard = clip(str(raw.heard) ?? '');
    const action = raw.action === 'update' ? 'update' : raw.action === 'create' ? 'create' : null;
    if (!action) continue;
    const result = action === 'create' ? toCreate(raw, heard, facts) : toUpdate(raw, heard, facts);
    if (result === null) continue;
    if (typeof result === 'string') {
      notUnderstood.push(clip(result));
      continue;
    }
    if (result.kind === 'update') {
      if (seen.has(result.choreId)) continue;
      seen.add(result.choreId);
      if (strs(raw.subtasks)?.length) {
        notUnderstood.push(
          clip(`${facts.chores.get(result.choreId)?.name}: add steps on the chore's own page.`),
        );
      }
    }
    proposals.push(result);
  }

  const notes = Array.isArray(answer.notUnderstood) ? answer.notUnderstood : [];
  for (const note of notes) {
    const value = str(note);
    if (value) notUnderstood.push(clip(value));
  }
  return { proposals, notUnderstood: notUnderstood.slice(0, MAX_NOTES) };
}
