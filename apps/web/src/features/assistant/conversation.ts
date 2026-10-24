import {
  LIMITS,
  type AssistantChanges,
  type AssistantDraftInput,
  type AssistantMessageInput,
  type AssistantProposalDto,
  type AssistantReplyDto,
  type AssistantScope,
  type ChoreDetailDto,
  type CreateChoreBody,
  type NewListNames,
  type ProjectUpdates,
} from '@chores/shared';
import { hasNewNames } from './newNames';
import { emptyChoreForm, type ChoreFormValues } from '@/features/chores/choreFormValues';

export type CardStatus = 'pending' | 'saving' | 'saved' | 'dismissed' | 'replaced';

/** A proposed new chore or change, shown as a card in the conversation. */
export type Card = AssistantProposalDto & {
  status: CardStatus;
  /** Why saving failed, the last time it was tried. */
  error: string | null;
  /** True once the person has changed it in the form. */
  edited: boolean;
  /** For a saved new chore, where it now lives. */
  savedChoreId: string | null;
  /** For a check-off that was saved, the completion, so it can be undone. */
  completionId: string | null;
  /** For a saved new project, where it now lives. */
  savedProjectId?: string | null;
  /** For time that was logged, the entry, so it can be undone. */
  timeEntryId?: string | null;
};

export type ChoreCard = Extract<Card, { kind: 'create' | 'update' | 'complete' }>;
export type ProjectCard = Extract<Card, { kind: 'create_project' | 'update_project' | 'log_time' }>;

export const isProjectCard = (card: Card): card is ProjectCard =>
  card.kind === 'create_project' || card.kind === 'update_project' || card.kind === 'log_time';

/** Whether a proposed change to a project still has anything in it. */
export const hasProjectUpdates = (updates: ProjectUpdates) =>
  Object.keys(updates.changes).length > 0 ||
  updates.addSteps.length > 0 ||
  updates.stepChanges.length > 0 ||
  updates.addSupplies.length > 0 ||
  Boolean(updates.logNote);

export interface Turn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** The cards an assistant turn proposed, in order. */
  cardIds: string[];
  /** What the assistant could not do, each as a short sentence. */
  notes: string[];
  /** For an assistant turn: short replies the person might send next, offered as one tap. */
  suggestions: string[];
  /** An assistant turn that is really an error, which is not sent back. */
  failed: boolean;
}

export interface Conversation {
  turns: Turn[];
  cards: Record<string, Card>;
}

export const EMPTY: Conversation = { turns: [], cards: {} };

const KEY = 'chores.assistant-conversation';
/** Each scope has a conversation of its own. Chores keeps the key it always had. */
const keyFor = (scope: AssistantScope) => (scope === 'chores' ? KEY : `${KEY}.${scope}`);

// Kept for this tab only, so it survives a reload or a trip to another page.
// Storage can be missing or full; the conversation then lasts until a reload.
export function loadConversation(scope: AssistantScope = 'chores'): Conversation {
  try {
    const raw = sessionStorage.getItem(keyFor(scope));
    if (!raw) return EMPTY;
    const saved = JSON.parse(raw) as Conversation;
    // Turns kept from before suggestions existed have none.
    return {
      ...saved,
      turns: saved.turns.map((turn) => ({ ...turn, suggestions: turn.suggestions ?? [] })),
    };
  } catch {
    return EMPTY;
  }
}

export function saveConversation(
  conversation: Conversation,
  scope: AssistantScope = 'chores',
): void {
  try {
    if (conversation.turns.length === 0) sessionStorage.removeItem(keyFor(scope));
    else sessionStorage.setItem(keyFor(scope), JSON.stringify(conversation));
  } catch {
    // Nothing to do: see above.
  }
}

const newId = () => crypto.randomUUID();

/** A card's new area and tags. Cards kept from before they existed have none. */
export const newNamesOf = (card: NewListNames) => ({
  newAreaName: card.newAreaName ?? null,
  newTagNames: card.newTagNames ?? [],
});

export function userTurn(text: string): Turn {
  return {
    id: newId(),
    role: 'user',
    text,
    cardIds: [],
    notes: [],
    suggestions: [],
    failed: false,
  };
}

export function failedTurn(text: string): Turn {
  return {
    id: newId(),
    role: 'assistant',
    text,
    cardIds: [],
    notes: [],
    suggestions: [],
    failed: true,
  };
}

export const isOpen = (card: Card) => card.status === 'pending';

/** A change with nothing left in it has nothing to save. */
export const hasSomethingToSave = (card: Card) =>
  card.kind === 'update'
    ? Object.keys(card.changes).length > 0 || hasNewNames(card)
    : card.kind === 'update_project'
      ? hasProjectUpdates(card.updates) || hasNewNames(card)
      : true;

/**
 * What to send with the next message: the latest turns, as many as fit the
 * limits, and every card still waiting to be saved.
 */
export function requestFor(conversation: Conversation): {
  messages: AssistantMessageInput[];
  drafts: AssistantDraftInput[];
} {
  const messages: AssistantMessageInput[] = [];
  let length = 0;
  for (let i = conversation.turns.length - 1; i >= 0; i--) {
    const turn = conversation.turns[i] as Turn;
    if (turn.failed) continue;
    if (messages.length >= LIMITS.assistantMessages) break;
    if (length + turn.text.length > LIMITS.assistantConversation) break;
    messages.unshift({ role: turn.role, text: turn.text });
    length += turn.text.length;
  }
  const drafts = Object.values(conversation.cards)
    .filter(isOpen)
    .slice(-LIMITS.assistantDrafts)
    .map((card): AssistantDraftInput => {
      switch (card.kind) {
        case 'create':
          return { id: card.id, kind: 'create', body: card.body, ...newNamesOf(card) };
        case 'update':
          return {
            id: card.id,
            kind: 'update',
            choreId: card.choreId,
            changes: card.changes,
            ...newNamesOf(card),
          };
        case 'complete':
          return { id: card.id, kind: 'complete', choreId: card.choreId, body: card.body };
        case 'create_project':
          return { id: card.id, kind: 'create_project', body: card.body, ...newNamesOf(card) };
        case 'update_project':
          return {
            id: card.id,
            kind: 'update_project',
            projectId: card.projectId,
            updates: card.updates,
            ...newNamesOf(card),
          };
        case 'log_time':
          return { id: card.id, kind: 'log_time', projectId: card.projectId, body: card.body };
      }
    });
  return { messages, drafts };
}

/** Adds the assistant's answer: its words, its new cards, and the cards they replace. */
export function withReply(conversation: Conversation, reply: AssistantReplyDto): Conversation {
  const cards = { ...conversation.cards };
  for (const proposal of reply.proposals) {
    const old = proposal.replaces ? cards[proposal.replaces] : undefined;
    if (old && isOpen(old)) cards[old.id] = { ...old, status: 'replaced' };
    cards[proposal.id] = {
      ...proposal,
      status: 'pending',
      error: null,
      edited: false,
      savedChoreId: null,
      completionId: null,
      savedProjectId: null,
      timeEntryId: null,
    };
  }
  const turn: Turn = {
    id: newId(),
    role: 'assistant',
    text: reply.reply,
    cardIds: reply.proposals.map((proposal) => proposal.id),
    notes: reply.notUnderstood,
    suggestions: reply.suggestions ?? [],
    failed: false,
  };
  return { turns: [...conversation.turns, turn], cards };
}

export function withCard(
  conversation: Conversation,
  id: string,
  change: Partial<Card>,
): Conversation {
  const card = conversation.cards[id];
  if (!card) return conversation;
  return {
    ...conversation,
    cards: { ...conversation.cards, [id]: { ...card, ...change } as Card },
  };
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
    onCalendar: body.onCalendar ?? blank.onCalendar,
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

/** The suggested replies to offer now: the latest turn's, when it is the assistant's. */
export function currentSuggestions(conversation: Conversation): string[] {
  const latest = conversation.turns.at(-1);
  return latest && latest.role === 'assistant' && !latest.failed ? latest.suggestions : [];
}
