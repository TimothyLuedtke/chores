import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { TimeEntryDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useSession } from '@/lib/data';
import { useToast } from '@/components/Toast';
import { useStartTimer, useStopTimer, useTimers } from './api';

interface TimerContext {
  /** The signed-in person's running timer. */
  mine: TimeEntryDto | null;
  /** Everyone's running timers. */
  running: TimeEntryDto[];
  /** How far this device's clock is behind the server's. */
  skewMs: number;
  /** The timer just paused here, offered to resume until something else is timed. */
  paused: TimeEntryDto | null;
  /**
   * Time just stopped on a project as a whole, when the project has steps,
   * offered to share out between them until dismissed or something else is timed.
   */
  stopped: TimeEntryDto | null;
  busy: boolean;
  start: (projectId: string, stepId?: string | null) => void;
  pause: () => void;
  /** Stops for good, now or at the moment given. */
  stop: (endedAt?: string, onDone?: () => void) => void;
  resume: () => void;
  dismissPaused: () => void;
  dismissStopped: () => void;
}

const Context = createContext<TimerContext | null>(null);

/** The time a timer was started on: its step's name, or the project's. */
export function useTimerLabel(entry: TimeEntryDto | null): { title: string; project: string } {
  const { projectName } = useHouseholdLists();
  if (!entry) return { title: '', project: '' };
  const project = projectName(entry.projectId) ?? 'A project';
  return { title: entry.stepName ?? project, project };
}

/**
 * Timers for every screen: what is running, and starting, pausing, and
 * stopping the signed-in person's own. Pausing stops the timer; resuming
 * starts a new entry on the same step, so the log says when work happened.
 */
export function TimerProvider({ children }: { children: ReactNode }) {
  const { member } = useSession();
  const { projectName, projects } = useHouseholdLists();
  const toast = useToast();
  const timers = useTimers();
  const startMutation = useStartTimer();
  const stopMutation = useStopTimer();
  const [paused, setPaused] = useState<TimeEntryDto | null>(null);
  const [stopped, setStopped] = useState<TimeEntryDto | null>(null);

  const running = useMemo(() => timers.data?.running ?? [], [timers.data]);
  const mine = running.find((entry) => entry.memberId === member.id) ?? null;
  const fail = useCallback(
    (error: unknown) => toast({ message: errorMessage(error), tone: 'error' }),
    [toast],
  );

  const start = useCallback(
    (projectId: string, stepId: string | null = null) => {
      startMutation.mutate(
        { projectId, stepId },
        {
          onSuccess: (result) => {
            setPaused(null);
            setStopped(null);
            if (result.stopped) {
              const name =
                result.stopped.stepName ?? projectName(result.stopped.projectId) ?? 'the last one';
              toast({ message: `Stopped timing ${name}.` });
            }
          },
          onError: fail,
        },
      );
    },
    [startMutation, projectName, toast, fail],
  );

  const pause = useCallback(() => {
    stopMutation.mutate({}, { onSuccess: (entry) => setPaused(entry), onError: fail });
  }, [stopMutation, fail]);

  const stop = useCallback(
    (endedAt?: string, onDone?: () => void) => {
      stopMutation.mutate(endedAt ? { endedAt } : {}, {
        onSuccess: (entry) => {
          setPaused(null);
          // Time on the project as a whole can be shared out between its steps.
          const steps = projects.find((p) => p.id === entry.projectId)?.stepCount ?? 0;
          setStopped(entry.stepId === null && steps > 0 ? entry : null);
          if (entry.needsReview) {
            toast({
              message:
                'That timer ran past 12 hours, so it stopped there. Correct it in the time log.',
            });
          }
          onDone?.();
        },
        onError: fail,
      });
    },
    [stopMutation, projects, toast, fail],
  );

  const resume = useCallback(() => {
    if (paused) start(paused.projectId, paused.stepId);
  }, [paused, start]);

  const value = useMemo<TimerContext>(
    () => ({
      mine,
      running,
      skewMs: timers.data?.skewMs ?? 0,
      paused: mine ? null : paused,
      stopped: mine ? null : stopped,
      busy: startMutation.isPending || stopMutation.isPending,
      start,
      pause,
      stop,
      resume,
      dismissPaused: () => setPaused(null),
      dismissStopped: () => setStopped(null),
    }),
    [
      mine,
      running,
      timers.data,
      paused,
      stopped,
      startMutation.isPending,
      stopMutation.isPending,
      start,
      pause,
      stop,
      resume,
    ],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTimer(): TimerContext {
  const context = useContext(Context);
  if (!context) throw new Error('useTimer must be used inside TimerProvider');
  return context;
}
