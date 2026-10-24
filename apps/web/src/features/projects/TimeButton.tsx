import { Play, Square } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useOnline } from '@/lib/useOnline';
import { useTimer } from './TimerProvider';

/**
 * Starts timing a project, or one of its steps, or stops the timer running
 * on it. Starting while another timer runs switches to this one.
 */
export function TimeButton({
  projectId,
  stepId = null,
  name,
  className,
}: {
  projectId: string;
  stepId?: string | null;
  /** What is timed, for the button's label. */
  name: string;
  className?: string;
}) {
  const timer = useTimer();
  const online = useOnline();
  const here =
    timer.mine !== null &&
    timer.mine.projectId === projectId &&
    (timer.mine.stepId ?? null) === stepId;
  const label = here ? `Stop timing ${name}` : `Start timing ${name}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={here}
      disabled={!online || timer.busy}
      onClick={() => (here ? timer.stop() : timer.start(projectId, stepId))}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50',
        here
          ? 'bg-celadon text-on-cobalt hover:bg-celadon/90'
          : 'text-celadon hover:bg-celadon-wash',
        className,
      )}
    >
      {here ? (
        <Square aria-hidden size={16} fill="currentColor" />
      ) : (
        <Play aria-hidden size={18} fill="currentColor" />
      )}
    </button>
  );
}
