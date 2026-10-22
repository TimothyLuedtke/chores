import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { ReportContext, recordVisit, setReporter, type ReportRequest } from '@/lib/trail';
import { ReportSheet } from './ReportSheet';

/**
 * Keeps the trail of screens for problem reports, and opens the report form
 * from anywhere: the Feedback page, an error's "Report this", or a toast.
 */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [request, setRequest] = useState<{ value: ReportRequest; key: number } | null>(null);

  useEffect(() => recordVisit(pathname), [pathname]);

  const open = useCallback(
    (value: ReportRequest = {}) =>
      setRequest((current) => ({ value, key: (current?.key ?? 0) + 1 })),
    [],
  );

  // The toasts sit outside this provider, so they are handed the opener this way.
  useEffect(() => {
    setReporter(open);
    return () => setReporter(null);
  }, [open]);

  return (
    <ReportContext.Provider value={open}>
      {children}
      {request ? (
        <ReportSheet key={request.key} request={request.value} onClose={() => setRequest(null)} />
      ) : null}
    </ReportContext.Provider>
  );
}
