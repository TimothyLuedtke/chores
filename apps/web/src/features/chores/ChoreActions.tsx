import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ChoreDto, CompletionResultDto, ISODate } from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDate } from '@/lib/dates';
import { useToast } from '@/components/Toast';
import { CheckOffSheet } from './CheckOffSheet';
import { SnoozeSheet } from './SnoozeSheet';
import { invalidateChoreData, type CheckOffInput } from './mutations';

/** The parts of a chore the actions need. Both the list rows and the chore page have them. */
export type ActionChore = Pick<ChoreDto, 'id' | 'name' | 'state' | 'estimatedMinutes'>;

interface ChoreActions {
  /** One press: "I did it, today". Says so, with an Undo. */
  checkOff: (chore: ActionChore) => void;
  /** Opens the sheet for anything else: someone else, together, another day, the minutes. */
  openCheckOff: (chore: ActionChore) => void;
  openSnooze: (chore: ActionChore) => void;
  stopSnoozing: (chore: ActionChore) => void;
  skip: (chore: ActionChore) => void;
  /** True while something is being done to this chore. */
  isBusy: (choreId: string) => boolean;
}

const ChoreActionsContext = createContext<ChoreActions | null>(null);

export function useChoreActions(): ChoreActions {
  const actions = useContext(ChoreActionsContext);
  if (!actions) throw new Error('useChoreActions must be used inside ChoreActionsProvider');
  return actions;
}

type SheetState = {
  kind: 'check' | 'snooze';
  chore: ActionChore;
  pending: boolean;
  error: unknown;
};

/**
 * Everything that can be done to a chore from a list or from its page, in one
 * place that stays mounted. A list row often disappears the moment its chore
 * is checked off, and the "Done" message with its Undo must outlive the row.
 */
export function ChoreActionsProvider({ children }: { children: ReactNode }) {
  const { member, today } = useSession();
  const lists = useHouseholdLists();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef(new Set<string>());
  const [sheet, setSheet] = useState<SheetState | null>(null);

  /**
   * Sends one change for a chore and refetches. Resolves to the result, or to
   * `undefined` after a failure, which is reported here unless `onError` takes it.
   */
  const send = useCallback(
    async <T,>(
      choreId: string,
      request: () => Promise<T>,
      onError?: (error: unknown) => void,
    ): Promise<T | undefined> => {
      // A second press while the first is on its way does nothing. A sheet is
      // told, so it does not sit waiting for an answer that is not coming.
      if (busyRef.current.has(choreId)) {
        onError?.(
          new Error('The last change to this chore is still being saved. Try again in a moment.'),
        );
        return undefined;
      }
      busyRef.current.add(choreId);
      setBusy(new Set(busyRef.current));
      try {
        const result = await request();
        await invalidateChoreData(queryClient);
        return result;
      } catch (error) {
        // The lists may be stale, which is often why the request was refused.
        void invalidateChoreData(queryClient);
        if (onError) onError(error);
        else {
          const alreadyDone = error instanceof ApiError && error.code === 'CONFLICT';
          toast({ message: errorMessage(error), tone: alreadyDone ? 'plain' : 'error' });
        }
        return undefined;
      } finally {
        busyRef.current.delete(choreId);
        setBusy(new Set(busyRef.current));
      }
    },
    [queryClient, toast],
  );

  const undoCompletion = useCallback(
    (chore: ActionChore, completionId: string) =>
      void send(chore.id, () => api.delete(`/completions/${completionId}`)),
    [send],
  );

  const complete = useCallback(
    async (
      chore: ActionChore,
      body: CheckOffInput['body'],
      onError?: (error: unknown) => void,
    ): Promise<boolean> => {
      const result = await send(
        chore.id,
        () =>
          api.post<CompletionResultDto>(`/chores/${chore.id}/completions`, {
            ...body,
            // Names the occurrence being checked off, so two people pressing
            // Done at the same moment record it once.
            occurrenceDueOn: chore.state.dueOn,
          }),
        onError,
      );
      if (!result) return false;
      toast({
        message: `Done: ${chore.name}`,
        action: { label: 'Undo', onClick: () => undoCompletion(chore, result.completion.id) },
      });
      return true;
    },
    [send, toast, undoCompletion],
  );

  const unsnooze = useCallback(
    (chore: ActionChore) => void send(chore.id, () => api.delete(`/chores/${chore.id}/snooze`)),
    [send],
  );

  const actions = useMemo<ChoreActions>(
    () => ({
      checkOff: (chore) => void complete(chore, undefined),
      openCheckOff: (chore) => setSheet({ kind: 'check', chore, pending: false, error: null }),
      openSnooze: (chore) => setSheet({ kind: 'snooze', chore, pending: false, error: null }),
      stopSnoozing: unsnooze,
      skip: (chore) =>
        void send(chore.id, () => api.post(`/chores/${chore.id}/skip`)).then((result) => {
          if (result === undefined) return;
          toast({
            message: `Skipped: ${chore.name}`,
            action: {
              label: 'Undo',
              onClick: () => void send(chore.id, () => api.delete(`/chores/${chore.id}/skip`)),
            },
          });
        }),
      isBusy: (choreId) => busy.has(choreId),
    }),
    [busy, complete, send, toast, unsnooze],
  );

  const closeSheet = () => setSheet(null);
  const sheetFailed = (error: unknown) =>
    setSheet((current) => (current ? { ...current, pending: false, error } : current));
  const sheetBusy = () =>
    setSheet((current) => (current ? { ...current, pending: true, error: null } : current));

  const submitCheckOff = async (chore: ActionChore, body: NonNullable<CheckOffInput['body']>) => {
    sheetBusy();
    if (await complete(chore, body, sheetFailed)) closeSheet();
  };

  const submitSnooze = async (chore: ActionChore, until: ISODate) => {
    sheetBusy();
    const result = await send(
      chore.id,
      () => api.put(`/chores/${chore.id}/snooze`, { until }),
      sheetFailed,
    );
    if (result === undefined) return;
    closeSheet();
    toast({
      message: `Snoozed until ${formatDate(until, 'long')}`,
      action: { label: 'Undo', onClick: () => unsnooze(chore) },
    });
  };

  return (
    <ChoreActionsContext.Provider value={actions}>
      {children}
      {sheet?.kind === 'check' ? (
        <CheckOffSheet
          key={sheet.chore.id}
          open
          onOpenChange={(open) => !open && closeSheet()}
          chore={sheet.chore}
          members={lists.activeMembers}
          meId={member.id}
          today={today}
          pending={sheet.pending}
          error={sheet.error}
          onSubmit={(body) => void submitCheckOff(sheet.chore, body)}
        />
      ) : null}
      {sheet?.kind === 'snooze' ? (
        <SnoozeSheet
          key={sheet.chore.id}
          open
          onOpenChange={(open) => !open && closeSheet()}
          chore={sheet.chore}
          today={today}
          pending={sheet.pending}
          error={sheet.error}
          onSubmit={(until) => void submitSnooze(sheet.chore, until)}
        />
      ) : null}
    </ChoreActionsContext.Provider>
  );
}
