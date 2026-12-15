import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  ChoreDetailDto,
  ChoreDto,
  CompletionDto,
  CreateChoreBody,
  CreateCompletionBody,
  CreateSubtaskBody,
  SubtaskDto,
  UpdateChoreBody,
  UpdateCompletionBody,
  UpdateSubtaskBody,
} from '@chores/shared';
import { api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';

/** Refetches everything that depends on chores or their history. Resolves once what is on screen is fresh. */
export function invalidateChoreData(queryClient: QueryClient): Promise<unknown> {
  return Promise.all(
    [qk.chores.all, qk.views.all, qk.calendar.all, qk.reports.all].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

function useChoreMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => void invalidateChoreData(queryClient),
  });
}

/** What a check-off can say beyond "I did it, today". The occurrence is added when it is sent. */
export interface CheckOffInput {
  body?: Omit<CreateCompletionBody, 'occurrenceDueOn'>;
}

export function useUndoCompletion() {
  return useChoreMutation((completionId: string) =>
    api.delete<ChoreDto>(`/completions/${completionId}`),
  );
}

export function useUpdateCompletion() {
  return useChoreMutation(({ id, body }: { id: string; body: UpdateCompletionBody }) =>
    api.patch<CompletionDto>(`/completions/${id}`, body),
  );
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
  return useChoreMutation((body: CreateSubtaskBody) =>
    api.post<SubtaskDto>(`/chores/${choreId}/subtasks`, body),
  );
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

/** The chore with one of its parts ticked or unticked, and the count to match. */
export function withTick(
  chore: ChoreDetailDto,
  { id, ticked }: { id: string; ticked: boolean },
): ChoreDetailDto {
  const subtasks = chore.subtasks.map((subtask) =>
    subtask.id === id ? { ...subtask, ticked } : subtask,
  );
  return {
    ...chore,
    subtasks,
    subtasksTicked: subtasks.filter((subtask) => subtask.ticked).length,
  };
}

export function useTickSubtask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ticked }: { id: string; choreId: string; ticked: boolean }) =>
      ticked
        ? api.put<SubtaskDto>(`/subtasks/${id}/tick`)
        : api.delete<SubtaskDto>(`/subtasks/${id}/tick`),
    // A tick shows at once. If the server refuses it, the refetch below puts it back.
    onMutate: async ({ id, choreId, ticked }) => {
      const queryKey = qk.chores.detail(choreId);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<ChoreDetailDto>(
        queryKey,
        (chore) => chore && withTick(chore, { id, ticked }),
      );
    },
    onSettled: () => void invalidateChoreData(queryClient),
  });
}
