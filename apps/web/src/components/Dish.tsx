import { useId, type ButtonHTMLAttributes } from 'react';
import { Check } from 'lucide-react';
import type { ChoreStatus } from '@chores/shared';
import { cn } from '@/lib/cn';

/*
 * The dish is the app's one signature: a round bowl seen from above that
 * fills as a chore comes due. It is both the urgency gauge and the button
 * that checks the chore off, which empties it.
 */

interface Tone {
  rim: string;
  fill: string;
}

const TONES: Record<ChoreStatus, Tone> = {
  UPCOMING: { rim: 'var(--line-strong)', fill: 'var(--celadon-fill)' },
  DUE_TODAY: { rim: 'var(--cobalt)', fill: 'var(--cobalt-fill)' },
  OVERDUE: { rim: 'var(--iron)', fill: 'var(--iron-fill)' },
  PAUSED: { rim: 'var(--line-strong)', fill: 'var(--ochre-wash)' },
  NO_DATE: { rim: 'var(--line-strong)', fill: 'var(--celadon-fill)' },
  FINISHED: { rim: 'var(--celadon)', fill: 'var(--celadon-wash)' },
};

/** How full the dish is drawn, from 0 to 1. */
export function dishLevel(status: ChoreStatus, urgency: number | null): number {
  if (status === 'DUE_TODAY' || status === 'OVERDUE' || status === 'FINISHED') return 1;
  if (status === 'NO_DATE' || urgency === null) return 0;
  if (status === 'PAUSED') return Math.min(Math.max(urgency, 0), 1);
  // An upcoming chore never looks quite full: full means due.
  return Math.min(Math.max(urgency, 0), 0.9);
}

export function Dish({
  status,
  urgency,
  size = 32,
  className,
}: {
  status: ChoreStatus;
  urgency: number | null;
  size?: number;
  className?: string;
}) {
  const clipId = useId();
  const tone = TONES[status];
  const level = dishLevel(status, urgency);
  const inner = 13.5;
  const top = 18 + inner - level * inner * 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden
      className={cn('shrink-0', className)}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="18" cy="18" r={inner} />
        </clipPath>
      </defs>
      <circle cx="18" cy="18" r="16" fill="var(--surface)" />
      {level > 0 ? (
        <rect
          x="0"
          y={top}
          width="36"
          height={36 - top}
          fill={tone.fill}
          clipPath={`url(#${clipId})`}
          style={{ transition: 'y 300ms ease-out, height 300ms ease-out' }}
        />
      ) : null}
      <circle
        cx="18"
        cy="18"
        r="16"
        fill="none"
        stroke={tone.rim}
        strokeWidth={status === 'OVERDUE' || status === 'DUE_TODAY' ? 2.5 : 2}
        strokeDasharray={status === 'PAUSED' ? '3 3.5' : undefined}
      />
    </svg>
  );
}

interface CheckButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  status: ChoreStatus;
  urgency: number | null;
  /** The chore's name, for the spoken label. */
  name: string;
  pending?: boolean;
}

/** The dish as a button. Pressing it checks the chore off. */
export function CheckButton({
  status,
  urgency,
  name,
  pending = false,
  className,
  disabled,
  ...rest
}: CheckButtonProps) {
  return (
    <button
      type="button"
      aria-label={`Check off ${name}`}
      title="Check off"
      disabled={disabled || pending}
      className={cn(
        'group relative inline-flex size-11 shrink-0 items-center justify-center rounded-full',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      <Dish status={status} urgency={urgency} className={cn(pending && 'animate-wipe')} />
      <Check
        aria-hidden
        size={16}
        strokeWidth={3}
        className={cn(
          'absolute text-ink opacity-25 transition-opacity',
          'group-hover:opacity-100 group-focus-visible:opacity-100 group-active:opacity-100',
        )}
      />
    </button>
  );
}
