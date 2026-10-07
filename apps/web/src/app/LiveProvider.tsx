import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/data';
import { LIVE_INVALIDATIONS, qk } from '@/lib/queryKeys';
import { connectLive } from '@/lib/socket';
import { todayInZone } from '@/lib/zone';

const RETRY_AFTER_REFUSAL_MS = 5_000;

/**
 * Keeps every open screen current. When someone in the household changes
 * something, the server says what changed and this refetches it.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { household, today } = useSession();

  useEffect(() => {
    const socket = connectLive();
    let connectedBefore = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    socket.on('connect', () => {
      // After a dropped connection, changes may have been missed: refetch what is on screen.
      if (connectedBefore) void queryClient.invalidateQueries();
      connectedBefore = true;
    });

    socket.on('connect_error', () => {
      // A network failure is retried by the socket itself. A refusal from the
      // server is not: it is either a session that has ended, which asking
      // "who am I" will discover, or a passing fault, which a later try gets past.
      if (socket.active) return;
      void queryClient.invalidateQueries({ queryKey: qk.me });
      clearTimeout(retry);
      retry = setTimeout(() => socket.connect(), RETRY_AFTER_REFUSAL_MS);
    });

    socket.on('change', (change) => {
      if (change.entity === 'household') {
        // The name or time zone changed, and with the zone, what "today" means.
        void queryClient.invalidateQueries();
        return;
      }
      for (const queryKey of LIVE_INVALIDATIONS[change.entity] ?? []) {
        void queryClient.invalidateQueries({ queryKey });
      }
      if (change.entity === 'chore' || change.entity === 'completion') {
        void queryClient.invalidateQueries({ queryKey: qk.google });
      }
    });

    return () => {
      clearTimeout(retry);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient]);

  // The day can roll over while the app sits open. The household's time zone
  // decides when, which need not be this device's midnight. When the day here
  // no longer matches the one the server last gave, ask the server again.
  useEffect(() => {
    const check = () => {
      const now = todayInZone(household.timezone);
      if (now !== null && now !== today) void queryClient.invalidateQueries();
    };
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [queryClient, household.timezone, today]);

  return <>{children}</>;
}
