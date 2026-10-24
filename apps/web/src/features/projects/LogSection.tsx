import { useState, type FormEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { ProjectDetailDto, ProjectNoteDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useIsAdmin, useSession } from '@/lib/data';
import { formatTimestamp } from '@/lib/dates';
import { useOnline } from '@/lib/useOnline';
import { MemberName } from '@/components/Avatar';
import { Button, IconButton } from '@/components/Button';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { SelectField, TextArea } from '@/components/Field';
import { ErrorNote, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useAddNote, useDeleteNote, useUpdateNote } from './api';

function EditNoteSheet({ note, onClose }: { note: ProjectNoteDto; onClose: () => void }) {
  const update = useUpdateNote();
  const [text, setText] = useState(note.text);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    update.mutate({ id: note.id, text: text.trim() }, { onSuccess: onClose });
  };
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title="Edit log entry">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextArea
          label="Entry"
          hideLabel
          rows={6}
          maxLength={10_000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {update.error ? <ErrorNote error={update.error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant="primary"
            pending={update.isPending}
            disabled={!text.trim()}
          >
            Save
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * A project's log: dated entries written before, during, and after it, such
 * as what was decided, what went wrong, and what to remember next time.
 */
export function LogSection({ project }: { project: ProjectDetailDto }) {
  const { member } = useSession();
  const isAdmin = useIsAdmin();
  const lists = useHouseholdLists();
  const online = useOnline();
  const toast = useToast();
  const add = useAddNote();
  const remove = useDeleteNote();
  const [text, setText] = useState('');
  const [stepId, setStepId] = useState('');
  const [editing, setEditing] = useState<ProjectNoteDto | null>(null);
  const [deleting, setDeleting] = useState<ProjectNoteDto | null>(null);
  const stepName = (id: string | null) => project.steps.find((s) => s.id === id)?.name;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    add.mutate(
      { projectId: project.id, body: { text: text.trim(), stepId: stepId || null } },
      {
        onSuccess: () => {
          setText('');
          setStepId('');
        },
        onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
      },
    );
  };

  return (
    <Section
      title="Log"
      aside={project.log.length > 0 ? <span className="tabular">{project.log.length}</span> : null}
    >
      {online && !project.archivedAt ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
          <TextArea
            label="New log entry"
            hideLabel
            rows={2}
            maxLength={10_000}
            placeholder="What happened, what you decided, what to remember"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex flex-wrap items-end justify-end gap-2">
            {project.steps.length > 0 ? (
              <SelectField
                label="About the step"
                hideLabel
                className="min-w-0 flex-1 sm:max-w-xs"
                value={stepId}
                onChange={(event) => setStepId(event.target.value)}
              >
                <option value="">The whole project</option>
                {project.steps.map((step) => (
                  <option key={step.id} value={step.id}>
                    {step.name}
                  </option>
                ))}
              </SelectField>
            ) : null}
            <Button type="submit" pending={add.isPending} disabled={!text.trim()}>
              Add to the log
            </Button>
          </div>
        </form>
      ) : null}
      {project.log.length === 0 ? (
        <p className="py-4 text-ink-soft">Nothing in the log yet.</p>
      ) : (
        <ul className="mt-2">
          {project.log.map((note) => {
            const author = lists.members.find((m) => m.id === note.authorMemberId);
            const mine = note.authorMemberId === member.id;
            return (
              <li key={note.id} id={`note-${note.id}`} className="border-b border-line py-3">
                <div className="flex items-center gap-2 text-sm text-ink-soft">
                  {author ? (
                    <MemberName
                      member={author}
                      members={lists.members}
                      label={mine ? 'You' : undefined}
                      className="shrink-0"
                    />
                  ) : null}
                  <span className="tabular">{formatTimestamp(note.createdAt)}</span>
                  {note.editedAt ? <span className="text-ink-faint">· edited</span> : null}
                  {(mine || isAdmin) && online ? (
                    <span className="ml-auto flex shrink-0">
                      <IconButton label="Edit this entry" onClick={() => setEditing(note)}>
                        <Pencil aria-hidden size={16} />
                      </IconButton>
                      <IconButton
                        label="Delete this entry"
                        className="text-iron hover:bg-iron-wash hover:text-iron"
                        onClick={() => setDeleting(note)}
                      >
                        <Trash2 aria-hidden size={16} />
                      </IconButton>
                    </span>
                  ) : null}
                </div>
                {stepName(note.stepId) ? (
                  <p className="mt-1 text-sm text-ink-faint">About: {stepName(note.stepId)}</p>
                ) : null}
                <p className="mt-1 whitespace-pre-line">{note.text}</p>
              </li>
            );
          })}
        </ul>
      )}
      {editing ? <EditNoteSheet note={editing} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmSheet
          title="Delete this log entry?"
          confirmLabel="Delete entry"
          pending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
          onClose={() => setDeleting(null)}
        >
          It cannot be brought back.
        </ConfirmSheet>
      ) : null}
    </Section>
  );
}
