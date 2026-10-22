import type { ComponentType } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ChartColumn,
  Ellipsis,
  LayoutGrid,
  ListChecks,
  LogOut,
  Settings,
  Sparkles,
  Sun,
  Tags,
  Users,
  WifiOff,
  Layers,
  MessageSquareText,
} from 'lucide-react';
import { ApiError, api } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession } from '@/lib/data';
import { useOnline } from '@/lib/useOnline';
import { Avatar } from '@/components/Avatar';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Toast';
import { AssistantProvider } from '@/features/assistant/AssistantProvider';
import { FeedbackProvider } from '@/features/feedback/FeedbackProvider';
import { useFeedbackUnseen } from '@/features/feedback/FeedbackPage';
import { ChoreActionsProvider } from '@/features/chores/ChoreActions';
import { useAppUpdate } from './pwa';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean; strokeWidth?: number }>;
  end?: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { to: '/', label: 'Today', icon: Sun, end: true },
  { to: '/chores', label: 'Chores', icon: ListChecks },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/reports', label: 'Reports', icon: ChartColumn },
];

export const VIEW_NAV: NavItem[] = [
  { to: '/areas', label: 'By area', icon: LayoutGrid },
  { to: '/tags', label: 'By tag', icon: Tags },
  { to: '/as-needed', label: 'As needed', icon: Sparkles },
];

export const SETUP_NAV: NavItem[] = [
  { to: '/lists', label: 'Lists', icon: Layers },
  { to: '/household', label: 'Household', icon: Users },
  { to: '/feedback', label: 'Feedback', icon: MessageSquareText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/** A count of feedback others added or changed since you last looked, for the Feedback link. */
export function FeedbackBadge({ className }: { className?: string }) {
  const unseen = useFeedbackUnseen();
  if (unseen === 0) return null;
  return (
    <span
      className={cn(
        'tabular inline-flex min-w-5 items-center justify-center rounded-full bg-iron px-1.5 text-xs font-semibold text-slip',
        className,
      )}
    >
      {unseen}
      <span className="sr-only"> new</span>
    </span>
  );
}

const MORE_PATHS = ['/more', ...VIEW_NAV.map((i) => i.to), ...SETUP_NAV.map((i) => i.to)];

/** Signs out, forgets everything fetched, and returns to the sign-in screen. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  return useMutation({
    mutationFn: async () => {
      try {
        await api.post<void>('/auth/logout');
      } catch (error) {
        // Already signed out is as good as signed out.
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    },
    onSuccess: () => {
      queryClient.clear();
      void navigate('/login', { replace: true });
    },
    // Showing the sign-in screen while the session is still good would be a
    // lie, and on a shared device a risky one.
    onError: () =>
      toast({ message: 'Could not sign out. Check your connection and try again.', tone: 'error' }),
  });
}

function RailLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex h-10 items-center gap-3 rounded-md px-3 text-[0.9375rem] font-medium',
          isActive ? 'bg-cobalt-wash text-cobalt' : 'text-ink-soft hover:bg-sunken hover:text-ink',
        )
      }
    >
      <Icon aria-hidden size={18} />
      {item.label}
      {item.to === '/feedback' ? <FeedbackBadge className="ml-auto" /> : null}
    </NavLink>
  );
}

function SideRail() {
  const { member, household } = useSession();
  const { members } = useHouseholdLists();
  const signOut = useSignOut();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface lg:flex">
      <div className="px-5 pt-6 pb-5">
        <Brand />
        <p className="mt-1.5 truncate text-sm text-ink-soft">{household.name}</p>
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2.5">
        {MAIN_NAV.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
        <hr className="mx-3 my-2.5 border-line" />
        {VIEW_NAV.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
        <hr className="mx-3 my-2.5 border-line" />
        {SETUP_NAV.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
      </nav>
      <div className="flex items-center gap-2.5 border-t border-line px-4 py-3">
        <Avatar member={member} members={members.length ? members : [member]} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{member.displayName}</span>
        <button
          type="button"
          onClick={() => signOut.mutate()}
          className="inline-flex size-9 items-center justify-center rounded-md text-ink-soft hover:bg-sunken hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut aria-hidden size={18} />
        </button>
      </div>
    </aside>
  );
}

function TabBar() {
  const location = useLocation();
  const moreActive = MORE_PATHS.some(
    (path) => location.pathname === path || location.pathname.startsWith(`${path}/`),
  );
  const tab = (active: boolean) =>
    cn(
      'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold',
      active ? 'text-cobalt' : 'text-ink-faint',
    );
  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface lg:hidden"
    >
      <div className="mx-auto flex max-w-xl">
        {MAIN_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => tab(isActive)}
            >
              {({ isActive }) => (
                <>
                  <Icon aria-hidden size={22} strokeWidth={isActive ? 2.4 : 1.9} />
                  {item.label}
                </>
              )}
            </NavLink>
          );
        })}
        {/* A plain link: "More" also stands for the screens reached through it. */}
        <Link to="/more" className={tab(moreActive)} aria-current={moreActive ? 'page' : undefined}>
          <span className="relative">
            <Ellipsis aria-hidden size={22} strokeWidth={moreActive ? 2.4 : 1.9} />
            <FeedbackBadge className="absolute -top-1.5 -right-3 min-w-4 px-1 text-[0.625rem]" />
          </span>
          More
        </Link>
      </div>
    </nav>
  );
}

function Banners() {
  const online = useOnline();
  const applyUpdate = useAppUpdate();
  if (online && !applyUpdate) return null;
  return (
    <div className="sticky top-0 z-20">
      {!online ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-ochre-wash px-4 py-2 text-sm font-medium text-ochre"
        >
          <WifiOff aria-hidden size={16} />
          You are offline. Checking off and editing will work again when you reconnect.
        </div>
      ) : null}
      {applyUpdate ? (
        <div
          role="status"
          className="flex items-center justify-center gap-3 bg-cobalt-wash px-4 py-1.5 text-sm font-medium text-cobalt"
        >
          A new version of Chores is ready.
          <Button variant="quiet" size="sm" onClick={applyUpdate}>
            Reload
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The frame around every signed-in screen: navigation, banners, and the page itself. */
export function AppShell() {
  return (
    <ChoreActionsProvider>
      <FeedbackProvider>
        <AssistantProvider>
          <div className="min-h-dvh lg:pl-60">
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-sheet"
            >
              Skip to content
            </a>
            <SideRail />
            <Banners />
            <main id="main" className="pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
              <Outlet />
            </main>
            <TabBar />
            <ScrollRestoration />
          </div>
        </AssistantProvider>
      </FeedbackProvider>
    </ChoreActionsProvider>
  );
}
