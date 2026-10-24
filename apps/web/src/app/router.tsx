import {
  createBrowserRouter,
  isRouteErrorResponse,
  Link,
  useRouteError,
  type RouteObject,
} from 'react-router';
import { LoginPage } from '@/features/auth/LoginPage';
import { ResetPage } from '@/features/auth/ResetPage';
import { SignupPage } from '@/features/auth/SignupPage';
import { TalkPage } from '@/features/assistant/TalkPage';
import { TodayPage } from '@/features/today/TodayPage';
import { AppShell } from './AppShell';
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

export const routes: RouteObject[] = [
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
              { path: '/', element: <TodayPage /> },
              { path: '/talk', element: <TalkPage /> },
              {
                path: '/chores',
                lazy: () =>
                  import('@/features/chores/ChoreListPage').then((m) => ({
                    Component: m.ChoreListPage,
                  })),
              },
              {
                path: '/chores/new',
                lazy: () =>
                  import('@/features/chores/ChoreFormPage').then((m) => ({
                    Component: m.NewChorePage,
                  })),
              },
              {
                path: '/chores/:id',
                lazy: () =>
                  import('@/features/chores/ChoreDetailPage').then((m) => ({
                    Component: m.ChoreDetailPage,
                  })),
              },
              {
                path: '/chores/:id/edit',
                lazy: () =>
                  import('@/features/chores/ChoreFormPage').then((m) => ({
                    Component: m.EditChorePage,
                  })),
              },
              {
                path: '/areas',
                lazy: () =>
                  import('@/features/areas/AreasPage').then((m) => ({ Component: m.AreasPage })),
              },
              {
                path: '/tags',
                lazy: () =>
                  import('@/features/areas/TagsPage').then((m) => ({ Component: m.TagsPage })),
              },
              {
                path: '/as-needed',
                lazy: () =>
                  import('@/features/areas/AsNeededPage').then((m) => ({
                    Component: m.AsNeededPage,
                  })),
              },
              {
                path: '/calendar',
                lazy: () =>
                  import('@/features/calendar/CalendarPage').then((m) => ({
                    Component: m.CalendarPage,
                  })),
              },
              {
                path: '/reports',
                lazy: () =>
                  import('@/features/reports/ReportsPage').then((m) => ({
                    Component: m.ReportsPage,
                  })),
              },
              {
                path: '/more',
                lazy: () =>
                  import('@/features/settings/MorePage').then((m) => ({ Component: m.MorePage })),
              },
              {
                path: '/settings',
                lazy: () =>
                  import('@/features/settings/SettingsPage').then((m) => ({
                    Component: m.SettingsPage,
                  })),
              },
              {
                path: '/household',
                lazy: () =>
                  import('@/features/settings/HouseholdPage').then((m) => ({
                    Component: m.HouseholdPage,
                  })),
              },
              {
                path: '/feedback',
                lazy: () =>
                  import('@/features/feedback/FeedbackPage').then((m) => ({
                    Component: m.FeedbackPage,
                  })),
              },
              {
                path: '/projects',
                lazy: () =>
                  import('@/features/projects/ProjectsListPage').then((m) => ({
                    Component: m.ProjectsListPage,
                  })),
              },
              {
                path: '/projects/new',
                lazy: () =>
                  import('@/features/projects/ProjectFormPage').then((m) => ({
                    Component: m.NewProjectPage,
                  })),
              },
              {
                path: '/projects/time',
                lazy: () =>
                  import('@/features/projects/TimePage').then((m) => ({ Component: m.TimePage })),
              },
              {
                // Projects' own Reports tab, so the installed app stays in its scope.
                path: '/projects/reports',
                lazy: () =>
                  import('@/features/reports/ReportsPage').then((m) => ({
                    Component: m.ReportsPage,
                  })),
              },
              {
                path: '/projects/more',
                lazy: () =>
                  import('@/features/settings/MorePage').then((m) => ({ Component: m.MorePage })),
              },
              {
                path: '/projects/:id',
                lazy: () =>
                  import('@/features/projects/ProjectPage').then((m) => ({
                    Component: m.ProjectPage,
                  })),
              },
              {
                path: '/projects/:id/edit',
                lazy: () =>
                  import('@/features/projects/ProjectFormPage').then((m) => ({
                    Component: m.EditProjectPage,
                  })),
              },
              {
                path: '/lists',
                lazy: () =>
                  import('@/features/settings/ListsPage').then((m) => ({ Component: m.ListsPage })),
              },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
