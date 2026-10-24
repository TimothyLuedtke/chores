import { useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/Button';
import { TextArea } from '@/components/Field';

/**
 * Notes shown where they belong, on a project or under one of its steps, and
 * written or changed right there: no form to open. Saving an empty box
 * clears them.
 */
export function InlineNotes({
  notes,
  label,
  onSave,
  pending = false,
  locked = false,
  small = false,
}: {
  notes: string | null;
  /** What the notes are for, such as "notes for Tape the edges". */
  label: string;
  /** Calls `done` once saved, which closes the box. */
  onSave: (notes: string | null, done: () => void) => void;
  pending?: boolean;
  locked?: boolean;
  /** Under a step: smaller, and only a quiet link until there are notes. */
  small?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft === null) return;
    onSave(draft.trim() || null, () => setDraft(null));
  };

  if (draft !== null) {
    return (
      <form onSubmit={submit} className="mt-1 flex flex-col gap-2">
        <TextArea
          label={label}
          hideLabel
          autoFocus
          rows={small ? 3 : 5}
          maxLength={10_000}
          placeholder="How to do it, what to watch for, what happened"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="flex gap-2">
          <Button size="sm" variant="primary" type="submit" pending={pending}>
            Save notes
          </Button>
          <Button size="sm" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className={cn(small ? 'text-sm' : 'mt-2')}>
      {notes ? (
        <p className={cn('whitespace-pre-line', small ? 'text-ink-soft' : 'text-ink')}>{notes}</p>
      ) : small ? null : (
        <p className="text-ink-soft">No notes yet.</p>
      )}
      {locked ? null : (
        <button
          type="button"
          aria-label={notes ? `Edit ${label}` : `Add ${label}`}
          className={cn(
            'inline-flex min-h-9 items-center gap-1 font-medium text-celadon hover:underline',
            small ? 'text-sm' : 'mt-1',
          )}
          onClick={() => setDraft(notes ?? '')}
        >
          {notes ? <Pencil aria-hidden size={14} /> : <Plus aria-hidden size={14} />}
          {notes ? 'Edit notes' : 'Add notes'}
        </button>
      )}
    </div>
  );
}
