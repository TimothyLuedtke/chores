import { useQuery } from '@tanstack/react-query';
import type { AssistantStatusDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';

/** Whether the server has an AI provider. It only changes when the server restarts. */
export function useAssistantStatus() {
  return useQuery({
    queryKey: qk.assistant,
    queryFn: () => api.get<AssistantStatusDto>('/assistant'),
    staleTime: Infinity,
  });
}
