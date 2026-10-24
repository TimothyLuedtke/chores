import { useState, type FormEvent } from 'react';
import { PROJECT_STATUSES, type ProjectStatus } from '@chores/shared';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatMinutes } from '@/lib/describe';
import { Button } from '@/components/Button';
import { Segmented } from '@/components/Choice';
import { SelectField, TextArea, TextField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { spanFrom } from '@/features/projects/TimeEntrySheet';
import { STATUS_LABELS } from '@/features/projects/tree';
import { zonedParts } from '@/features/projects/time';
import type { Card, ProjectCard } from './conversation';

const STATUS_OPTIONS = PROJECT_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }));

/** A step as one line: "Install Ubuntu" or "Install Ubuntu, 90 min". */
export function stepFromLine(line: string): { name: string; estimatedMinutes: number | null } {
  const match = /^(.*?),\s*(\d+)\s*(min|minutes|m|h|hr|hours?)?$/i.exec(line.trim());
  if (!match) return { name: line.trim(), estimatedMinutes: null };
  const value = Number(match[2]);
  const hours = /^h/i.test(match[3] ?? '');
  return { name: (match[1] ?? '').trim(), estimatedMinutes: hours ? value * 60 : value };
}

export function stepToLine(step: { name: string; estimatedMinutes?: number | null }): string {
  return step.estimatedMinutes ? `${step.name}, ${step.estimatedMinutes} min` : step.name;
}

type EditProps<K extends ProjectCard['kind']> = {
  card: Extract<Card, { kind: K }>;
  onDone: (change: Partial<Card>) => void;
  onClose: () => void;
};

/** A proposed new project: its name, status, notes, and steps, one per line. */
function EditNewProject({ card, onDone, onClose }: EditProps<'create_project'>) {
  const { body } = card;
  const [name, setName] = useState(body.name);
  const [status, setStatus] = useState<ProjectStatus>(body.status ?? 'PLANNED');
  const [notes, setNotes] = useState(body.notes ?? '');
  const [steps, setSteps] = useState((body.steps ?? []).map(stepToLine).join('\n'));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    // A step that keeps its name keeps its notes.
    const before = new Map((body.steps ?? []).map((step) => [step.name, step]));
    onDone({
      body: {
        ...body,
        name: name.trim(),
        status,
        notes: notes.trim() || null,
        steps: steps
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map(stepFromLine)
          .map((step) => ({ ...before.get(step.name), ...step })),
      },
    });
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title="Adjust: new project" wide>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Name"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={!name.trim() ? 'Enter a name' : undefined}
        />
        <Segmented
          label="Where it stands"
          options={STATUS_OPTIONS}
          value={status}
          onChange={setStatus}
          className="w-full sm:w-auto sm:min-w-80"
        />
        <TextArea
          label="Notes"
          rows={3}
          maxLength={10_000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
        <TextArea
          label="Steps"
          hint="One per line, in order. Add a time after a comma: “Install Ubuntu, 90 min”."
          rows={8}
          value={steps}
          onChange={(event) => setSteps(event.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">
            Done
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Time to log: who, which day, from when to when. */
function EditTime({ card, onDone, onClose }: EditProps<'log_time'>) {
  const { household, member } = useSession();
  const lists = useHouseholdLists();
  const tz = household.timezone;
  const start = zonedParts(card.body.startedAt, tz);
  const [draft, setDraft] = useState({
    memberId: card.body.memberId ?? member.id,
    date: start.date,
    start: start.time,
    end: zonedParts(card.body.endedAt, tz).time,
  });
  const span = spanFrom(draft.date, draft.start, draft.end, tz);
  const minutes = (Date.parse(span.endedAt) - Date.parse(span.startedAt)) / 60_000;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onDone({
      body: { ...card.body, memberId: draft.memberId, ...span },
      timeGuessed: false,
    });
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Adjust: ${card.projectName}`}
      description={card.stepName ?? undefined}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {lists.activeMembers.length > 1 ? (
          <SelectField
            label="Who"
            value={draft.memberId}
            onChange={(event) => setDraft({ ...draft, memberId: event.target.value })}
          >
            {lists.activeMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </SelectField>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <TextField
            label="Date"
            type="date"
            value={draft.date}
            onChange={(event) => setDraft({ ...draft, date: event.target.value })}
          />
          <TextField
            label="From"
            type="time"
            value={draft.start}
            onChange={(event) => setDraft({ ...draft, start: event.target.value })}
          />
          <TextField
            label="To"
            type="time"
            value={draft.end}
            hint={draft.end <= draft.start ? 'The next day' : undefined}
            onChange={(event) => setDraft({ ...draft, end: event.target.value })}
          />
        </div>
        <p className="tabular -mt-2 text-sm text-ink-soft">{formatMinutes(minutes)}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">
            Done
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Opens the right form for a project card. Saves nothing itself. */
export function ProjectCardEditor({
  card,
  onDone,
  onClose,
}: {
  card: ProjectCard;
  onDone: (change: Partial<Card>) => void;
  onClose: () => void;
}) {
  if (card.kind === 'create_project') {
    return <EditNewProject card={card} onDone={onDone} onClose={onClose} />;
  }
  if (card.kind === 'log_time') return <EditTime card={card} onDone={onDone} onClose={onClose} />;
  return null;
}
