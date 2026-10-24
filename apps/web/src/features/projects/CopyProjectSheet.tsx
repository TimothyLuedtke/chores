import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { ProjectDto } from '@chores/shared';
import { ApiError } from '@/lib/apiClient';
import { useHouseholdLists } from '@/lib/data';
import { Button } from '@/components/Button';
import { Toggle } from '@/components/Choice';
import { TextField } from '@/components/Field';
import { ErrorNote } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useCopyProject } from './api';

/**
 * What the copy becomes: another of the same kind, a template made from a
 * project, or a project started from a template.
 */
export type CopyMode = 'duplicate' | 'template' | 'start';

const TITLES: Record<CopyMode, string> = {
  duplicate: 'Duplicate',
  template: 'Save as template',
  start: 'Start a project',
};

/** Names, dates, and copies a project, then opens the copy. */
export function CopyProjectSheet({
  source,
  mode,
  onClose,
}: {
  source: ProjectDto;
  mode: CopyMode;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const lists = useHouseholdLists();
  const copy = useCopyProject();
  const asTemplate = mode === 'template' || (mode === 'duplicate' && source.isTemplate);
  const [name, setName] = useState(
    mode === 'duplicate' ? `${source.name} (copy)`.slice(0, 120) : source.name,
  );
  const [startOn, setStartOn] = useState('');
  const [includeParts, setIncludeParts] = useState(true);
  const hasParts = lists.projects.some((p) => p.parentProjectId === source.id && !p.archivedAt);
  const apiError = copy.error instanceof ApiError ? copy.error : null;
  const nameError = !name.trim() ? 'Enter a name' : apiError?.fieldMessage('name');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    copy.mutate(
      {
        id: source.id,
        body: {
          name: name.trim(),
          asTemplate,
          includeParts,
          ...(asTemplate ? {} : { startOn: startOn || null }),
        },
      },
      {
        onSuccess: (created) => {
          toast({
            message: asTemplate ? `Template saved: ${created.name}` : `Added: ${created.name}`,
          });
          onClose();
          void navigate(`/${created.id}`);
        },
      },
    );
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={TITLES[mode]}
      description={
        mode === 'template'
          ? 'A copy to start projects from, with the steps, their minutes, notes, people, and days, and the supplies. This project stays as it is.'
          : 'The steps, their minutes, notes, and people, and the supplies, all to do again. Time, the log, and ticks stay behind.'
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Name"
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={nameError}
        />
        {asTemplate ? null : (
          <TextField
            label="Starting on"
            hint="Optional. The steps' days move along with it, keeping their gaps. Left empty, the copy has no days."
            type="date"
            inputClassName="max-w-48"
            value={startOn}
            onChange={(event) => setStartOn(event.target.value)}
            error={apiError?.fieldMessage('startOn')}
          />
        )}
        {hasParts ? (
          <Toggle
            label="Include the projects inside it"
            checked={includeParts}
            onChange={setIncludeParts}
          />
        ) : null}
        {copy.error && !nameError ? <ErrorNote error={copy.error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" pending={copy.isPending}>
            {mode === 'template'
              ? 'Save template'
              : mode === 'start'
                ? 'Start project'
                : 'Duplicate'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
