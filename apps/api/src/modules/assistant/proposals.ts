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
  isISODate,
  type AssistantChanges,
  type AssistantCompletion,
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
import { CreateCompletionDto } from '../activity/dto/activity.dto.js';
import { CreateChoreDto, UpdateChoreDto } from '../chores/dto/chores.dto.js';

/** What the model's answer is checked against: the household as it is now. */
export interface HouseholdFacts {
  today: ISODate;
  /** Who is talking: "I did it" means them. */
  speakerId: string;
  memberIds: ReadonlySet<string>;
  areaIds: ReadonlySet<string>;
  tagIds: ReadonlySet<string>;
  /** Area and tag ids by lower-case name, so a "new" one that already exists is reused. */
  areaByName?: ReadonlyMap<string, string>;
  tagByName?: ReadonlyMap<string, string>;
  /** Chores that are not archived, by id. */
  chores: ReadonlyMap<string, ChoreDto>;
}

/** An area and tags to create when a proposal is saved. */
interface NewNames {
  newAreaName: string | null;
  newTagNames: string[];
}

type Proposal =
  | ({ kind: 'create'; id: string; heard: string; body: CreateChoreBody } & NewNames)
  | ({
      kind: 'update';
      id: string;
      heard: string;
      choreId: string;
      changes: AssistantChanges;
    } & NewNames)
  | { kind: 'complete'; id: string; heard: string; choreId: string; body: AssistantCompletion };

export type CheckedProposal = Proposal & { replaces: string | null } & NewNames;

export interface CheckedAnswer {
  reply: string;
  proposals: CheckedProposal[];
  notUnderstood: string[];
  suggestions: string[];
}

/** An unsaved proposal still on screen, as far as the checks need to know. */
export interface PendingDraft {
  id: string;
  kind: 'create' | 'update' | 'complete';
  choreId: string | null;
}

/** More than anyone says at once, and few enough to review on a phone. */
export const MAX_PROPOSALS = 50;
export const MAX_NOTES = 20;
const MAX_NOTE_LENGTH = 300;
export const MAX_REPLY_LENGTH = 1000;
/** As many as fit on a phone above the text box, each short enough to read at a glance. */
const MAX_SUGGESTIONS = 3;
const MAX_SUGGESTION_LENGTH = 80;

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
export type Raw = Record<string, unknown>;
export const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
export const int = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value !== 0 ? value : null;
const nonEmpty = <T>(values: T[]): T[] | null => (values.length > 0 ? values : null);
const ints = (value: unknown): number[] | null =>
  Array.isArray(value)
    ? nonEmpty(value.filter((v): v is number => typeof v === 'number' && Number.isInteger(v)))
    : null;
export const strs = (value: unknown): string[] | null =>
  Array.isArray(value) ? nonEmpty(value.map(str).filter((v): v is string => v !== null)) : null;
export const member = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
export const clip = (note: string, max = MAX_NOTE_LENGTH) =>
  note.length > max ? `${note.slice(0, max - 1)}…` : note;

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
export function check<T extends object>(dto: new () => T, body: object): string | null {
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

function toCreate(raw: Raw, heard: string, facts: HouseholdFacts): Proposal | string {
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
  const named = listNames(raw, facts);
  const subtasks = (strs(raw.subtasks) ?? [])
    .slice(0, LIMITS.subtasksPerChore)
    .map((subtaskName) => ({ name: subtaskName }));
  const body: CreateChoreBody = {
    name,
    notes: str(raw.notes),
    estimatedMinutes: int(raw.estimatedMinutes),
    areaId: named.existingAreaId ?? (areaId && facts.areaIds.has(areaId) ? areaId : null),
    tagIds: [...new Set([...(strs(raw.tagIds) ?? []), ...named.existingTagIds])].filter((id) =>
      facts.tagIds.has(id),
    ),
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
  // A new area only stands in for none: an existing one the model also chose wins.
  const newAreaName = body.areaId ? null : named.newAreaName;
  return {
    kind: 'create',
    id: randomUUID(),
    heard,
    body,
    newAreaName,
    newTagNames: named.newTagNames,
  };
}

function toUpdate(raw: Raw, heard: string, facts: HouseholdFacts): Proposal | string | null {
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
  const named = listNames(raw, facts);
  const areaId = named.existingAreaId ?? str(raw.areaId);
  if (areaId && facts.areaIds.has(areaId)) changes.areaId = areaId;
  // Tags named here are the whole set the chore should have; new tags are added to it.
  const tagIds = strs(raw.tagIds);
  if (tagIds || named.existingTagIds.length) {
    changes.tagIds = [...new Set([...(tagIds ?? chore.tagIds), ...named.existingTagIds])].filter(
      (id) => facts.tagIds.has(id),
    );
  }
  const newAreaName = changes.areaId ? null : named.newAreaName;
  const newTagNames = named.newTagNames;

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

  // New tags join the tags the chore keeps, so the full list goes with them.
  if (newTagNames.length > 0 && !changes.tagIds) changes.tagIds = [...chore.tagIds];
  if (Object.keys(changes).length === 0 && !newAreaName) return null;
  const problem = check(UpdateChoreDto, changes);
  if (problem) return `${label}: ${problem}`;
  return { kind: 'update', id: randomUUID(), heard, choreId, changes, newAreaName, newTagNames };
}

const MAX_MINUTES = 24 * 60;
/** As long as an area or tag may be named. */
const MAX_LIST_NAME = 60;
/** New tags one chore may bring; more is a sign of a muddle, not organization. */
const MAX_NEW_TAGS = 3;

/**
 * The area and tags a proposal names that are not in the household yet. A
 * name that matches an existing one, whatever its case, is that one instead.
 */
export function listNames(raw: Raw, facts: Pick<HouseholdFacts, 'areaByName' | 'tagByName'>) {
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  const fit = (value: string | null) =>
    value && clean(value).length <= MAX_LIST_NAME ? clean(value) : null;

  const areaName = fit(str(raw.newAreaName));
  const existingArea = areaName ? facts.areaByName?.get(areaName.toLowerCase()) : undefined;

  const existingTagIds: string[] = [];
  const newTagNames: string[] = [];
  for (const name of (strs(raw.newTagNames) ?? []).map(fit)) {
    if (!name) continue;
    const id = facts.tagByName?.get(name.toLowerCase());
    if (id) existingTagIds.push(id);
    else if (!newTagNames.some((n) => n.toLowerCase() === name.toLowerCase()))
      newTagNames.push(name);
  }
  return {
    existingAreaId: existingArea ?? null,
    newAreaName: areaName && !existingArea ? areaName : null,
    existingTagIds,
    newTagNames: newTagNames.slice(0, MAX_NEW_TAGS),
  };
}

/**
 * A chore someone says is done. Who did it and when are checked here, against
 * the household and the chore's history, the same way the check-off endpoint
 * will check them when the person confirms.
 */
function toComplete(raw: Raw, heard: string, facts: HouseholdFacts): Proposal | string {
  const choreId = str(raw.choreId);
  const chore = choreId ? facts.chores.get(choreId) : undefined;
  if (!choreId || !chore) {
    return `Could not find the chore that was done${heard ? `: "${heard}"` : ''}.`;
  }
  const label = chore.name;
  if (chore.state.status === 'FINISHED') return `${label} is already finished.`;

  const named = strs(raw.doneBy) ?? [];
  const doneBy = [...new Set(named)].filter((id) => facts.memberIds.has(id));
  if (named.length > 0 && doneBy.length < new Set(named).size) {
    return `${label}: someone named is not in this household.`;
  }

  const doneOn = str(raw.doneOn) ?? facts.today;
  if (!isISODate(doneOn)) return `${label}: the day it was done is not a date.`;
  if (doneOn > facts.today) return `${label} can't be marked done on a day still to come.`;
  if (chore.state.lastDoneOn && doneOn < chore.state.lastDoneOn) {
    return `${label}: that day is before the last time it was done.`;
  }

  const minutes = int(raw.minutesTaken);
  const body: AssistantCompletion = {
    doneBy: doneBy.length > 0 ? doneBy : [facts.speakerId],
    doneOn,
    actualMinutes: minutes !== null && minutes > 0 && minutes <= MAX_MINUTES ? minutes : null,
  };
  const problem = check(CreateCompletionDto, body);
  if (problem) return `${label}: ${problem}`;
  return { kind: 'complete', id: randomUUID(), heard, choreId, body };
}

/** The fields a proposal can carry, which is all a pending draft may show the model. */
const DRAFT_FIELDS = [
  'name',
  'notes',
  'estimatedMinutes',
  'areaId',
  'tagIds',
  ...SCHEDULE_KEYS,
  ...ASSIGNMENT_KEYS,
  'rotationMemberIds',
  'doneBy',
  'doneOn',
  'actualMinutes',
] as const;

/** Copies the known fields of a draft, keeping only plain values of a sensible size. */
function draftFields(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {};
  const fields: Record<string, unknown> = {};
  const plain = (value: unknown) =>
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= 500);
  for (const key of DRAFT_FIELDS) {
    const value = raw[key];
    if (plain(value)) fields[key] = value;
    else if (Array.isArray(value) && value.length <= 60 && value.every(plain)) fields[key] = value;
  }
  if (Array.isArray(raw.subtasks)) {
    const names = raw.subtasks
      .slice(0, LIMITS.subtasksPerChore)
      .map((subtask) => (isRecord(subtask) ? str(subtask.name) : null))
      .filter((name): name is string => name !== null && name.length <= 120);
    if (names.length > 0) fields.subtasks = names;
  }
  return fields;
}

/** A draft's new area and tag names, as plain short strings. */
function draftNames(draft: Raw): Record<string, unknown> {
  const fit = (value: unknown) =>
    typeof value === 'string' && value.length <= MAX_LIST_NAME ? value : null;
  const area = fit(draft.newAreaName);
  const tags = Array.isArray(draft.newTagNames)
    ? draft.newTagNames
        .map(fit)
        .filter((name): name is string => name !== null)
        .slice(0, 10)
    : [];
  return { ...(area ? { newAreaName: area } : {}), ...(tags.length ? { newTagNames: tags } : {}) };
}

/**
 * Reads the unsaved proposals the browser sends back. They come from the
 * person's own screen, so they are only shown to the model as context, never
 * saved: what the model answers is checked like everything else. Drafts for a
 * chore outside the household are dropped.
 */
export function readDrafts(
  raw: readonly unknown[],
  facts: HouseholdFacts,
): { pending: PendingDraft[]; forModel: Record<string, unknown>[] } {
  const pending: PendingDraft[] = [];
  const forModel: Record<string, unknown>[] = [];
  for (const draft of raw) {
    if (!isRecord(draft)) continue;
    const id = str(draft.id);
    if (!id || id.length > 64 || pending.some((d) => d.id === id)) continue;
    if (draft.kind === 'create') {
      pending.push({ id, kind: 'create', choreId: null });
      forModel.push({ id, action: 'create', ...draftFields(draft.body), ...draftNames(draft) });
    } else if (draft.kind === 'update') {
      const choreId = str(draft.choreId);
      if (!choreId || !facts.chores.has(choreId)) continue;
      pending.push({ id, kind: 'update', choreId });
      forModel.push({
        id,
        action: 'update',
        choreId,
        ...draftFields(draft.changes),
        ...draftNames(draft),
      });
    } else if (draft.kind === 'complete') {
      const choreId = str(draft.choreId);
      if (!choreId || !facts.chores.has(choreId)) continue;
      pending.push({ id, kind: 'complete', choreId });
      // Named as the model writes it.
      const { actualMinutes, ...fields } = draftFields(draft.body);
      forModel.push({
        id,
        action: 'complete',
        choreId,
        ...fields,
        minutesTaken: actualMinutes ?? 0,
      });
    }
  }
  return { pending, forModel };
}

/**
 * Turns the model's answer into proposals the household can apply. Anything
 * that names a record outside the household, or would not save, becomes a
 * note instead. A proposal may take the place of one still pending; a second
 * change to a chore, or a second check-off of it, always replaces the pending
 * one. Nothing here writes to the database.
 */
export function checkAnswer(
  answer: unknown,
  facts: HouseholdFacts,
  pending: readonly PendingDraft[] = [],
): CheckedAnswer {
  const notUnderstood: string[] = [];
  const proposals: CheckedProposal[] = [];
  if (!isRecord(answer)) {
    return {
      reply: '',
      proposals,
      notUnderstood: ['The answer could not be read.'],
      suggestions: [],
    };
  }

  const pendingIds = new Set(pending.map((draft) => draft.id));
  // Keyed by what is proposed and for which chore: a change and a check-off
  // of the same chore can both be pending.
  const pendingFor = new Map(
    pending
      .filter((draft) => draft.choreId)
      .map((draft) => [`${draft.kind}:${draft.choreId}`, draft.id]),
  );
  const replaced = new Set<string>();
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
    const result =
      raw.action === 'create'
        ? toCreate(raw, heard, facts)
        : raw.action === 'update'
          ? toUpdate(raw, heard, facts)
          : raw.action === 'complete'
            ? toComplete(raw, heard, facts)
            : null;
    if (result === null) continue;
    if (typeof result === 'string') {
      notUnderstood.push(clip(result));
      continue;
    }
    if (result.kind !== 'create') {
      const key = `${result.kind}:${result.choreId}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    if (result.kind === 'update') {
      if (strs(raw.subtasks)?.length) {
        notUnderstood.push(
          clip(`${facts.chores.get(result.choreId)?.name}: add steps on the chore's own page.`),
        );
      }
    }
    let replaces = str(raw.replaces);
    if (replaces && !pendingIds.has(replaces)) replaces = null;
    if (!replaces && result.kind !== 'create') {
      replaces = pendingFor.get(`${result.kind}:${result.choreId}`) ?? null;
    }
    if (replaces && replaced.has(replaces)) replaces = null;
    if (replaces) replaced.add(replaces);
    proposals.push({ newAreaName: null, newTagNames: [], ...result, replaces });
  }

  const suggestions = suggestionsOf(answer);

  return {
    reply: clip(str(answer.reply) ?? '', MAX_REPLY_LENGTH),
    proposals,
    notUnderstood: notUnderstood.slice(0, MAX_NOTES),
    suggestions,
  };
}

/** Each is sent as the person's own words if tapped, so only short, distinct ones are kept. */
export function suggestionsOf(answer: Raw): string[] {
  return [
    ...new Set(
      (strs(answer.suggestions) ?? []).filter((text) => text.length <= MAX_SUGGESTION_LENGTH),
    ),
  ].slice(0, MAX_SUGGESTIONS);
}
