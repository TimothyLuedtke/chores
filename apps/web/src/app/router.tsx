import { useEffect, type ComponentType } from 'react';
import {
  createBrowserRouter,
  isRouteErrorResponse,
  Link,
  useLocation,
  useRouteError,
  type RouteObject,
} from 'react-router';
import { useSession } from '@/lib/data';
import { LoginPage } from '@/features/auth/LoginPage';
import { ResetPage } from '@/features/auth/ResetPage';
import { SignupPage } from '@/features/auth/SignupPage';
import { TalkPage } from '@/features/assistant/TalkPage';
import { TodayPage } from '@/features/today/TodayPage';
import { AppShell } from './AppShell';
import { APP, type AppName } from './appHead';
import { RedirectIfSignedIn, RequireSession } from './SessionGate';

function RouteError() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col justify-center px-6 py-16">
      <h1 className="text-2xl">
        {missing ? 'There is no page at this address' : 'This screen hit a problem'}
      </h1>
      <p className="mt-2 text-ink-soft">
        {missing
          ? 'The link may be old, or the chore may have been removed.'
          : 'Reload the page. If it keeps happening, the chore list still works.'}
      </p>
      <p className="mt-5 flex gap-5 font-semibold text-cobalt">
        <Link to="/" className="underline underline-offset-4">
          Go to Today
        </Link>
        {!missing ? (
          <button
            type="button"
            className="underline underline-offset-4"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        ) : null}
      </p>
    </div>
  );
}

/** An old Projects link on the Chores address, sent on to Projects' own address. */
function ToProjects() {
  const { apps } = useSession();
  const { pathname, search } = useLocation();
  const target = apps.projects
    ? `${apps.projects}${pathname.replace(/^\/projects/, '') || '/'}${search}`
    : null;
  useEffect(() => {
    if (target) window.location.replace(target);
  }, [target]);
  return target ? null : <NotFound />;
}

/**
 * Chore pages Projects does not have (the list, a new chore, editing one) are
 * Chores': sent on to its address, where they open as they would there.
 */
function ToChores() {
  const { apps } = useSession();
  const { pathname, search } = useLocation();
  const target = `${apps.chores.replace(/\/$/, '')}${pathname}${search}`;
  useEffect(() => {
    window.location.replace(target);
  }, [target]);
  return null;
}

function NotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-2xl">There is no page at this address</h1>
      <p className="mt-2 text-ink-soft">The link may be old, or the chore may have been removed.</p>
      <p className="mt-5">
        <Link to="/" className="font-semibold text-cobalt underline underline-offset-4">
          Go to Today
        </Link>
      </p>
    </div>
  );
}

const lazyPage =
  <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): RouteObject['lazy'] =>
  () =>
    load().then((m) => ({ Component: m[name] }));

/** Screens both apps have: an account and household are shared between them. */
const SHARED_ROUTES: RouteObject[] = [
  { path: '/more', lazy: lazyPage(() => import('@/features/settings/MorePage'), 'MorePage') },
  {
    path: '/settings',
    lazy: lazyPage(() => import('@/features/settings/SettingsPage'), 'SettingsPage'),
  },
  {
    path: '/household',
    lazy: lazyPage(() => import('@/features/settings/HouseholdPage'), 'HouseholdPage'),
  },
  {
    path: '/feedback',
    lazy: lazyPage(() => import('@/features/feedback/FeedbackPage'), 'FeedbackPage'),
  },
  { path: '/lists', lazy: lazyPage(() => import('@/features/settings/ListsPage'), 'ListsPage') },
  { path: '*', element: <NotFound /> },
];

const CHORES_ROUTES: RouteObject[] = [
  { path: '/', element: <TodayPage /> },
  { path: '/talk', element: <TalkPage /> },
  {
    path: '/chores',
    lazy: lazyPage(() => import('@/features/chores/ChoreListPage'), 'ChoreListPage'),
  },
  {
    path: '/chores/new',
    lazy: lazyPage(() => import('@/features/chores/ChoreFormPage'), 'NewChorePage'),
  },
  {
    path: '/chores/:id',
    lazy: lazyPage(() => import('@/features/chores/ChoreDetailPage'), 'ChoreDetailPage'),
  },
  {
    path: '/chores/:id/edit',
    lazy: lazyPage(() => import('@/features/chores/ChoreFormPage'), 'EditChorePage'),
  },
  { path: '/areas', lazy: lazyPage(() => import('@/features/areas/AreasPage'), 'AreasPage') },
  { path: '/tags', lazy: lazyPage(() => import('@/features/areas/TagsPage'), 'TagsPage') },
  {
    path: '/as-needed',
    lazy: lazyPage(() => import('@/features/areas/AsNeededPage'), 'AsNeededPage'),
  },
  {
    path: '/calendar',
    lazy: lazyPage(() => import('@/features/calendar/CalendarPage'), 'CalendarPage'),
  },
  {
    path: '/reports',
    lazy: lazyPage(() => import('@/features/reports/ReportsPage'), 'ReportsPage'),
  },
  // Projects used to live here; old links and home-screen icons go to its own address.
  { path: '/projects/*', element: <ToProjects /> },
];

/** Projects, at the root of its own address. */
const PROJECTS_ROUTES: RouteObject[] = [
  {
    path: '/',
    lazy: lazyPage(() => import('@/features/projects/ProjectsListPage'), 'ProjectsListPage'),
  },
  {
    path: '/new',
    lazy: lazyPage(() => import('@/features/projects/ProjectFormPage'), 'NewProjectPage'),
  },
  { path: '/time', lazy: lazyPage(() => import('@/features/projects/TimePage'), 'TimePage') },
  // Today and the calendar, shared with Chores: chores and project steps together.
  { path: '/today', element: <TodayPage /> },
  {
    path: '/calendar',
    lazy: lazyPage(() => import('@/features/calendar/CalendarPage'), 'CalendarPage'),
  },
  // A chore opens here as it does in Chores; anything that changes it is Chores'.
  {
    path: '/chores/:id',
    lazy: lazyPage(() => import('@/features/chores/ChoreDetailPage'), 'ChoreDetailPage'),
  },
  { path: '/chores', element: <ToChores /> },
  { path: '/chores/new', element: <ToChores /> },
  { path: '/chores/:id/edit', element: <ToChores /> },
  {
    path: '/areas',
    lazy: lazyPage(() => import('@/features/projects/ProjectsByListPage'), 'ProjectsByAreaPage'),
  },
  {
    path: '/tags',
    lazy: lazyPage(() => import('@/features/projects/ProjectsByListPage'), 'ProjectsByTagPage'),
  },
  {
    path: '/to-buy',
    lazy: lazyPage(() => import('@/features/projects/ToBuyPage'), 'ToBuyPage'),
  },
  {
    path: '/reports',
    lazy: lazyPage(() => import('@/features/reports/ReportsPage'), 'ReportsPage'),
  },
  {
    path: '/:id',
    lazy: lazyPage(() => import('@/features/projects/ProjectPage'), 'ProjectPage'),
  },
  {
    path: '/:id/edit',
    lazy: lazyPage(() => import('@/features/projects/ProjectFormPage'), 'EditProjectPage'),
  },
];

export function routesFor(app: AppName): RouteObject[] {
  return [
    {
      errorElement: <RouteError />,
      children: [
        {
          element: <RedirectIfSignedIn />,
          children: [{ path: '/login', element: <LoginPage /> }],
        },
        { path: '/signup/:token', element: <SignupPage /> },
        { path: '/join/:token', element: <SignupPage /> },
        { path: '/reset/:token', element: <ResetPage /> },
        {
          element: <RequireSession />,
          children: [
            {
              element: <AppShell />,
              errorElement: <RouteError />,
              children: [
                ...(app === 'Projects' ? PROJECTS_ROUTES : CHORES_ROUTES),
                ...SHARED_ROUTES,
              ],
            },
          ],
        },
      ],
    },
  ];
}

export const routes = routesFor(APP);

export function createAppRouter() {
  return createBrowserRouter(routes);
}
