import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ChoreDto, ISODate, MemberDto } from '@chores/shared';
import { ApiError } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { formatMinutes } from '@/lib/describe';
import type { CheckOffInput } from './mutations';

export interface CheckOffSheetProps {
  chore: Pick<ChoreDto, 'id' | 'name' | 'state' | 'estimatedMinutes'>;
  /** Active members of the household. */
  members: MemberDto[];
  /** The signed-in member. */
  meId: string;
  today: ISODate;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (body: NonNullable<CheckOffInput['body']>) => void;
  pending?: boolean;
  error?: unknown;
  /** Who, when, and how long, to start from. Defaults to "me, today". */
  initial?: { doneBy: string[]; doneOn: ISODate; actualMinutes: number | null };
  /** The sheet's title and button, when it is not checking the chore off straight away. */
  title?: string;
  submitLabel?: string;
}

/**
 * Checks a chore off some way other than "I did it, today": someone else did
 * it, several people did it together, it was done on an earlier day, or it
 * took a different time than estimated. The last two sit under "More options".
 */
export function CheckOffSheet({
  chore,
  members,
  meId,
  today,
  open,
  onOpenChange,
  onSubmit,
  pending = false,
  error,
  initial,
  title,
  submitLabel,
}: CheckOffSheetProps) {
  const [doneBy, setDoneBy] = useState<string[]>(initial?.doneBy ?? [meId]);
  // An earlier day or a time to start from is shown, not tucked away.
  const [showMore, setShowMore] = useState(
    Boolean(initial && (initial.doneOn !== today || initial.actualMinutes !== null)),
  );
  const [doneOn, setDoneOn] = useState(initial?.doneOn ?? today);
  const [minutes, setMinutes] = useState(
    initial?.actualMinutes === null || initial?.actualMinutes === undefined
      ? ''
      : String(initial.actualMinutes),
  );

  const toggle = (memberId: string) =>
    setDoneBy((current) =>
      current.includes(memberId) ? current.filter((id) => id !== memberId) : [...current, memberId],
    );

  const minutesNumber = minutes.trim() === '' ? null : Number(minutes);
  const minutesError =
    minutesNumber !== null &&
    (!Number.isInteger(minutesNumber) || minutesNumber < 0 || minutesNumber > 1440)
      ? 'Enter a whole number of minutes, up to 1440'
      : undefined;
  const dateError =
    doneOn > today ? 'The date cannot be in the future' : !doneOn ? 'Pick a date' : undefined;
  const apiError = error instanceof ApiError ? error : null;
  const whoError = doneBy.length === 0 ? 'Pick at least one person' : undefined;
  // A message about the date or the minutes must be seen, so it opens the section it belongs to.
  const serverFieldError = Boolean(
    apiError?.fieldMessage('doneOn') || apiError?.fieldMessage('actualMinutes'),
  );
  const moreOpen = showMore || serverFieldError;

  const submit = () => {
    if (whoError || minutesError || dateError) {
      if (minutesError || dateError) setShowMore(true);
      return;
    }
    // Keep the household's order, so "Tim and Timberly" reads the same everywhere.
    const ordered = members.filter((m) => doneBy.includes(m.id)).map((m) => m.id);
    onSubmit({
      doneBy: ordered,
      ...(doneOn !== today ? { doneOn } : {}),
      ...(minutesNumber !== null ? { actualMinutes: minutesNumber } : {}),
    });
  };

  const together = doneBy.length > 1;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title ?? `Check off ${chore.name}`}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" pending={pending} onClick={submit}>
            {submitLabel ?? (together ? 'Done together' : 'Done')}
          </Button>
        </>
      }
    >
      <fieldset>
        <legend className="text-sm font-semibold">Who did it?</legend>
        <p className="text-sm text-ink-soft">Pick more than one if you did it together.</p>
        <div className="mt-2 flex flex-col">
          {members.map((member) => {
            const checked = doneBy.includes(member.id);
            return (
              <label
                key={member.id}
                className={cn(
                  'flex min-h-12 cursor-pointer items-center gap-3 border-b border-line px-1 last:border-b-0',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt',
                )}
              >
                <input
                  type="checkbox"
                  className="size-5 accent-(--cobalt)"
                  checked={checked}
                  onChange={() => toggle(member.id)}
                />
                <Avatar member={member} members={members} />
                <span className="font-medium">
                  {member.id === meId ? `${member.displayName} (you)` : member.displayName}
                </span>
              </label>
            );
          })}
        </div>
        {whoError ? (
          <p role="alert" className="mt-1 text-sm font-medium text-iron">
            {whoError}
          </p>
        ) : null}
        {together && chore.estimatedMinutes ? (
          <p className="mt-2 text-sm text-ink-soft">
            The time is split evenly: {formatMinutes(chore.estimatedMinutes / doneBy.length)} each.
          </p>
        ) : null}
      </fieldset>

      <div className="mt-5">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls="check-off-more"
          onClick={() => setShowMore((value) => !value)}
          className="-ml-2 inline-flex h-10 items-center gap-1 rounded-md px-2 text-sm font-semibold text-cobalt hover:bg-cobalt-wash"
        >
          More options
          <ChevronDown
            aria-hidden
            size={16}
            className={cn('transition-transform', moreOpen && 'rotate-180')}
          />
        </button>
        {moreOpen ? (
          <div id="check-off-more" className="mt-2 grid gap-4 sm:grid-cols-2">
            <TextField
              label="Done on"
              type="date"
              max={today}
              value={doneOn}
              onChange={(event) => setDoneOn(event.target.value)}
              error={dateError ?? apiError?.fieldMessage('doneOn')}
            />
            <TextField
              label="Minutes it took"
              hint={
                chore.estimatedMinutes
                  ? `Leave empty to count the estimate, ${formatMinutes(chore.estimatedMinutes)}.`
                  : 'Leave empty if you did not time it.'
              }
              type="number"
              inputMode="numeric"
              min={0}
              max={1440}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              error={minutesError ?? apiError?.fieldMessage('actualMinutes')}
            />
          </div>
        ) : null}
      </div>

      {error && !serverFieldError ? <ErrorNote error={error} /> : null}
    </Sheet>
  );
}
