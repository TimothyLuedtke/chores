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
import type { AssistantReplyDto, ChoreDetailDto, CompletionResultDto } from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { recordError } from '@/lib/trail';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from '@/features/chores/mutations';
import { AssistantSheet } from './AssistantSheet';
import {
  EMPTY,
  failedTurn,
  hasSomethingToSave,
  isOpen,
  loadConversation,
  requestFor,
  saveConversation,
  userTurn,
  withCard,
  withReply,
  type Card,
  type Conversation,
} from './conversation';
import { hasNewNames, makeNewNames, withTags } from './newNames';
import { useAssistantStatus } from './status';

export interface OpenOptions {
  /** On a chore's page, the chore, so "this" means it. */
  focusChoreId?: string | null;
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
  const [conversation, setConversation] = useState<Conversation>(loadConversation);
  const [sending, setSending] = useState(false);
  const [saves, setSaves] = useState<Record<string, number>>({});
  // The latest conversation, for work that finishes after a re-render.
  const latest = useRef(conversation);

  const update = useCallback((next: (current: Conversation) => Conversation) => {
    const value = next(latest.current);
    latest.current = value;
    setConversation(value);
    saveConversation(value);
  }, []);

  // The chore is passed in, since a message sent as the conversation opens comes before its state.
  const ask = useCallback(
    async (focus: string | null) => {
      setSending(true);
      try {
        const reply = await api.post<AssistantReplyDto>('/assistant/messages', {
          ...requestFor(latest.current),
          focusChoreId: focus,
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

  /** Saves one card through the usual chore endpoints. Resolves either way. */
  const saveOne = useCallback(
    async (cardId: string): Promise<boolean> => {
      let card = latest.current.cards[cardId];
      if (!card || !isOpen(card)) return false;
      update((current) => withCard(current, cardId, { status: 'saving', error: null }));
      try {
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
          card = latest.current.cards[cardId] ?? card;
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
    [queryClient, update],
  );

  const save = useCallback(
    async (cardId: string) => {
      const card = latest.current.cards[cardId];
      if (card && (await saveOne(cardId))) {
        toast({
          message:
            card.kind === 'create'
              ? `Added: ${card.body.name}`
              : card.kind === 'complete'
                ? `Done: ${card.current.name}`
                : 'Change saved',
        });
      }
      void invalidateChoreData(queryClient);
    },
    [queryClient, saveOne, toast],
  );

  // One at a time, in order, so a failure shows on its own card and the rest still save.
  const saveAll = useCallback(async () => {
    let saved = 0;
    for (const card of Object.values(latest.current.cards).filter(isOpen)) {
      if (!hasSomethingToSave(card)) continue;
      if (await saveOne(card.id)) saved += 1;
    }
    if (saved > 0) toast({ message: saved === 1 ? 'Saved 1 change' : `Saved ${saved} changes` });
    void invalidateChoreData(queryClient);
  }, [queryClient, saveOne, toast]);

  const undo = useCallback(
    async (cardId: string) => {
      const card = latest.current.cards[cardId];
      if (!card || card.kind !== 'complete' || !card.completionId) return;
      try {
        await api.delete(`/completions/${card.completionId}`);
        update((current) =>
          withCard(current, cardId, { status: 'pending', completionId: null, error: null }),
        );
      } catch (error) {
        const message = errorMessage(error);
        recordError(message);
        update((current) => withCard(current, cardId, { error: message }));
      }
      void invalidateChoreData(queryClient);
    },
    [queryClient, update],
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

  const assistant = useMemo<Assistant | null>(
    () =>
      status.data?.available
        ? {
            open: (options) => {
              const focus = options?.focusChoreId ?? null;
              setFocus(focus);
              setVoice(options?.voice ?? false);
              setOpenOn(options?.on ?? pathname);
              if (options?.ask) {
                setOpening({ id: crypto.randomUUID(), text: options.ask, focus });
              }
            },
            savesTo: (choreId) => saves[choreId] ?? 0,
          }
        : null,
    [pathname, saves, status.data?.available],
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
