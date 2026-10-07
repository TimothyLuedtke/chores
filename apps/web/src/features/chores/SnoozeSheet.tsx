import { useState } from 'react';
import type { ChoreDto, ISODate } from '@chores/shared';
import { ApiError } from '@/lib/apiClient';
import { addDays, formatDate } from '@/lib/dates';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { Sheet } from '@/components/Sheet';

/** Pushes this occurrence of a chore to a later day. The schedule and the turn stay as they are. */
export function SnoozeSheet({
  chore,
  today,
  open,
  onOpenChange,
  onSubmit,
  pending,
  error,
}: {
  chore: Pick<ChoreDto, 'name' | 'state'>;
  today: ISODate;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (until: ISODate) => void;
  pending?: boolean;
  error?: unknown;
}) {
  const dueOn = chore.state.dueOn ?? today;
  // The new day has to be after the due date, and not in the past.
  const earliest = addDays(dueOn, 1) > today ? addDays(dueOn, 1) : today;
  // Snoozing again starts from the day after the one it is already snoozed to.
  const afterCurrent = chore.state.snoozedUntil ? addDays(chore.state.snoozedUntil, 1) : earliest;
  const [until, setUntil] = useState(afterCurrent > earliest ? afterCurrent : earliest);
  const quick: { label: string; date: ISODate }[] = [
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'In 3 days', date: addDays(today, 3) },
    { label: 'In a week', date: addDays(today, 7) },
  ].filter((option) => option.date >= earliest);

  const apiError = error instanceof ApiError ? error : null;
  const fieldError =
    until < earliest
      ? `Pick ${formatDate(earliest, 'short')} or later`
      : apiError?.fieldMessage('until');

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Snooze ${chore.name}`}
      description="Moves it to a later day, this once. The schedule and whose turn it is stay the same."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={until < earliest}
            onClick={() => onSubmit(until)}
          >
            Snooze until {formatDate(until < earliest ? earliest : until, 'long')}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {quick.map((option) => (
          <Button
            key={option.label}
            size="sm"
            pending={pending}
            onClick={() => onSubmit(option.date)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <TextField
        className="mt-4"
        label="Or pick a day"
        type="date"
        min={earliest}
        value={until}
        onChange={(event) => setUntil(event.target.value)}
        error={fieldError}
      />
      {error && !apiError?.fieldMessage('until') ? <ErrorNote error={error} /> : null}
    </Sheet>
  );
}
