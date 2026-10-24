import { useState, type FormEvent } from 'react';
import type { TimeEntryDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useSession } from '@/lib/data';
import { formatMinutes } from '@/lib/describe';
import { Button } from '@/components/Button';
import { ErrorNote, Loaded } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useProject, useSplitTimeEntry } from './api';
import { formatTimeOfDay } from './time';

/** Whole minutes typed for a step, or 0 when blank or not a number. */
export function minutesOf(text: string): number {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * The minutes to share and what is left: a stretch of time tracked on the
 * project as a whole, given out to the steps it was spent on.
 */
export function shareOut(total: number, typed: Record<string, string>) {
  const given = Object.values(typed).reduce((sum, text) => sum + minutesOf(text), 0);
  return { given, left: Math.round(total) - given };
}

/**
 * Shares a stretch of project time between the project's steps, for when the
 * timer ran on the project while work moved from step to step. Each step
 * gets the minutes typed beside it; what is left stays on the project.
 */
export function SplitTimeSheet({ entry, onClose }: { entry: TimeEntryDto; onClose: () => void }) {
  const { household } = useSession();
  const toast = useToast();
  const project = useProject(entry.projectId);
  const split = useSplitTimeEntry();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const total = Math.round(entry.minutes);
  const { given, left } = shareOut(total, typed);
  const tz = household.timezone;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const steps = project.data?.steps ?? [];
    const parts = steps
      .map((step) => ({ stepId: step.id, minutes: minutesOf(typed[step.id] ?? '') }))
      .filter((part) => part.minutes > 0);
    if (parts.length === 0 || left < 0) return;
    split.mutate(
      { id: entry.id, body: { parts } },
      {
        onSuccess: () => {
          toast({
            message:
              parts.length === 1 ? 'Given to 1 step' : `Shared between ${parts.length} steps`,
          });
          onClose();
        },
      },
    );
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Share the time between steps"
      description={`${formatMinutes(total)}, ${formatTimeOfDay(entry.startedAt, tz)} to ${
        entry.endedAt ? formatTimeOfDay(entry.endedAt, tz) : 'now'
      }. Give each step about what it took; the rest stays on the project.`}
    >
      <Loaded query={project} rows={3}>
        {(data) => (
          <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
            <ul className="flex flex-col">
              {data.steps.map((step) => {
                const value = typed[step.id] ?? '';
                return (
                  <li key={step.id} className="flex items-center gap-2 border-b border-line py-2">
                    <label htmlFor={`share-${step.id}`} className="min-w-0 flex-1">
                      <span className={cn('block font-medium', step.done && 'text-ink-soft')}>
                        {step.name}
                      </span>
                      {step.estimatedMinutes || step.trackedMinutes > 0 ? (
                        <span className="tabular block text-sm text-ink-faint">
                          {[
                            step.trackedMinutes > 0
                              ? `${formatMinutes(step.trackedMinutes)} so far`
                              : null,
                            step.estimatedMinutes
                              ? `about ${formatMinutes(step.estimatedMinutes)}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </label>
                    {left > 0 ? (
                      <Button
                        size="sm"
                        variant="quiet"
                        aria-label={`Give ${step.name} the rest`}
                        onClick={() =>
                          setTyped({ ...typed, [step.id]: String(minutesOf(value) + left) })
                        }
                      >
                        Rest
                      </Button>
                    ) : null}
                    <input
                      id={`share-${step.id}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="0"
                      aria-label={`Minutes on ${step.name}`}
                      className="h-11 w-20 rounded-md border border-line-strong bg-surface px-3 text-right tabular focus:border-cobalt focus:outline-2 focus:outline-cobalt"
                      value={value}
                      onChange={(event) => setTyped({ ...typed, [step.id]: event.target.value })}
                    />
                    <span className="w-7 text-sm text-ink-soft">min</span>
                  </li>
                );
              })}
            </ul>
            <p
              role="status"
              className={cn(
                'tabular text-sm',
                left < 0 ? 'font-medium text-iron' : 'text-ink-soft',
              )}
            >
              {total === 0
                ? 'There is less than a minute to share.'
                : left < 0
                  ? `That is ${formatMinutes(-left)} more than there is.`
                  : `${formatMinutes(given)} given out. ${
                      left > 0
                        ? `${formatMinutes(left)} stays on the project as a whole.`
                        : 'All of it.'
                    }`}
            </p>
            {split.error ? <ErrorNote error={split.error} /> : null}
            <div className="flex justify-end gap-2">
              <Button onClick={onClose}>Cancel</Button>
              <Button
                type="submit"
                variant="primary"
                pending={split.isPending}
                disabled={given === 0 || left < 0}
              >
                Share it
              </Button>
            </div>
          </form>
        )}
      </Loaded>
    </Sheet>
  );
}
