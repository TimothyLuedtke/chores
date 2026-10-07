import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  ChoreDetailDto,
  ChoreDto,
  CompletionDto,
  CompletionResultDto,
  CreateChoreBody,
  CreateCompletionBody,
  CreateSubtaskBody,
  ISODate,
  SubtaskDto,
  UpdateChoreBody,
  UpdateCompletionBody,
  UpdateSubtaskBody,
} from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { useToast } from '@/components/Toast';

/** Everything that depends on chores or their history. */
export function invalidateChoreData(queryClient: QueryClient): void {
  for (const queryKey of [qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

function useChoreMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => invalidateChoreData(queryClient),
  });
}

export interface CheckOffInput {
  chore: Pick<ChoreDto, 'id' | 'state'>;
  body?: Omit<CreateCompletionBody, 'occurrenceDueOn'>;
}

export function useCheckOffMutation() {
  return useChoreMutation(({ chore, body }: CheckOffInput) =>
    api.post<CompletionResultDto>(`/chores/${chore.id}/completions`, {
      ...body,
      // Names the occurrence being checked off, so two people pressing Done
      // at the same moment record it once.
      occurrenceDueOn: chore.state.dueOn,
    }),
  );
}

export function useUndoCompletion() {
  return useChoreMutation((completionId: string) => api.delete<ChoreDto>(`/completions/${completionId}`));
}

export function useUpdateCompletion() {
  return useChoreMutation(({ id, body }: { id: string; body: UpdateCompletionBody }) =>
    api.patch<CompletionDto>(`/completions/${id}`, body),
  );
}

export function useSkipMutation() {
  return useChoreMutation((choreId: string) => api.post<ChoreDto>(`/chores/${choreId}/skip`));
}

export function useUndoSkip() {
  return useChoreMutation((choreId: string) => api.delete<ChoreDto>(`/chores/${choreId}/skip`));
}

export function useSnoozeMutation() {
  return useChoreMutation(({ choreId, until }: { choreId: string; until: ISODate }) =>
    api.put<ChoreDto>(`/chores/${choreId}/snooze`, { until }),
  );
}

export function useUnsnooze() {
  return useChoreMutation((choreId: string) => api.delete<ChoreDto>(`/chores/${choreId}/snooze`));
}

export function useSuggestionMutation() {
  return useChoreMutation(({ choreId, accept }: { choreId: string; accept: boolean }) =>
    api.post<ChoreDto>(`/chores/${choreId}/suggestion/${accept ? 'accept' : 'dismiss'}`),
  );
}

export function useCreateChore() {
  return useChoreMutation((body: CreateChoreBody) => api.post<ChoreDetailDto>('/chores', body));
}

export function useUpdateChore() {
  return useChoreMutation(({ id, body }: { id: string; body: UpdateChoreBody }) =>
    api.patch<ChoreDetailDto>(`/chores/${id}`, body),
  );
}

export function useAddSubtask(choreId: string) {
  return useChoreMutation((body: CreateSubtaskBody) => api.post<SubtaskDto>(`/chores/${choreId}/subtasks`, body));
}

export function useUpdateSubtask() {
  return useChoreMutation(({ id, body }: { id: string; body: UpdateSubtaskBody }) =>
    api.patch<SubtaskDto>(`/subtasks/${id}`, body),
  );
}

export function useDeleteSubtask() {
  return useChoreMutation((id: string) => api.delete(`/subtasks/${id}`));
}

export function useReorderSubtasks(choreId: string) {
  return useChoreMutation((subtaskIds: string[]) =>
    api.put<SubtaskDto[]>(`/chores/${choreId}/subtasks/order`, { subtaskIds }),
  );
}

export function useTickSubtask() {
  return useChoreMutation(({ id, ticked }: { id: string; ticked: boolean }) =>
    ticked ? api.put<SubtaskDto>(`/subtasks/${id}/tick`) : api.delete<SubtaskDto>(`/subtasks/${id}/tick`),
  );
}

/**
 * Checks a chore off and says so, with an Undo. Used by every list: the
 * default is "I did it, today", and anything else goes through the sheet.
 */
export function useCheckOff() {
  const toast = useToast();
  const checkOff = useCheckOffMutation();
  const undo = useUndoCompletion();

  const run = (
    chore: Pick<ChoreDto, 'id' | 'name' | 'state'>,
    options: {
      body?: CheckOffInput['body'];
      onDone?: () => void;
      /** False when the caller shows the error itself, as a sheet does. */
      toastError?: boolean;
    } = {},
  ): void => {
    checkOff.mutate(
      { chore, body: options.body },
      {
        onSuccess: ({ completion }) => {
          options.onDone?.();
          toast({
            message: `Done: ${chore.name}`,
            action: {
              label: 'Undo',
              onClick: () =>
                undo.mutate(completion.id, {
                  onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
                }),
            },
          });
        },
        onError: (error) => {
          if (options.toastError === false) return;
          const already = error instanceof ApiError && error.code === 'CONFLICT';
          toast({ message: errorMessage(error), tone: already ? 'plain' : 'error' });
        },
      },
    );
  };

  return {
    run,
    /** The chore being checked off right now, if any. */
    pendingId: checkOff.isPending ? checkOff.variables?.chore.id : undefined,
    isPending: checkOff.isPending,
    error: checkOff.error,
    reset: checkOff.reset,
  };
}
