import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type {
  AreaDto,
  CadencePresetDto,
  MeDto,
  MemberDto,
  ProjectDto,
  TagDto,
} from '@chores/shared';
import { SessionContext } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { ToastProvider } from '@/components/Toast';
import { ChoreActionsProvider } from '@/features/chores/ChoreActions';

export const TIM: MemberDto = {
  id: 'm-tim',
  displayName: 'Tim',
  role: 'ADMIN',
  targetSharePct: null,
  isActive: true,
  hasLogin: true,
};
export const TIMBERLY: MemberDto = {
  ...TIM,
  id: 'm-timberly',
  displayName: 'Timberly',
  role: 'MEMBER',
};
export const KID: MemberDto = {
  ...TIM,
  id: 'm-kid',
  displayName: 'Robin',
  role: 'MEMBER',
  hasLogin: false,
};

export const AREAS: AreaDto[] = [
  { id: 'a-kitchen', name: 'Kitchen', sortOrder: 0 },
  { id: 'a-bathroom', name: 'Bathroom', sortOrder: 1 },
];
export const TAGS: TagDto[] = [
  { id: 't-vacuum', name: 'vacuum' },
  { id: 't-dust', name: 'dust' },
];
export const PRESETS: CadencePresetDto[] = [
  { id: 'p-daily', name: 'Daily', intervalCount: 1, intervalUnit: 'DAY' },
  { id: 'p-monthly', name: 'Monthly', intervalCount: 1, intervalUnit: 'MONTH' },
];
export const PROJECTS: ProjectDto[] = [];

export const TODAY = '2026-10-07';

export const ME: MeDto = {
  user: { id: 'u-tim', email: 'tim@example.com', isAppOwner: true },
  member: TIM,
  household: { id: 'h-1', name: 'Maple Street', timezone: 'America/Chicago' },
  today: TODAY,
  apps: { chores: 'https://chores.example.com', projects: 'https://projects.example.com' },
};

interface Options {
  members?: MemberDto[];
  route?: string;
}

/**
 * Renders a component inside everything a signed-in screen expects: a router,
 * the session, toasts, and a query cache already holding the household's lists
 * so nothing reaches for the network.
 */
export function renderApp(
  ui: ReactElement,
  { members = [TIM, TIMBERLY], route = '/' }: Options = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(qk.me, ME);
  queryClient.setQueryData(qk.members, members);
  queryClient.setQueryData(qk.areas, AREAS);
  queryClient.setQueryData(qk.tags, TAGS);
  queryClient.setQueryData(qk.presets, PRESETS);
  queryClient.setQueryData(qk.projects, PROJECTS);

  // As a wrapper, the providers stay in place when a test re-renders with new props.
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <SessionContext.Provider value={ME}>
        <ToastProvider>
          <MemoryRouter initialEntries={[route]}>
            <ChoreActionsProvider>{children}</ChoreActionsProvider>
          </MemoryRouter>
        </ToastProvider>
      </SessionContext.Provider>
    </QueryClientProvider>
  );
  return { ...render(ui, { wrapper }), queryClient };
}
