import { useState } from 'react';
import { Link } from 'react-router';
import { Pause, Play, Split, Square, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatMinutes } from '@/lib/describe';
import { SplitTimeSheet } from './SplitTimeSheet';
import { StopAtSheet } from './StopAtSheet';
import { TIMER_WARN_MS, elapsedMs, formatClock } from './time';
import { useTimer, useTimerLabel } from './TimerProvider';
import { useNow } from './useNow';

const BAR_BUTTON =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-50';

/**
 * The signed-in person's running timer, on every screen of both apps: what it
 * is on, how long it has run, and pause and stop. Past eight hours it asks
 * whether work is still going, and offers to stop at the right time. Time
 * just stopped on a project with steps stays offered, to share between them.
 */
export function TimerBar() {
  const timer = useTimer();
  const entry = timer.mine ?? timer.paused ?? timer.stopped;
  const label = useTimerLabel(entry);
  const now = useNow(1000, timer.mine !== null);
  const [stoppingAt, setStoppingAt] = useState(false);
  const [sharing, setSharing] = useState<typeof entry>(null);
  if (!entry) {
    return sharing ? <SplitTimeSheet entry={sharing} onClose={() => setSharing(null)} /> : null;
  }

  const running = timer.mine !== null;
  const stopped = !running && timer.paused === null;
  const ms = running ? elapsedMs(entry.startedAt, timer.skewMs, now) : entry.minutes * 60_000;
  const warn = running && ms >= TIMER_WARN_MS;

  return (
    <>
      {/* Keeps the end of the page clear of the bar. */}
      <div aria-hidden className="h-16" />
      <div
        role="status"
        aria-label={running ? 'Running timer' : stopped ? 'Stopped timer' : 'Paused timer'}
        className={cn(
          'fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-20 border-t lg:bottom-0 lg:left-60',
          warn
            ? 'border-ochre/40 bg-ochre-wash text-ochre'
            : running
              ? 'border-celadon bg-celadon text-on-cobalt'
              : 'border-line bg-surface text-ink',
        )}
      >
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-1.5 sm:px-6">
          <span
            aria-hidden
            className={cn(
              'size-2.5 shrink-0 rounded-full',
              running ? 'animate-pulse bg-current' : 'bg-ink-faint',
            )}
          />
          <Link to={`/projects/${entry.projectId}`} className="min-w-0 flex-1 py-1">
            <span className="block truncate font-semibold">
              {warn ? 'Still going? ' : running ? '' : stopped ? 'Stopped: ' : 'Paused: '}
              {label.title}
            </span>
            {entry.stepName ? (
              <span className="block truncate text-sm opacity-85">{label.project}</span>
            ) : null}
          </Link>
          <span className="tabular shrink-0 text-lg font-semibold">
            {running ? formatClock(ms) : formatMinutes(entry.minutes)}
          </span>
          {running ? (
            <>
              {warn ? (
                <button
                  type="button"
                  className={cn(BAR_BUTTON, 'w-auto px-3 font-semibold hover:bg-ochre/10')}
                  onClick={() => setStoppingAt(true)}
                >
                  Stop at…
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Pause"
                  title="Pause"
                  disabled={timer.busy}
                  className={cn(BAR_BUTTON, 'hover:bg-black/10')}
                  onClick={timer.pause}
                >
                  <Pause aria-hidden size={20} />
                </button>
              )}
              <button
                type="button"
                aria-label="Stop"
                title="Stop"
                disabled={timer.busy}
                className={cn(BAR_BUTTON, warn ? 'hover:bg-ochre/10' : 'hover:bg-black/10')}
                onClick={() => timer.stop()}
              >
                <Square aria-hidden size={18} fill="currentColor" />
              </button>
            </>
          ) : stopped ? (
            <>
              <button
                type="button"
                className={cn(
                  BAR_BUTTON,
                  'w-auto gap-1.5 px-3 font-semibold text-celadon hover:bg-celadon-wash',
                )}
                onClick={() => {
                  setSharing(entry);
                  timer.dismissStopped();
                }}
              >
                <Split aria-hidden size={18} />
                Share between steps
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                title="Dismiss"
                className={cn(BAR_BUTTON, 'text-ink-soft hover:bg-sunken')}
                onClick={timer.dismissStopped}
              >
                <X aria-hidden size={18} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={timer.busy}
                className={cn(
                  BAR_BUTTON,
                  'w-auto gap-1.5 px-3 font-semibold text-celadon hover:bg-celadon-wash',
                )}
                onClick={timer.resume}
              >
                <Play aria-hidden size={18} fill="currentColor" />
                Resume
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                title="Dismiss"
                className={cn(BAR_BUTTON, 'text-ink-soft hover:bg-sunken')}
                onClick={timer.dismissPaused}
              >
                <X aria-hidden size={18} />
              </button>
            </>
          )}
        </div>
      </div>
      {stoppingAt && timer.mine ? (
        <StopAtSheet entry={timer.mine} open onOpenChange={setStoppingAt} />
      ) : null}
      {sharing ? <SplitTimeSheet entry={sharing} onClose={() => setSharing(null)} /> : null}
    </>
  );
}
