import type {
  AssistantChanges,
  AssistantProposalDto,
  AssistantResultDto,
  ChoreDetailDto,
  CreateChoreBody,
} from '@chores/shared';
import { emptyChoreForm, type ChoreFormValues } from '@/features/chores/choreFormValues';

/** A proposal on the review screen, with what the person decided about it. */
export type Draft = AssistantProposalDto & {
  /** Unticked drafts are left out when the rest are applied. */
  include: boolean;
  /** Saved, either from the review screen or from the chore form. */
  applied: boolean;
  /** Why saving it failed, the last time it was tried. */
  error: string | null;
};

export interface DraftSet {
  /** The words the drafts came from, so they can be changed and read again. */
  text: string;
  drafts: Draft[];
  notUnderstood: string[];
}

const KEY = 'chores.assistant-drafts';

// Drafts are kept for this tab only, so they survive a trip to the chore form
// and back. Storage can be missing or full; the review screen then simply
// forgets drafts when it is left.
export function loadDrafts(): DraftSet | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as DraftSet) : null;
  } catch {
    return null;
  }
}

export function saveDrafts(set: DraftSet | null): void {
  try {
    if (set) sessionStorage.setItem(KEY, JSON.stringify(set));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to do: see above.
  }
}

export function draftSetFrom(text: string, result: AssistantResultDto): DraftSet {
  return {
    text,
    drafts: result.proposals.map((proposal) => ({
      ...proposal,
      include: true,
      applied: false,
      error: null,
    })),
    notUnderstood: result.notUnderstood,
  };
}

export function findDraft(id: string): Draft | null {
  return loadDrafts()?.drafts.find((draft) => draft.id === id) ?? null;
}

/** Records that a draft was saved from the chore form. */
export function markApplied(id: string): void {
  const set = loadDrafts();
  if (!set) return;
  saveDrafts({
    ...set,
    drafts: set.drafts.map((draft) =>
      draft.id === id ? { ...draft, applied: true, error: null } : draft,
    ),
  });
}

/** A chore as it would be after the proposed changes, for showing and for the edit form. */
export function withChanges(chore: ChoreDetailDto, changes: AssistantChanges): ChoreDetailDto {
  const { rotationMemberIds, ...fields } = changes;
  const defined = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
  return {
    ...chore,
    ...defined,
    ownEstimatedMinutes:
      changes.estimatedMinutes === undefined ? chore.ownEstimatedMinutes : changes.estimatedMinutes,
    rotation: rotationMemberIds
      ? rotationMemberIds.map((memberId, position) => ({ memberId, position }))
      : chore.rotation,
  };
}

/** A proposed new chore as the chore form's values. */
export function bodyToForm(body: CreateChoreBody): ChoreFormValues {
  const blank = emptyChoreForm(body.startDate);
  const number = (value: number | null | undefined, fallback: string) =>
    value === null || value === undefined ? fallback : String(value);
  return {
    ...blank,
    name: body.name,
    notes: body.notes ?? '',
    estimatedMinutes: number(body.estimatedMinutes, ''),
    areaId: body.areaId ?? '',
    projectId: body.projectId ?? '',
    tagIds: body.tagIds ?? [],
    startDate: body.startDate,
    repeatKind: body.repeatKind,
    intervalCount: number(body.intervalCount, blank.intervalCount),
    intervalUnit: body.intervalUnit ?? blank.intervalUnit,
    recurrenceBasis: body.recurrenceBasis ?? blank.recurrenceBasis,
    weekdays: body.weekdays ?? [],
    dayOfMonth: number(body.dayOfMonth, blank.dayOfMonth),
    nthWeek: number(body.nthWeek, blank.nthWeek),
    nthWeekday: number(body.nthWeekday, blank.nthWeekday),
    limitMonths: (body.months ?? []).length > 0,
    months: body.months ?? [],
    assignmentKind: body.assignmentKind,
    ownerMemberId: body.ownerMemberId ?? '',
    rotationRule: body.rotationRule ?? 'IN_TURN',
    rotationMemberIds: body.rotationMemberIds ?? [],
    subtasks: (body.subtasks ?? []).map((subtask) => ({
      name: subtask.name,
      notes: subtask.notes ?? '',
      estimatedMinutes: number(subtask.estimatedMinutes, ''),
    })),
  };
}

/** Where the full chore form opens for a draft. */
export function draftFormPath(draft: Draft): string {
  return draft.kind === 'create'
    ? `/chores/new?draft=${draft.id}`
    : `/chores/${draft.choreId}/edit?draft=${draft.id}`;
}
