import { useState, type FormEvent } from 'react';
import type { TimeEntryDto } from '@chores/shared';
import { useSession } from '@/lib/data';
import { formatDay } from '@/lib/dates';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { formatTimeOfDay, zonedInstant, zonedParts } from './time';
import { useTimer } from './TimerProvider';

/** Stops the running timer at the moment work actually stopped. */
export function StopAtSheet({
  entry,
  open,
  onOpenChange,
}: {
  entry: TimeEntryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { household, today } = useSession();
  const timer = useTimer();
  const tz = household.timezone;
  const [when, setWhen] = useState(() => zonedParts(new Date().toISOString(), tz));
  const [error, setError] = useState<string | undefined>();
  const started = zonedParts(entry.startedAt, tz);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const endedAt = zonedInstant(when.date, when.time, tz);
    if (Date.parse(endedAt) <= Date.parse(entry.startedAt)) {
      setError('Pick a time after the timer started');
      return;
    }
    timer.stop(endedAt, () => onOpenChange(false));
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Stop at…"
      description={`It started at ${formatTimeOfDay(entry.startedAt, tz)}${
        started.date === today ? '' : ` on ${formatDay(started.date, today)}`
      }.`}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-wrap gap-3">
          <TextField
            label="Date"
            type="date"
            min={started.date}
            value={when.date}
            onChange={(event) => setWhen({ ...when, date: event.target.value })}
          />
          <TextField
            label="Time"
            type="time"
            value={when.time}
            onChange={(event) => setWhen({ ...when, time: event.target.value })}
            error={error}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" pending={timer.busy}>
            Stop the timer
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
