import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import type { ChoreDetailDto, SubtaskDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { formatMinutes } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Button, IconButton } from '@/components/Button';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { TextArea, TextField } from '@/components/Field';
import { ErrorNote, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import {
  useAddSubtask,
  useDeleteSubtask,
  useReorderSubtasks,
  useTickSubtask,
  useUpdateSubtask,
  withTick,
} from './mutations';

interface Draft {
  name: string;
  minutes: string;
  notes: string;
}

function parseMinutes(text: string): number | null | 'invalid' {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 && value <= 1440 ? value : 'invalid';
}

/** The sheet for adding a part or changing one. */
function SubtaskSheet({
  subtask,
  open,
  onOpenChange,
  onSave,
  pending,
  error,
}: {
  subtask: SubtaskDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: { name: string; estimatedMinutes: number | null; notes: string | null }) => void;
  pending: boolean;
  error: unknown;
}) {
  const [draft, setDraft] = useState<Draft>({
    name: subtask?.name ?? '',
    minutes: subtask?.estimatedMinutes == null ? '' : String(subtask.estimatedMinutes),
    notes: subtask?.notes ?? '',
  });
  const [touched, setTouched] = useState(false);
  const minutes = parseMinutes(draft.minutes);
  const nameError = touched && !draft.name.trim() ? 'Enter a name for this part' : undefined;
  const minutesError = minutes === 'invalid' ? 'Enter whole minutes' : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!draft.name.trim() || minutes === 'invalid') return;
    onSave({
      name: draft.name.trim(),
      estimatedMinutes: minutes,
      notes: draft.notes.trim() || null,
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={subtask ? 'Edit part' : 'Add a part'}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Name"
          autoFocus
          maxLength={120}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          error={nameError}
        />
        <TextField
          label="Estimated minutes"
          hint="Optional. When parts have minutes, the chore’s time is their total."
          type="number"
          inputMode="numeric"
          min={0}
          inputClassName="max-w-28"
          value={draft.minutes}
          onChange={(event) => setDraft({ ...draft, minutes: event.target.value })}
          error={minutesError}
        />
        <TextArea
          label="Notes"
          value={draft.notes}
          maxLength={2000}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
        />
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" pending={pending}>
            {subtask ? 'Save part' : 'Add part'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * A chore's parts: steps to tick off along the way. The ticks clear when the
 * chore is checked off, and the chore can be checked off with parts unticked.
 */
export function SubtaskSection({ chore: saved }: { chore: ChoreDetailDto }) {
  // Part IDs pressed and not yet saved. The query cache redraws a moment after a
  // press, and until then React would put the box back as it was.
  const [pressed, setPressed] = useState<ReadonlyMap<string, boolean>>(new Map());
  const chore = [...pressed].reduce(
    (shown, [id, ticked]) => withTick(shown, { id, ticked }),
    saved,
  );
  const online = useOnline();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<{ subtask: SubtaskDto | null } | null>(null);
  const [deleting, setDeleting] = useState<SubtaskDto | null>(null);

  const tick = useTickSubtask();
  const add = useAddSubtask(chore.id);
  const update = useUpdateSubtask();
  const remove = useDeleteSubtask();
  const reorder = useReorderSubtasks(chore.id);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });

  const pressTick = (id: string, ticked: boolean) => {
    setPressed((current) => new Map(current).set(id, ticked));
    // A promise for each press: callbacks given to mutate() run only for the latest one.
    void tick
      .mutateAsync({ id, choreId: chore.id, ticked })
      .catch(fail)
      .finally(() =>
        setPressed((current) => new Map([...current].filter(([other]) => other !== id))),
      );
  };

  const subtasks = chore.subtasks;
  const move = (index: number, by: number) => {
    const ids = subtasks.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(index + by, 0, moved);
    reorder.mutate(ids, { onError: fail });
  };

  const saving = add.isPending || update.isPending;
  const locked = !online || Boolean(chore.archivedAt);

  return (
    <Section
      title="Parts"
      aside={
        subtasks.length > 0 ? (
          <span className="tabular">
            {chore.subtasksTicked} of {chore.subtaskCount} ticked
          </span>
        ) : null
      }
    >
      {subtasks.length === 0 ? (
        <p className="py-4 text-ink-soft">
          No parts. Add some to break this chore into steps you can tick off as you go.
        </p>
      ) : (
        <ul>
          {subtasks.map((subtask, index) => (
            <li key={subtask.id} className="flex items-start gap-2 border-b border-line py-1">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-(--celadon)"
                  checked={subtask.ticked}
                  disabled={locked}
                  onChange={(event) => pressTick(subtask.id, event.target.checked)}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block font-medium',
                      subtask.ticked && 'text-ink-faint line-through decoration-line-strong',
                    )}
                  >
                    {subtask.name}
                  </span>
                  {subtask.notes ? (
                    <span className="block text-sm whitespace-pre-line text-ink-soft">
                      {subtask.notes}
                    </span>
                  ) : null}
                </span>
                {subtask.estimatedMinutes !== null ? (
                  <span className="tabular shrink-0 text-sm text-ink-faint">
                    {formatMinutes(subtask.estimatedMinutes)}
                  </span>
                ) : null}
              </label>
              {editing ? (
                <div className="flex shrink-0">
                  <IconButton
                    label={`Move ${subtask.name} up`}
                    disabled={index === 0 || reorder.isPending}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden size={18} />
                  </IconButton>
                  <IconButton
                    label={`Move ${subtask.name} down`}
                    disabled={index === subtasks.length - 1 || reorder.isPending}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden size={18} />
                  </IconButton>
                  <IconButton
                    label={`Edit ${subtask.name}`}
                    onClick={() => {
                      update.reset();
                      setSheet({ subtask });
                    }}
                  >
                    <Pencil aria-hidden size={18} />
                  </IconButton>
                  <IconButton
                    label={`Delete ${subtask.name}`}
                    className="text-iron hover:bg-iron-wash hover:text-iron"
                    onClick={() => {
                      remove.reset();
                      setDeleting(subtask);
                    }}
                  >
                    <Trash2 aria-hidden size={18} />
                  </IconButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          icon={<Plus aria-hidden size={16} />}
          disabled={locked}
          onClick={() => {
            add.reset();
            setSheet({ subtask: null });
          }}
        >
          Add a part
        </Button>
        {subtasks.length > 0 ? (
          <Button
            size="sm"
            variant="quiet"
            disabled={locked}
            aria-pressed={editing}
            onClick={() => setEditing((value) => !value)}
          >
            {editing ? 'Finish editing parts' : 'Edit parts'}
          </Button>
        ) : null}
      </div>
      {sheet ? (
        <SubtaskSheet
          key={sheet.subtask?.id ?? 'new'}
          open
          onOpenChange={(open) => !open && setSheet(null)}
          subtask={sheet.subtask}
          pending={saving}
          error={sheet.subtask ? update.error : add.error}
          onSave={(body) => {
            const done = { onSuccess: () => setSheet(null) };
            if (sheet.subtask) update.mutate({ id: sheet.subtask.id, body }, done);
            else add.mutate(body, done);
          }}
        />
      ) : null}
      {deleting ? (
        <ConfirmSheet
          title={`Delete the part “${deleting.name}”?`}
          confirmLabel="Delete part"
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            remove.mutate(deleting.id, {
              onSuccess: () => {
                setDeleting(null);
                toast({ message: `Deleted part: ${deleting.name}` });
              },
            })
          }
        >
          <p>
            {deleting.notes ? 'Its notes go with it. ' : null}The chore and its history are kept.
          </p>
        </ConfirmSheet>
      ) : null}
    </Section>
  );
}
