import { useState, type FormEvent } from 'react';
import type { TimeEntryDto } from '@chores/shared';
import { useHouseholdLists, useSession } from '@/lib/data';
import { addDays } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { Button } from '@/components/Button';
import { SelectField, TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { SplitTimeSheet } from './SplitTimeSheet';
import { useCreateTimeEntry, useDeleteTimeEntry, useProject, useUpdateTimeEntry } from './api';
import { projectTree } from './tree';
import { zonedInstant, zonedParts } from './time';

interface Draft {
  memberId: string;
  projectId: string;
  stepId: string;
  date: string;
  start: string;
  end: string;
  note: string;
}

/**
 * The moments a date and two times name. An end earlier than the start is
 * taken as the next morning, for work that ran past midnight.
 */
export function spanFrom(
  date: string,
  start: string,
  end: string,
  timezone: string,
): { startedAt: string; endedAt: string } {
  const startedAt = zonedInstant(date, start, timezone);
  const endDate = end <= start ? addDays(date, 1) : date;
  return { startedAt, endedAt: zonedInstant(endDate, end, timezone) };
}

/**
 * Adding time by hand, or correcting an entry: its times, project, step, and
 * note. A running timer can have its start corrected while it runs.
 */
export function TimeEntrySheet({
  entry,
  projectId,
  stepId,
  onClose,
}: {
  /** The entry to correct. None to add one. */
  entry?: TimeEntryDto;
  /** When adding from a project's page, the project it is for. */
  projectId?: string;
  stepId?: string | null;
  onClose: () => void;
}) {
  const { member, household, today } = useSession();
  const lists = useHouseholdLists();
  const tz = household.timezone;
  const create = useCreateTimeEntry();
  const update = useUpdateTimeEntry();
  const remove = useDeleteTimeEntry();
  const running = entry?.running ?? false;

  const [draft, setDraft] = useState<Draft>(() => {
    if (entry) {
      const start = zonedParts(entry.startedAt, tz);
      return {
        memberId: entry.memberId,
        projectId: entry.projectId,
        stepId: entry.stepId ?? '',
        date: start.date,
        start: start.time,
        end: entry.endedAt ? zonedParts(entry.endedAt, tz).time : '',
        note: entry.note ?? '',
      };
    }
    return {
      memberId: member.id,
      projectId: projectId ?? '',
      stepId: stepId ?? '',
      date: today,
      start: '',
      end: '',
      note: '',
    };
  });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const project = useProject(draft.projectId);
  const steps = draft.projectId ? (project.data?.steps ?? []) : [];
  const [missing, setMissing] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Finished time on a project with steps can be shared out between them.
  const shareable =
    entry !== undefined && !running && draft.projectId === entry.projectId && steps.length > 0;

  const span =
    draft.date && draft.start && (running || draft.end)
      ? running
        ? { startedAt: zonedInstant(draft.date, draft.start, tz), endedAt: undefined }
        : spanFrom(draft.date, draft.start, draft.end, tz)
      : null;
  const minutes =
    span?.endedAt !== undefined && span
      ? (Date.parse(span.endedAt) - Date.parse(span.startedAt)) / 60_000
      : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!span || !draft.projectId) {
      setMissing(true);
      return;
    }
    const common = {
      projectId: draft.projectId,
      stepId: draft.stepId || null,
      note: draft.note.trim() || null,
    };
    if (entry) {
      update.mutate(
        {
          id: entry.id,
          body: {
            ...common,
            startedAt: span.startedAt,
            ...(span.endedAt ? { endedAt: span.endedAt } : {}),
          },
        },
        { onSuccess: onClose },
      );
    } else if (span.endedAt) {
      create.mutate(
        { ...common, memberId: draft.memberId, startedAt: span.startedAt, endedAt: span.endedAt },
        { onSuccess: onClose },
      );
    }
  };

  const error = create.error ?? update.error ?? remove.error;
  const choosableProjects = projectTree(
    lists.workProjects.filter((p) => !p.archivedAt || p.id === draft.projectId),
  );

  if (sharing && entry) return <SplitTimeSheet entry={entry} onClose={onClose} />;

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={entry ? (running ? 'Running timer' : 'Time entry') : 'Add time'}
      description={
        entry?.needsReview
          ? 'This timer was left running, so the server stopped it at 12 hours. Set the real end.'
          : undefined
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {!entry && lists.activeMembers.length > 1 ? (
          <SelectField
            label="Who"
            value={draft.memberId}
            onChange={(event) => set('memberId', event.target.value)}
          >
            {lists.activeMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === member.id ? `${m.displayName} (you)` : m.displayName}
              </option>
            ))}
          </SelectField>
        ) : null}
        {projectId && !entry ? null : (
          <SelectField
            label="Project"
            value={draft.projectId}
            onChange={(event) => setDraft({ ...draft, projectId: event.target.value, stepId: '' })}
            error={missing && !draft.projectId ? 'Pick a project' : undefined}
          >
            <option value="">Pick a project</option>
            {choosableProjects.map(({ project: p, depth }) => (
              <option key={p.id} value={p.id}>
                {`${' '.repeat(depth)}${p.name}`}
              </option>
            ))}
          </SelectField>
        )}
        {steps.length > 0 ? (
          <SelectField
            label="Step"
            value={draft.stepId}
            onChange={(event) => set('stepId', event.target.value)}
          >
            <option value="">No step in particular</option>
            {steps.map((step) => (
              <option key={step.id} value={step.id}>
                {step.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <TextField
            label="Date"
            type="date"
            max={today}
            value={draft.date}
            onChange={(event) => set('date', event.target.value)}
          />
          <TextField
            label="From"
            type="time"
            value={draft.start}
            onChange={(event) => set('start', event.target.value)}
            error={missing && !draft.start ? 'Enter a time' : undefined}
          />
          {running ? null : (
            <TextField
              label="To"
              type="time"
              value={draft.end}
              hint={
                draft.end && draft.start && draft.end <= draft.start ? 'The next day' : undefined
              }
              onChange={(event) => set('end', event.target.value)}
              error={missing && !draft.end ? 'Enter a time' : undefined}
            />
          )}
        </div>
        {minutes !== null && minutes > 0 ? (
          <p className="tabular -mt-2 text-sm text-ink-soft">{formatMinutes(minutes)}</p>
        ) : null}
        <TextField
          label="Note"
          maxLength={500}
          placeholder="Optional"
          value={draft.note}
          onChange={(event) => set('note', event.target.value)}
        />
        {shareable ? (
          <div className="rounded-md bg-sunken p-3 text-sm">
            <p className="text-ink-soft">
              Worked through several steps while this ran? Give each step its share.
            </p>
            <Button size="sm" className="mt-2" onClick={() => setSharing(true)}>
              Share between steps
            </Button>
          </div>
        ) : null}
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex flex-wrap justify-between gap-2">
          {entry ? (
            <Button
              variant="danger"
              pending={remove.isPending}
              onClick={() => remove.mutate(entry.id, { onSuccess: onClose })}
            >
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" pending={create.isPending || update.isPending}>
              {entry ? 'Save' : 'Add time'}
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
