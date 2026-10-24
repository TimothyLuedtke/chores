import { useRef } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ProjectStepDto, ProjectStepEdit } from '@chores/shared';
import { cn } from '@/lib/cn';
import { formatMinutes } from '@/lib/describe';
import { Button, IconButton } from '@/components/Button';
import { FieldGroup, TextField } from '@/components/Field';

/** One step as the edit form holds it. New steps have no id yet. */
export interface StepRow {
  key: string;
  id?: string;
  name: string;
  minutes: string;
  plannedOn: string;
  done: boolean;
  trackedMinutes: number;
}

export function stepRows(steps: ProjectStepDto[]): StepRow[] {
  return steps.map((step) => ({
    key: step.id,
    id: step.id,
    name: step.name,
    minutes: step.estimatedMinutes === null ? '' : String(step.estimatedMinutes),
    plannedOn: step.plannedOn ?? '',
    done: step.done,
    trackedMinutes: step.trackedMinutes,
  }));
}

export function parseMinutes(text: string): number | null | 'invalid' {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 && value <= 100_000 ? value : 'invalid';
}

/** A row's problem, if it has one. A new row left blank is simply dropped. */
function rowError(row: StepRow): { name?: string; minutes?: string } {
  return {
    name: row.id && !row.name.trim() ? 'Enter a name for the step' : undefined,
    minutes: parseMinutes(row.minutes) === 'invalid' ? 'Whole minutes' : undefined,
  };
}

export function stepRowsValid(rows: StepRow[]): boolean {
  return rows.every((row) => {
    const error = rowError(row);
    return !error.name && !error.minutes;
  });
}

/** True when the form changed the steps: their names, minutes, order, or number. */
export function stepsChanged(rows: StepRow[], removed: StepRow[], initial: StepRow[]): boolean {
  const shape = (list: StepRow[]) =>
    list.map((row) => [row.id, row.name.trim(), row.minutes.trim(), row.plannedOn]);
  return removed.length > 0 || JSON.stringify(shape(rows)) !== JSON.stringify(shape(initial));
}

/** What the form sends: the steps in order, and the ones taken out. */
export function stepsBody(rows: StepRow[], removed: StepRow[]) {
  const steps: ProjectStepEdit[] = rows
    .filter((row) => row.id || row.name.trim())
    .map((row) => {
      const minutes = parseMinutes(row.minutes);
      return {
        ...(row.id ? { id: row.id } : {}),
        name: row.name.trim().slice(0, 120),
        estimatedMinutes: minutes === 'invalid' ? undefined : minutes,
        plannedOn: row.plannedOn || null,
      };
    });
  return { steps, removeStepIds: removed.flatMap((row) => (row.id ? [row.id] : [])) };
}

let nextKey = 0;

/**
 * The project's steps in the edit form: renamed, re-estimated, moved, added,
 * and taken out, all saved with the project. Ticks, notes, and people stay
 * on the project's page.
 */
export function StepsEditor({
  rows,
  removed,
  onChange,
  showErrors,
}: {
  rows: StepRow[];
  removed: StepRow[];
  onChange: (rows: StepRow[], removed: StepRow[]) => void;
  showErrors: boolean;
}) {
  const list = useRef<HTMLOListElement>(null);

  const setRow = (index: number, patch: Partial<StepRow>) =>
    onChange(
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
      removed,
    );
  const move = (index: number, by: number) => {
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + by, 0, moved);
    onChange(next, removed);
  };
  const remove = (index: number) => {
    const row = rows[index];
    if (!row) return;
    onChange(
      rows.filter((_, i) => i !== index),
      row.id ? [...removed, row] : removed,
    );
  };
  const keep = (row: StepRow) =>
    onChange(
      [...rows, row],
      removed.filter((r) => r.key !== row.key),
    );
  const add = () => {
    nextKey += 1;
    onChange(
      [
        ...rows,
        {
          key: `new-${nextKey}`,
          name: '',
          minutes: '',
          plannedOn: '',
          done: false,
          trackedMinutes: 0,
        },
      ],
      removed,
    );
    // Focus the new row's name once it is drawn.
    requestAnimationFrame(() => {
      const inputs = list.current?.querySelectorAll<HTMLInputElement>('input[data-step-name]');
      inputs?.[inputs.length - 1]?.focus();
    });
  };

  return (
    <FieldGroup
      legend="Steps"
      hint="In order, with the minutes each should take and the day it is planned for. Tick them off, add notes, and name people on the project's page."
    >
      {rows.length > 0 ? (
        <ol ref={list} className="flex flex-col gap-2">
          {rows.map((row, index) => {
            const error = showErrors ? rowError(row) : {};
            const label = row.name.trim() || `step ${index + 1}`;
            return (
              <li key={row.key} className="flex flex-wrap items-start gap-1 sm:flex-nowrap">
                <span
                  aria-hidden
                  className="tabular mt-3 w-6 shrink-0 text-right text-sm text-ink-faint"
                >
                  {index + 1}.
                </span>
                <TextField
                  label={`Step ${index + 1}`}
                  hideLabel
                  data-step-name
                  maxLength={120}
                  placeholder="What to do"
                  className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-0"
                  inputClassName={cn(row.done && 'text-ink-soft line-through')}
                  value={row.name}
                  onChange={(event) => setRow(index, { name: event.target.value })}
                  error={error.name}
                />
                <div className="flex flex-wrap items-start gap-1 pl-7 sm:flex-nowrap sm:pl-0">
                  <TextField
                    label={`Minutes for ${label}`}
                    hideLabel
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="min"
                    className="w-20 shrink-0"
                    value={row.minutes}
                    onChange={(event) => setRow(index, { minutes: event.target.value })}
                    error={error.minutes}
                  />
                  <TextField
                    label={`Day for ${label}`}
                    hideLabel
                    type="date"
                    className="w-40 shrink-0"
                    value={row.plannedOn}
                    onChange={(event) => setRow(index, { plannedOn: event.target.value })}
                  />
                  <IconButton
                    label={`Move ${label} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden size={18} />
                  </IconButton>
                  <IconButton
                    label={`Move ${label} down`}
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden size={18} />
                  </IconButton>
                  <IconButton label={`Remove ${label}`} onClick={() => remove(index)}>
                    <Trash2 aria-hidden size={18} />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-ink-soft">No steps yet.</p>
      )}
      <Button size="sm" className="mt-2" icon={<Plus aria-hidden size={16} />} onClick={add}>
        Add a step
      </Button>
      {removed.length > 0 ? (
        <div className="mt-3 rounded-md bg-sunken p-3 text-sm">
          <p className="text-ink-soft">
            Taken out when you save. Time tracked on them stays with the project.
          </p>
          <ul className="mt-1">
            {removed.map((row) => (
              <li key={row.key} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  {row.name}
                  {row.trackedMinutes > 0 ? (
                    <span className="text-ink-faint">
                      {' '}
                      · {formatMinutes(row.trackedMinutes)} tracked
                    </span>
                  ) : null}
                </span>
                <Button size="sm" variant="quiet" onClick={() => keep(row)}>
                  Keep
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </FieldGroup>
  );
}
