import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { setUnauthorizedHandler } from '@/lib/apiClient';
import { SessionContext, useMeQuery } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { ErrorNote } from '@/components/Page';
import { useApp } from './appHead';
import { LiveProvider } from './LiveProvider';

function FullScreenNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">{children}</div>
  );
}

/** Lets signed-in people through, and sends everyone else to sign in. */
export function RequireSession() {
  const app = useApp();
  const me = useMeQuery();
  const location = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    // Any request that comes back "not signed in" ends the session here too.
    setUnauthorizedHandler(() => queryClient.setQueryData(qk.me, null));
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  if (me.isPending) {
    return (
      <FullScreenNote>
        <p role="status" className="text-ink-soft">
          Opening {app}
        </p>
      </FullScreenNote>
    );
  }
  if (me.isError) {
    return (
      <FullScreenNote>
        <ErrorNote error={me.error} onRetry={() => void me.refetch()} />
      </FullScreenNote>
    );
  }
  if (!me.data) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" replace state={from === '/' ? undefined : { from }} />;
  }
  return (
    <SessionContext.Provider value={me.data}>
      <LiveProvider>
        <Outlet />
      </LiveProvider>
    </SessionContext.Provider>
  );
}

/** Sends someone who is already signed in away from the sign-in screen. */
export function RedirectIfSignedIn() {
  const me = useMeQuery();
  if (me.data) return <Navigate to="/" replace />;
  return <Outlet />;
}
