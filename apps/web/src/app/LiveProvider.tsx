import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LIVE_INVALIDATIONS, qk } from '@/lib/queryKeys';
import { connectLive } from '@/lib/socket';

/**
 * Keeps every open screen current. When someone in the household changes
 * something, the server says what changed and this refetches it.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = connectLive();
    let connectedBefore = false;

    socket.on('connect', () => {
      // After a dropped connection, changes may have been missed: refetch what is on screen.
      if (connectedBefore) void queryClient.invalidateQueries();
      connectedBefore = true;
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
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient]);

  // The date can roll over while the app sits open. Notice, and refetch.
  useEffect(() => {
    let day = new Date().toDateString();
    const timer = setInterval(() => {
      const now = new Date().toDateString();
      if (now !== day) {
        day = now;
        void queryClient.invalidateQueries();
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [queryClient]);

  return <>{children}</>;
}
