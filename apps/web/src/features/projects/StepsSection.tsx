import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, ChartGantt, Plus } from 'lucide-react';
import type { ProjectDetailDto, ProjectStepDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDay } from '@/lib/dates';
import { formatMinutes, plural } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Button, IconButton } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { FieldGroup, SelectField, TextArea, TextField } from '@/components/Field';
import { ErrorNote, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import {
  useAddStep,
  useDeleteStep,
  useMakeSubProject,
  useReorderSteps,
  useUpdateStep,
} from './api';
import { InlineNotes } from './InlineNotes';
import { StepDate } from './StepDate';
import { parseMinutes } from './StepsEditor';
import { PeoplePicker, PeopleStack } from './People';
import { TimeButton } from './TimeButton';

/** A step's details: its notes, estimate, people, area and tags, and turning it into a project. */
function StepSheet({
  step,
  project,
  onClose,
}: {
  step: ProjectStepDto;
  project: ProjectDetailDto;
  onClose: () => void;
}) {
  const lists = useHouseholdLists();
  const update = useUpdateStep();
  const remove = useDeleteStep();
  const makeProject = useMakeSubProject();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState({
    name: step.name,
    notes: step.notes ?? '',
    minutes: step.estimatedMinutes === null ? '' : String(step.estimatedMinutes),
    plannedOn: step.plannedOn ?? '',
    areaId: step.areaId ?? '',
    tagIds: step.tagIds,
    memberIds: step.memberIds,
  });
  const minutes = parseMinutes(draft.minutes);
  const subProject = step.subProjectId
    ? lists.projects.find((p) => p.id === step.subProjectId)
    : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim() || minutes === 'invalid') return;
    update.mutate(
      {
        id: step.id,
        body: {
          name: draft.name.trim(),
          notes: draft.notes.trim() || null,
          estimatedMinutes: minutes,
          plannedOn: draft.plannedOn || null,
          areaId: draft.areaId || null,
          tagIds: draft.tagIds,
          memberIds: draft.memberIds,
        },
      },
      { onSuccess: onClose },
    );
  };

  return (
    <>
      <Sheet
        open={!confirmDelete}
        onOpenChange={(open) => !open && onClose()}
        title="Step"
        description={
          step.trackedMinutes > 0
            ? `${formatMinutes(step.trackedMinutes)} tracked so far.`
            : undefined
        }
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <TextField
            label="Name"
            maxLength={120}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            error={!draft.name.trim() ? 'Enter a name for the step' : undefined}
          />
          <TextField
            label="Estimated minutes"
            type="number"
            inputMode="numeric"
            min={0}
            inputClassName="max-w-32"
            value={draft.minutes}
            onChange={(event) => setDraft({ ...draft, minutes: event.target.value })}
            error={minutes === 'invalid' ? 'Enter whole minutes' : undefined}
          />
          <TextField
            label="Planned for"
            type="date"
            inputClassName="max-w-48"
            value={draft.plannedOn}
            onChange={(event) => setDraft({ ...draft, plannedOn: event.target.value })}
          />
          <TextArea
            label="Notes"
            rows={4}
            maxLength={10_000}
            value={draft.notes}
            onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
          />
          <PeoplePicker
            hint="Anyone named here is on the project too."
            value={draft.memberIds}
            onChange={(memberIds) => setDraft({ ...draft, memberIds })}
          />
          <SelectField
            label="Area"
            hint="Leave it to count under the project's area."
            value={draft.areaId}
            onChange={(event) => setDraft({ ...draft, areaId: event.target.value })}
          >
            <option value="">The project's</option>
            {lists.areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </SelectField>
          {lists.tags.length > 0 ? (
            <FieldGroup legend="Tags" hint="None means the project's tags.">
              <div className="flex flex-wrap gap-2">
                {lists.tags.map((tag) => (
                  <Chip
                    key={tag.id}
                    selected={draft.tagIds.includes(tag.id)}
                    onToggle={() =>
                      setDraft({
                        ...draft,
                        tagIds: draft.tagIds.includes(tag.id)
                          ? draft.tagIds.filter((id) => id !== tag.id)
                          : [...draft.tagIds, tag.id],
                      })
                    }
                  >
                    {tag.name}
                  </Chip>
                ))}
              </div>
            </FieldGroup>
          ) : null}
          <div className="rounded-md bg-sunken p-3 text-sm">
            {subProject ? (
              <p>
                This step is a project of its own:{' '}
                <Link
                  to={`/${subProject.id}`}
                  className="font-semibold text-celadon underline underline-offset-4"
                  onClick={onClose}
                >
                  {subProject.name}
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="text-ink-soft">
                  Too big for one step? Make it a project inside {project.name}, with steps of its
                  own.
                </p>
                <Button
                  size="sm"
                  className="mt-2"
                  icon={<ChartGantt aria-hidden size={16} />}
                  pending={makeProject.isPending}
                  onClick={() => makeProject.mutate(step.id, { onSuccess: onClose })}
                >
                  Make it a project
                </Button>
                {makeProject.error ? <ErrorNote error={makeProject.error} /> : null}
              </>
            )}
          </div>
          {update.error ? <ErrorNote error={update.error} /> : null}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete step
            </Button>
            <div className="flex gap-2">
              <Button onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="primary" pending={update.isPending}>
                Save step
              </Button>
            </div>
          </div>
        </form>
      </Sheet>
      {confirmDelete ? (
        <ConfirmSheet
          title={`Delete “${step.name}”?`}
          confirmLabel="Delete step"
          pending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate(step.id, { onSuccess: onClose })}
          onClose={() => setConfirmDelete(false)}
        >
          Time tracked on it stays with the project.
          {subProject ? ` ${subProject.name} stays too, still inside ${project.name}.` : ''}
        </ConfirmSheet>
      ) : null}
    </>
  );
}

/** A project's steps, in order: ticked off, timed, and opened for detail. */
export function StepsSection({ project }: { project: ProjectDetailDto }) {
  const { today } = useSession();
  const online = useOnline();
  const toast = useToast();
  const lists = useHouseholdLists();
  const add = useAddStep();
  const update = useUpdateStep();
  const reorder = useReorderSteps();
  const [newStep, setNewStep] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<ProjectStepDto | null>(null);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });
  const locked = !online || Boolean(project.archivedAt);
  const steps = project.steps;

  const move = (index: number, by: number) => {
    const ids = steps.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(index + by, 0, moved);
    reorder.mutate({ projectId: project.id, stepIds: ids }, { onError: fail });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = newStep.trim();
    if (!name) return;
    add.mutate(
      { projectId: project.id, body: { name } },
      { onSuccess: () => setNewStep(''), onError: fail },
    );
  };

  return (
    <Section
      title="Steps"
      aside={
        steps.length > 0 ? (
          <span className="tabular">
            {project.isTemplate
              ? plural(project.stepCount, 'step')
              : `${project.stepsDone} of ${project.stepCount} done`}
          </span>
        ) : null
      }
    >
      {steps.length === 0 ? (
        <p className="py-4 text-ink-soft">
          No steps yet. List them before you start, add them as you go, or write them up after.
        </p>
      ) : (
        <ol>
          {steps.map((step, index) => {
            const subProject = step.subProjectId
              ? lists.projects.find((p) => p.id === step.subProjectId)
              : undefined;
            const time = [
              step.trackedMinutes > 0 ? formatMinutes(step.trackedMinutes) : null,
              step.estimatedMinutes !== null
                ? `${step.trackedMinutes > 0 ? 'of ' : ''}${formatMinutes(step.estimatedMinutes)}`
                : null,
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <li key={step.id} id={`step-${step.id}`} className="border-b border-line py-1">
                <div className="flex items-center gap-1">
                  {/* A template's steps are a plan to copy: nothing to tick or time. */}
                  {project.isTemplate ? (
                    <span
                      aria-hidden
                      className="tabular w-5 shrink-0 text-right text-sm text-ink-faint"
                    >
                      {index + 1}.
                    </span>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`${step.name} done`}
                      className="size-5 shrink-0 accent-(--celadon)"
                      checked={step.done}
                      disabled={locked}
                      onChange={(event) =>
                        update.mutate(
                          { id: step.id, body: { done: event.target.checked } },
                          { onError: fail },
                        )
                      }
                    />
                  )}
                  <button
                    type="button"
                    className="flex min-h-11 min-w-0 flex-1 flex-col items-start rounded-md px-2 py-2 text-left hover:bg-sunken"
                    onClick={() => setOpen(step)}
                  >
                    <span
                      className={cn(
                        'font-medium',
                        step.done && 'text-ink-faint line-through decoration-line-strong',
                      )}
                    >
                      {step.name}
                    </span>
                    {subProject ? (
                      <span className="text-sm text-celadon">A project of its own</span>
                    ) : null}
                    {step.plannedOn && !step.done ? (
                      project.isTemplate ? (
                        <span className="text-sm text-ink-soft">
                          {formatDay(step.plannedOn, today)}
                        </span>
                      ) : (
                        <StepDate plannedOn={step.plannedOn} today={today} />
                      )
                    ) : null}
                  </button>
                  <PeopleStack memberIds={step.memberIds} />
                  {time ? (
                    <span className="tabular shrink-0 text-sm text-ink-faint">{time}</span>
                  ) : null}
                  {editing ? (
                    <div className="flex shrink-0">
                      <IconButton
                        label={`Move ${step.name} up`}
                        disabled={index === 0 || reorder.isPending}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp aria-hidden size={18} />
                      </IconButton>
                      <IconButton
                        label={`Move ${step.name} down`}
                        disabled={index === steps.length - 1 || reorder.isPending}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown aria-hidden size={18} />
                      </IconButton>
                    </div>
                  ) : project.archivedAt || project.isTemplate ? null : (
                    <TimeButton projectId={project.id} stepId={step.id} name={step.name} />
                  )}
                </div>
                {/* Each step's notes, read and written right in the checklist. */}
                <div className="pl-7">
                  <InlineNotes
                    small
                    notes={step.notes}
                    label={`notes for ${step.name}`}
                    locked={locked}
                    pending={update.isPending}
                    onSave={(notes, done) =>
                      update.mutate(
                        { id: step.id, body: { notes } },
                        { onSuccess: done, onError: fail },
                      )
                    }
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {locked ? null : (
        <form onSubmit={submit} className="mt-3 flex items-end gap-2">
          <TextField
            label="New step"
            hideLabel
            placeholder="Add a step"
            maxLength={120}
            className="max-w-md flex-1"
            value={newStep}
            onChange={(event) => setNewStep(event.target.value)}
          />
          <Button
            type="submit"
            icon={<Plus aria-hidden size={16} />}
            pending={add.isPending}
            disabled={!newStep.trim()}
          >
            Add
          </Button>
          {steps.length > 1 ? (
            <Button variant="quiet" aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
              {editing ? 'Done' : 'Reorder'}
            </Button>
          ) : null}
        </form>
      )}
      {open ? <StepSheet step={open} project={project} onClose={() => setOpen(null)} /> : null}
    </Section>
  );
}
