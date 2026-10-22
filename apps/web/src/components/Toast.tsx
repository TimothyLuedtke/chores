import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { currentReporter, recordError } from '@/lib/trail';

interface ToastOptions {
  message: string;
  /** One follow-up, such as Undo. */
  action?: { label: string; onClick: () => void };
  tone?: 'plain' | 'error';
  /** Milliseconds on screen. Longer by default when there is an action. */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<((options: ToastOptions) => void) | null>(null);

/** Shows a short message at the bottom of the screen. */
export function useToast(): (options: ToastOptions) => void {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error('useToast must be used inside ToastProvider');
  return toast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const toast = useCallback(
    (given: ToastOptions) => {
      const id = nextId.current++;
      // An error is remembered for problem reports, and offers one when it has no other action.
      let options = given;
      if (given.tone === 'error') {
        recordError(given.message);
        const report = currentReporter();
        if (report && !given.action) {
          options = {
            ...given,
            action: {
              label: 'Report',
              onClick: () => report({ kind: 'PROBLEM', error: given.message }),
            },
          };
        }
      }
      // Two at most, so an Undo is never buried under newer messages.
      setItems((current) => [...current.slice(-1), { ...options, id }]);
      const duration = options.duration ?? (options.action ? 7000 : 4000);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), duration),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            className={cn(
              'animate-sheet pointer-events-auto flex w-full max-w-md items-center gap-1 rounded-lg py-1 pr-1 pl-4 shadow-sheet',
              item.tone === 'error' ? 'bg-iron text-slip' : 'bg-ink text-slip',
            )}
          >
            <p className="min-w-0 flex-1 py-1.5 text-sm font-medium">{item.message}</p>
            {item.action ? (
              <button
                type="button"
                className="h-11 shrink-0 rounded-md px-3 text-sm font-semibold underline decoration-2 underline-offset-4 hover:bg-slip/15"
                onClick={() => {
                  item.action?.onClick();
                  dismiss(item.id);
                }}
              >
                {item.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-slip/15"
              onClick={() => dismiss(item.id)}
            >
              <X aria-hidden size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
