import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
  ComingUpStepDto,
  CopyProjectBody,
  ProjectSearchHitDto,
  ToBuyDto,
  CreateProjectBody,
  CreateProjectNoteBody,
  CreateProjectSupplyBody,
  CreateTimeEntryBody,
  ProjectDetailDto,
  ProjectNoteDto,
  ProjectStepDto,
  ProjectStepInput,
  ProjectSupplyDto,
  SplitTimeEntryBody,
  StartTimerBody,
  StartTimerDto,
  StopTimerBody,
  TimeEntryDto,
  TimeEntryQuery,
  TimersDto,
  UpdateProjectBody,
  UpdateProjectStepBody,
  UpdateProjectSupplyBody,
  UpdateTimeEntryBody,
} from '@chores/shared';
import { api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';

export function useComingUp(enabled = true) {
  return useQuery({
    queryKey: qk.projectsComingUp,
    queryFn: () => api.get<ComingUpStepDto[]>('/project-steps/coming-up'),
    enabled,
  });
}

export function useToBuy() {
  return useQuery({
    queryKey: qk.projectsToBuy,
    queryFn: () => api.get<ToBuyDto[]>('/project-supplies/to-buy'),
  });
}

/** Search inside projects. Asks only once there are two letters to look for. */
export function useProjectSearch(q: string) {
  const query = q.trim();
  return useQuery({
    queryKey: [...qk.projects, 'search', query],
    queryFn: () => api.get<ProjectSearchHitDto[]>(`/project-search?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2,
    staleTime: 30_000,
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: qk.projectDetail(id),
    queryFn: () => api.get<ProjectDetailDto>(`/projects/${id}`),
    enabled: id !== '',
  });
}

/** Running timers, with how far this device's clock is behind the server's. */
export interface Timers extends TimersDto {
  skewMs: number;
}

export function useTimers() {
  return useQuery({
    queryKey: qk.timers,
    queryFn: async (): Promise<Timers> => {
      const sent = Date.now();
      const timers = await api.get<TimersDto>('/timers');
      const received = Date.now();
      // The server read its clock about halfway through the round trip.
      return { ...timers, skewMs: Date.parse(timers.now) - (sent + received) / 2 };
    },
  });
}

export function useTimeEntries(query: TimeEntryQuery, enabled = true) {
  return useQuery({
    queryKey: qk.timeEntryList({ ...query }),
    queryFn: () => api.get<TimeEntryDto[]>('/time-entries', { ...query }),
    enabled,
  });
}

/** Refetches projects, timers, and time: a change to one shows in the others. */
export function invalidateProjectData(queryClient: QueryClient): Promise<unknown> {
  return Promise.all(
    [qk.projects, qk.timers, qk.timeEntries, qk.chores.all, qk.reports.all].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

function useProjectMutation<TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  onSuccess?: (result: TResult, queryClient: QueryClient) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (result) => onSuccess?.(result, queryClient),
    onSettled: () => void invalidateProjectData(queryClient),
  });
}

// -- Projects ---------------------------------------------------------------

export function useCreateProject() {
  return useProjectMutation((body: CreateProjectBody) =>
    api.post<ProjectDetailDto>('/projects', body),
  );
}

export function useCopyProject() {
  return useProjectMutation(({ id, body }: { id: string; body: CopyProjectBody }) =>
    api.post<ProjectDetailDto>(`/projects/${id}/copy`, body),
  );
}

export function useUpdateProject() {
  return useProjectMutation(({ id, body }: { id: string; body: UpdateProjectBody }) =>
    api.patch<ProjectDetailDto>(`/projects/${id}`, body),
  );
}

export function useSetRelated() {
  return useProjectMutation(({ id, projectIds }: { id: string; projectIds: string[] }) =>
    api.put<ProjectDetailDto>(`/projects/${id}/related`, { projectIds }),
  );
}

// -- Steps ------------------------------------------------------------------

export function useAddStep() {
  return useProjectMutation(({ projectId, body }: { projectId: string; body: ProjectStepInput }) =>
    api.post<ProjectStepDto>(`/projects/${projectId}/steps`, body),
  );
}

/** The project with one of its steps ticked or unticked, and the count to match. */
export function withStepDone(
  project: ProjectDetailDto,
  { id, done }: { id: string; done: boolean },
): ProjectDetailDto {
  const steps = project.steps.map((step) => (step.id === id ? { ...step, done } : step));
  return { ...project, steps, stepsDone: steps.filter((step) => step.done).length };
}

export function useUpdateStep() {
  return useProjectMutation(
    ({ id, body }: { id: string; body: UpdateProjectStepBody }) =>
      api.patch<ProjectStepDto>(`/project-steps/${id}`, body),
    // The saved tick shows without waiting for the project to be fetched again.
    (step, queryClient) =>
      queryClient.setQueryData<ProjectDetailDto>(
        qk.projectDetail(step.projectId),
        (project) => project && withStepDone(project, step),
      ),
  );
}

export function useDeleteStep() {
  return useProjectMutation((id: string) => api.delete(`/project-steps/${id}`));
}

export function useReorderSteps() {
  return useProjectMutation(({ projectId, stepIds }: { projectId: string; stepIds: string[] }) =>
    api.put<ProjectStepDto[]>(`/projects/${projectId}/steps/order`, { stepIds }),
  );
}

export function useMakeSubProject() {
  return useProjectMutation((stepId: string) =>
    api.post<ProjectDetailDto>(`/project-steps/${stepId}/sub-project`),
  );
}

// -- Supplies ---------------------------------------------------------------

export function useAddSupply() {
  return useProjectMutation(
    ({ projectId, body }: { projectId: string; body: CreateProjectSupplyBody }) =>
      api.post<ProjectSupplyDto>(`/projects/${projectId}/supplies`, body),
  );
}

/** The project with one of its supplies got or not. */
export function withSupplyHave(
  project: ProjectDetailDto,
  { id, have }: { id: string; have: boolean },
): ProjectDetailDto {
  return {
    ...project,
    supplies: project.supplies.map((supply) => (supply.id === id ? { ...supply, have } : supply)),
  };
}

export function useUpdateSupply() {
  return useProjectMutation(
    ({ id, body }: { id: string; body: UpdateProjectSupplyBody }) =>
      api.patch<ProjectSupplyDto>(`/project-supplies/${id}`, body),
    // The saved tick shows without waiting for the project to be fetched again.
    (supply, queryClient) =>
      queryClient.setQueryData<ProjectDetailDto>(
        qk.projectDetail(supply.projectId),
        (project) => project && withSupplyHave(project, supply),
      ),
  );
}

export function useDeleteSupply() {
  return useProjectMutation((id: string) => api.delete(`/project-supplies/${id}`));
}

// -- Log --------------------------------------------------------------------

export function useAddNote() {
  return useProjectMutation(
    ({ projectId, body }: { projectId: string; body: CreateProjectNoteBody }) =>
      api.post<ProjectNoteDto>(`/projects/${projectId}/notes`, body),
  );
}

export function useUpdateNote() {
  return useProjectMutation(({ id, text }: { id: string; text: string }) =>
    api.patch<ProjectNoteDto>(`/project-notes/${id}`, { text }),
  );
}

export function useDeleteNote() {
  return useProjectMutation((id: string) => api.delete(`/project-notes/${id}`));
}

// -- Time -------------------------------------------------------------------

export function useStartTimer() {
  return useProjectMutation((body: StartTimerBody) => api.post<StartTimerDto>('/timers', body));
}

export function useStopTimer() {
  return useProjectMutation((body: StopTimerBody = {}) =>
    api.post<TimeEntryDto>('/timers/stop', body),
  );
}

export function useCreateTimeEntry() {
  return useProjectMutation((body: CreateTimeEntryBody) =>
    api.post<TimeEntryDto>('/time-entries', body),
  );
}

export function useUpdateTimeEntry() {
  return useProjectMutation(({ id, body }: { id: string; body: UpdateTimeEntryBody }) =>
    api.patch<TimeEntryDto>(`/time-entries/${id}`, body),
  );
}

export function useSplitTimeEntry() {
  return useProjectMutation(({ id, body }: { id: string; body: SplitTimeEntryBody }) =>
    api.post<TimeEntryDto[]>(`/time-entries/${id}/split`, body),
  );
}

export function useDeleteTimeEntry() {
  return useProjectMutation((id: string) => api.delete(`/time-entries/${id}`));
}
