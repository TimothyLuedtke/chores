import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type {
  AssistantReplyDto,
  AssistantScope,
  ChoreDetailDto,
  CompletionResultDto,
  ProjectDetailDto,
  ProjectUpdates,
  TimeEntryDto,
} from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { recordError } from '@/lib/trail';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from '@/features/chores/mutations';
import { invalidateProjectData } from '@/features/projects/api';
import { AssistantSheet } from './AssistantSheet';
import {
  EMPTY,
  failedTurn,
  hasSomethingToSave,
  isOpen,
  isProjectCard,
  loadConversation,
  requestFor,
  saveConversation,
  userTurn,
  withCard,
  withReply,
  type Card,
  type ChoreCard,
  type Conversation,
  type ProjectCard,
} from './conversation';
import { hasNewNames, makeNewNames, withTags } from './newNames';
import { useAssistantStatus } from './status';

export interface OpenOptions {
  /** Chores unless said. Each scope keeps a conversation of its own. */
  scope?: AssistantScope;
  /** On a chore's page, the chore, so "this" means it. */
  focusChoreId?: string | null;
  /** On a project's page, the project, so "this" means it. */
  focusProjectId?: string | null;
  /** Starts listening at once and sends when the person pauses. */
  voice?: boolean;
  /** The page it opens over, when that is not the current one: the talk link goes to Today. */
  on?: string;
  /** A message to send at once, for a button that asks for something in particular. */
  ask?: string;
}

interface Assistant {
  /** Opens the conversation. */
  open: (options?: OpenOptions) => void;
  /** Goes up each time the assistant saves a change to a chore, so a form showing it can reload. */
  savesTo: (choreId: string) => number;
}

const AssistantContext = createContext<Assistant | null>(null);

/** Null outside the provider and when the server has no AI provider. */
export function useAssistant(): Assistant | null {
  return useContext(AssistantContext);
}

export interface AssistantControls {
  scope: AssistantScope;
  conversation: Conversation;
  focusChoreId: string | null;
  /** Opened to talk: listening starts by itself, and a pause sends. */
  voice: boolean;
  sending: boolean;
  send: (text: string) => void;
  retry: () => void;
  startOver: () => void;
  save: (cardId: string) => Promise<void>;
  saveAll: () => Promise<void>;
  /** Takes back a check-off saved from a card, which can then be saved again. */
  undo: (cardId: string) => Promise<void>;
  dismiss: (cardId: string) => void;
  /** Puts the person's own version of a card in its place. */
  edit: (cardId: string, change: Partial<Card>) => void;
}

/**
 * The assistant's conversation, kept in one place that stays mounted, so it
 * carries on across pages and survives a reload of the tab.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const status = useAssistantStatus();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { pathname } = useLocation();

  // The page the conversation was opened on. Following a link elsewhere closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [focusChoreId, setFocus] = useState<string | null>(null);
  // A message to send as the conversation opens, and the last one sent, so it goes once.
  const [opening, setOpening] = useState<{ id: string; text: string; focus: string | null } | null>(
    null,
  );
  const sentOpening = useRef<string | null>(null);
  const [voice, setVoice] = useState(false);
  const [scope, setScope] = useState<AssistantScope>('chores');
  const [focusProjectId, setFocusProject] = useState<string | null>(null);
  // Each scope keeps a conversation of its own.
  const [conversations, setConversations] = useState<Record<AssistantScope, Conversation>>(() => ({
    chores: loadConversation('chores'),
    projects: loadConversation('projects'),
  }));
  const conversation = conversations[scope];
  const [sending, setSending] = useState(false);
  const [saves, setSaves] = useState<Record<string, number>>({});
  // The latest of each, and the scope and project open, for work that finishes after a re-render.
  const all = useRef(conversations);
  const current = useRef({ scope, focusProjectId });
  useEffect(() => {
    current.current = { scope, focusProjectId };
  }, [scope, focusProjectId]);
  const latest = useMemo(
    () => ({
      get current() {
        return all.current[current.current.scope];
      },
    }),
    [],
  );

  const update = useCallback((next: (current: Conversation) => Conversation) => {
    const { scope: open } = current.current;
    const value = next(all.current[open]);
    all.current = { ...all.current, [open]: value };
    setConversations(all.current);
    saveConversation(value, open);
  }, []);

  // The chore is passed in, since a message sent as the conversation opens comes before its state.
  const ask = useCallback(
    async (focus: string | null) => {
      setSending(true);
      try {
        const reply = await api.post<AssistantReplyDto>('/assistant/messages', {
          ...requestFor(latest.current),
          scope: current.current.scope,
          ...(current.current.scope === 'projects'
            ? { focusProjectId: current.current.focusProjectId }
            : { focusChoreId: focus }),
        });
        update((current) => withReply(current, reply));
      } catch (error) {
        const message = errorMessage(error);
        recordError(message);
        update((current) => ({ ...current, turns: [...current.turns, failedTurn(message)] }));
      } finally {
        setSending(false);
      }
    },
    [update],
  );

  const send = useCallback(
    (text: string, focus: string | null = focusChoreId) => {
      const words = text.trim();
      if (!words || sending) return;
      update((current) => ({ ...current, turns: [...current.turns, userTurn(words)] }));
      void ask(focus);
    },
    [ask, focusChoreId, sending, update],
  );

  const retry = useCallback(() => {
    if (sending) return;
    update((current) => ({ ...current, turns: current.turns.filter((turn) => !turn.failed) }));
    void ask(focusChoreId);
  }, [ask, focusChoreId, sending, update]);

  /**
   * Saves a project card through the usual project and time endpoints. A
   * change to a project takes several requests: what is left of it after a
   * failure stays on the card, so trying again does not add anything twice.
   */
  const saveProjectCard = useCallback(
    async (proposed: ProjectCard) => {
      let card = proposed;
      if (card.kind !== 'log_time' && hasNewNames(card)) {
        const made = await makeNewNames(card);
        const ids: Partial<Card> =
          card.kind === 'create_project'
            ? {
                body: {
                  ...card.body,
                  areaId: made.areaId ?? card.body.areaId,
                  tagIds: withTags(card.body.tagIds, made.tagIds),
                },
              }
            : {
                updates: {
                  ...card.updates,
                  changes: {
                    ...card.updates.changes,
                    ...(made.areaId ? { areaId: made.areaId } : {}),
                    ...(made.tagIds.length
                      ? {
                          tagIds: withTags(
                            card.updates.changes.tagIds ?? card.current.tagIds,
                            made.tagIds,
                          ),
                        }
                      : {}),
                  },
                },
              };
        update((current) =>
          withCard(current, card.id, { ...ids, newAreaName: null, newTagNames: [] }),
        );
        void queryClient.invalidateQueries({ queryKey: qk.areas });
        void queryClient.invalidateQueries({ queryKey: qk.tags });
        const fresh = latest.current.cards[proposed.id] as ProjectCard | undefined;
        if (fresh) card = fresh;
      }
      if (card.kind === 'create_project') {
        const project = await api.post<ProjectDetailDto>('/projects', card.body);
        update((current) =>
          withCard(current, card.id, { status: 'saved', savedProjectId: project.id }),
        );
      } else if (card.kind === 'log_time') {
        const entry = await api.post<TimeEntryDto>('/time-entries', card.body);
        update((current) => withCard(current, card.id, { status: 'saved', timeEntryId: entry.id }));
      } else {
        const { projectId } = card;
        const left: ProjectUpdates = structuredClone(card.updates);
        try {
          if (Object.keys(left.changes).length > 0) {
            await api.patch(`/projects/${projectId}`, left.changes);
            left.changes = {};
          }
          while (left.addSteps.length > 0) {
            await api.post(`/projects/${projectId}/steps`, left.addSteps[0]);
            left.addSteps.shift();
          }
          while (left.stepChanges.length > 0) {
            const { stepId, ...fields } = left.stepChanges[0] as ProjectUpdates['stepChanges'][0];
            await api.patch(`/project-steps/${stepId}`, fields);
            left.stepChanges.shift();
          }
          while (left.addSupplies.length > 0) {
            await api.post(`/projects/${projectId}/supplies`, left.addSupplies[0]);
            left.addSupplies.shift();
          }
          if (left.logNote) {
            await api.post(`/projects/${projectId}/notes`, { text: left.logNote });
            left.logNote = null;
          }
        } catch (error) {
          update((current) => withCard(current, card.id, { updates: left }));
          throw error;
        }
        // The card keeps showing everything it saved.
        update((current) => withCard(current, card.id, { status: 'saved' }));
      }
    },
    [queryClient, update],
  );

  /** Saves one card through the usual chore or project endpoints. Resolves either way. */
  const saveOne = useCallback(
    async (cardId: string): Promise<boolean> => {
      let card = latest.current.cards[cardId];
      if (!card || !isOpen(card)) return false;
      update((current) => withCard(current, cardId, { status: 'saving', error: null }));
      try {
        if (isProjectCard(card)) {
          await saveProjectCard(card);
          return true;
        }
        if (card.kind !== 'complete' && hasNewNames(card)) {
          // The new area and tags come first, so the chore can name them.
          const made = await makeNewNames(card);
          const ids: Partial<Card> =
            card.kind === 'create'
              ? {
                  body: {
                    ...card.body,
                    areaId: made.areaId ?? card.body.areaId,
                    tagIds: withTags(card.body.tagIds, made.tagIds),
                  },
                }
              : {
                  changes: {
                    ...card.changes,
                    ...(made.areaId ? { areaId: made.areaId } : {}),
                    ...(made.tagIds.length
                      ? {
                          tagIds: withTags(card.changes.tagIds ?? card.current.tagIds, made.tagIds),
                        }
                      : {}),
                  },
                };
          // Made now, so trying again after a failure does not look for them twice.
          update((current) =>
            withCard(current, cardId, { ...ids, newAreaName: null, newTagNames: [] }),
          );
          void queryClient.invalidateQueries({ queryKey: qk.areas });
          void queryClient.invalidateQueries({ queryKey: qk.tags });
          card = (latest.current.cards[cardId] as ChoreCard | undefined) ?? card;
        }
        if (card.kind === 'create') {
          const chore = await api.post<ChoreDetailDto>('/chores', card.body);
          update((current) =>
            withCard(current, cardId, { status: 'saved', savedChoreId: chore.id }),
          );
        } else if (card.kind === 'complete') {
          // Names the occurrence the card was about: if someone checked it off
          // in the meantime, this one is refused instead of counted twice.
          const result = await api.post<CompletionResultDto>(
            `/chores/${card.choreId}/completions`,
            { ...card.body, occurrenceDueOn: card.current.state.dueOn },
          );
          update((current) =>
            withCard(current, cardId, { status: 'saved', completionId: result.completion.id }),
          );
        } else {
          const { choreId } = card;
          const chore = await api.patch<ChoreDetailDto>(`/chores/${choreId}`, card.changes);
          // A form showing this chore reloads from the saved version.
          queryClient.setQueryData(qk.chores.detail(choreId), chore);
          setSaves((counts) => ({ ...counts, [choreId]: (counts[choreId] ?? 0) + 1 }));
          update((current) => withCard(current, cardId, { status: 'saved' }));
        }
        return true;
      } catch (error) {
        const message = errorMessage(error);
        recordError(message);
        update((current) => withCard(current, cardId, { status: 'pending', error: message }));
        return false;
      }
    },
    [queryClient, saveProjectCard, update],
  );

  const refresh = useCallback(() => {
    void invalidateChoreData(queryClient);
    void invalidateProjectData(queryClient);
  }, [queryClient]);

  const save = useCallback(
    async (cardId: string) => {
      const card = latest.current.cards[cardId];
      if (card && (await saveOne(cardId))) {
        toast({
          message:
            card.kind === 'create' || card.kind === 'create_project'
              ? `Added: ${card.body.name}`
              : card.kind === 'complete'
                ? `Done: ${card.current.name}`
                : card.kind === 'log_time'
                  ? `Logged time on ${card.projectName}`
                  : 'Change saved',
        });
      }
      refresh();
    },
    [refresh, saveOne, toast],
  );

  // One at a time, in order, so a failure shows on its own card and the rest still save.
  const saveAll = useCallback(async () => {
    let saved = 0;
    for (const card of Object.values(latest.current.cards).filter(isOpen)) {
      if (!hasSomethingToSave(card)) continue;
      if (await saveOne(card.id)) saved += 1;
    }
    if (saved > 0) toast({ message: saved === 1 ? 'Saved 1 change' : `Saved ${saved} changes` });
    refresh();
  }, [refresh, saveOne, toast]);

  const undo = useCallback(
    async (cardId: string) => {
      const card = latest.current.cards[cardId];
      if (!card) return;
      try {
        if (card.kind === 'complete' && card.completionId) {
          await api.delete(`/completions/${card.completionId}`);
          update((current) =>
            withCard(current, cardId, { status: 'pending', completionId: null, error: null }),
          );
        } else if (card.kind === 'log_time' && card.timeEntryId) {
          await api.delete(`/time-entries/${card.timeEntryId}`);
          update((current) =>
            withCard(current, cardId, { status: 'pending', timeEntryId: null, error: null }),
          );
        }
      } catch (error) {
        const message = errorMessage(error);
        recordError(message);
        update((current) => withCard(current, cardId, { error: message }));
      }
      refresh();
    },
    [refresh, update],
  );

  const dismiss = useCallback(
    (cardId: string) => update((current) => withCard(current, cardId, { status: 'dismissed' })),
    [update],
  );

  const edit = useCallback(
    (cardId: string, change: Partial<Card>) =>
      update((current) => withCard(current, cardId, { ...change, edited: true, error: null })),
    [update],
  );

  const startOver = useCallback(() => update(() => EMPTY), [update]);

  const openWith = useCallback(
    (options?: OpenOptions) => {
      setScope(options?.scope ?? 'chores');
      setFocusProject(options?.focusProjectId ?? null);
      const focus = options?.focusChoreId ?? null;
      setFocus(focus);
      setVoice(options?.voice ?? false);
      setOpenOn(options?.on ?? pathname);
      if (options?.ask) {
        setOpening({ id: crypto.randomUUID(), text: options.ask, focus });
      }
    },
    [pathname],
  );

  const assistant = useMemo<Assistant | null>(
    () =>
      status.data?.available
        ? {
            open: openWith,
            savesTo: (choreId) => saves[choreId] ?? 0,
          }
        : null,
    [openWith, saves, status.data?.available],
  );

  useEffect(() => {
    if (!opening || sentOpening.current === opening.id || sending) return;
    sentOpening.current = opening.id;
    send(opening.text, opening.focus);
  }, [opening, send, sending]);

  return (
    <AssistantContext.Provider value={assistant}>
      {children}
      {assistant ? (
        <AssistantSheet
          open={openOn === pathname}
          onOpenChange={(open) => setOpenOn(open ? pathname : null)}
          controls={{
            scope,
            conversation,
            focusChoreId,
            voice,
            sending,
            send,
            retry,
            startOver,
            save,
            saveAll,
            undo,
            dismiss,
            edit,
          }}
        />
      ) : null}
    </AssistantContext.Provider>
  );
}
