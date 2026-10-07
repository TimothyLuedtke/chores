import { useEffect, useState } from 'react';

/**
 * Registers the service worker that lets the app open instantly and install
 * to a home screen. Returns a function to call when a new version is waiting,
 * or null when the app is up to date.
 */
export function useAppUpdate(): (() => void) | null {
  const [apply, setApply] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let cancelled = false;
    void import('virtual:pwa-register').then(({ registerSW }) => {
      if (cancelled) return;
      const update = registerSW({
        onNeedRefresh() {
          setApply(() => () => void update(true));
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return apply;
}
