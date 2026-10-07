import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import {
  INTERVAL_UNITS,
  type AreaDto,
  type CadencePresetBody,
  type CadencePresetDto,
  type IntervalUnit,
  type ProjectDto,
  type TagDto,
} from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { useAreas, usePresets, useProjects, useTags } from '@/lib/data';
import { describeInterval } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { Button, IconButton } from '@/components/Button';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { SelectField, TextField } from '@/components/Field';
import { ErrorNote, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from '@/features/chores/mutations';
import { UNIT_LABELS } from '@/features/chores/labels';

type Key = readonly unknown[];

/** Saves a list change, then refetches the list and everything that shows its names. */
function useListMutation<TInput, TResult>(
  queryKey: Key,
  mutationFn: (input: TInput) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
      void invalidateChoreData(queryClient);
    },
    onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
  });
}

function AddByName({
  label,
  placeholder,
  button,
  onAdd,
  pending,
}: {
  label: string;
  placeholder: string;
  button: string;
  onAdd: (name: string, done: () => void) => void;
  pending: boolean;
}) {
  const [name, setName] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onAdd(name.trim(), () => setName(''));
  };
  return (
    <form onSubmit={submit} className="mt-3 flex max-w-md items-end gap-2" noValidate>
      <TextField
        label={label}
        hideLabel
        placeholder={placeholder}
        className="flex-1"
        maxLength={60}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" pending={pending} disabled={!name.trim()}>
        {button}
      </Button>
    </form>
  );
}

function RenameSheet({
  title,
  initial,
  onSave,
  onClose,
  pending,
  error,
}: {
  title: string;
  initial: string;
  onSave: (name: string) => void;
  onClose: () => void;
  pending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(initial);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title={title}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <TextField
          label="Name"
          autoFocus
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" pending={pending} disabled={!name.trim()}>
            Save name
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function Row({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <li className="flex min-h-12 items-center gap-1 border-b border-line">
      <div className="min-w-0 flex-1 py-2">{children}</div>
      <div className="-mr-2 flex shrink-0">{actions}</div>
    </li>
  );
}

function AreasSection() {
  const areas = useAreas();
  const [renaming, setRenaming] = useState<AreaDto | null>(null);
  const [deleting, setDeleting] = useState<AreaDto | null>(null);
  const add = useListMutation(qk.areas, (name: string) => api.post<AreaDto>('/areas', { name }));
  const rename = useListMutation(qk.areas, ({ id, name }: { id: string; name: string }) =>
    api.patch<AreaDto>(`/areas/${id}`, { name }),
  );
  const remove = useListMutation(qk.areas, (id: string) => api.delete(`/areas/${id}`));
  // Moving an area swaps its place with its neighbour.
  const swap = useListMutation(qk.areas, async ([a, b]: [AreaDto, AreaDto]) => {
    await api.patch(`/areas/${a.id}`, { sortOrder: b.sortOrder });
    await api.patch(`/areas/${b.id}`, { sortOrder: a.sortOrder });
  });

  return (
    <Section title="Areas">
      <p className="mt-3 max-w-prose text-ink-soft">
        The parts of the home. The order here is the order on the By area page.
      </p>
      <Loaded query={areas} rows={3}>
        {(data) => (
          <ul className="mt-2 border-t border-line">
            {data.map((area, index) => {
              const previous = data[index - 1];
              const next = data[index + 1];
              return (
                <Row
                  key={area.id}
                  actions={
                    <>
                      <IconButton
                        label={`Move ${area.name} up`}
                        disabled={!previous || swap.isPending}
                        onClick={() => previous && swap.mutate([area, previous])}
                      >
                        <ArrowUp aria-hidden size={18} />
                      </IconButton>
                      <IconButton
                        label={`Move ${area.name} down`}
                        disabled={!next || swap.isPending}
                        onClick={() => next && swap.mutate([area, next])}
                      >
                        <ArrowDown aria-hidden size={18} />
                      </IconButton>
                      <IconButton
                        label={`Rename ${area.name}`}
                        onClick={() => {
                          rename.reset();
                          setRenaming(area);
                        }}
                      >
                        <Pencil aria-hidden size={18} />
                      </IconButton>
                      <IconButton
                        label={`Delete ${area.name}`}
                        onClick={() => {
                          remove.reset();
                          setDeleting(area);
                        }}
                      >
                        <Trash2 aria-hidden size={18} />
                      </IconButton>
                    </>
                  }
                >
                  <span className="font-medium">{area.name}</span>
                </Row>
              );
            })}
          </ul>
        )}
      </Loaded>
      <AddByName
        label="New area"
        placeholder="New area, such as Garden"
        button="Add area"
        pending={add.isPending}
        onAdd={(name, done) => add.mutate(name, { onSuccess: done })}
      />
      {renaming ? (
        <RenameSheet
          key={renaming.id}
          title={`Rename ${renaming.name}`}
          initial={renaming.name}
          pending={rename.isPending}
          error={rename.error}
          onClose={() => setRenaming(null)}
          onSave={(name) =>
            rename.mutate({ id: renaming.id, name }, { onSuccess: () => setRenaming(null) })
          }
        />
      ) : null}
      {deleting ? (
        <ConfirmSheet
          title={`Delete the area “${deleting.name}”?`}
          confirmLabel="Delete area"
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
        >
          <p>
            Its chores are kept and move to “No area”. Adding an area with the same name later does
            not put them back.
          </p>
        </ConfirmSheet>
      ) : null}
    </Section>
  );
}

function TagsSection() {
  const tags = useTags();
  const [renaming, setRenaming] = useState<TagDto | null>(null);
  const [deleting, setDeleting] = useState<TagDto | null>(null);
  const add = useListMutation(qk.tags, (name: string) => api.post<TagDto>('/tags', { name }));
  const rename = useListMutation(qk.tags, ({ id, name }: { id: string; name: string }) =>
    api.patch<TagDto>(`/tags/${id}`, { name }),
  );
  const remove = useListMutation(qk.tags, (id: string) => api.delete(`/tags/${id}`));

  return (
    <Section title="Tags">
      <p className="mt-3 max-w-prose text-ink-soft">
        Labels for chores that go together, whatever room they are in. The By tag page groups them.
      </p>
      <Loaded query={tags} rows={2}>
        {(data) =>
          data.length === 0 ? (
            <p className="mt-3 text-ink-soft">No tags yet.</p>
          ) : (
            <ul className="mt-2 border-t border-line">
              {data.map((tag) => (
                <Row
                  key={tag.id}
                  actions={
                    <>
                      <IconButton
                        label={`Rename ${tag.name}`}
                        onClick={() => {
                          rename.reset();
                          setRenaming(tag);
                        }}
                      >
                        <Pencil aria-hidden size={18} />
                      </IconButton>
                      <IconButton
                        label={`Delete ${tag.name}`}
                        onClick={() => {
                          remove.reset();
                          setDeleting(tag);
                        }}
                      >
                        <Trash2 aria-hidden size={18} />
                      </IconButton>
                    </>
                  }
                >
                  <span className="font-medium">{tag.name}</span>
                </Row>
              ))}
            </ul>
          )
        }
      </Loaded>
      <AddByName
        label="New tag"
        placeholder="New tag, such as mop"
        button="Add tag"
        pending={add.isPending}
        onAdd={(name, done) => add.mutate(name, { onSuccess: done })}
      />
      {renaming ? (
        <RenameSheet
          key={renaming.id}
          title={`Rename ${renaming.name}`}
          initial={renaming.name}
          pending={rename.isPending}
          error={rename.error}
          onClose={() => setRenaming(null)}
          onSave={(name) =>
            rename.mutate({ id: renaming.id, name }, { onSuccess: () => setRenaming(null) })
          }
        />
      ) : null}
      {deleting ? (
        <ConfirmSheet
          title={`Delete the tag “${deleting.name}”?`}
          confirmLabel="Delete tag"
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
        >
          <p>It is taken off every chore that has it. The chores themselves are kept.</p>
        </ConfirmSheet>
      ) : null}
    </Section>
  );
}

function PresetSheet({
  preset,
  onSave,
  onClose,
  pending,
  error,
}: {
  preset: CadencePresetDto | null;
  onSave: (body: CadencePresetBody) => void;
  onClose: () => void;
  pending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(preset?.name ?? '');
  const [count, setCount] = useState(String(preset?.intervalCount ?? 1));
  const [unit, setUnit] = useState<IntervalUnit>(preset?.intervalUnit ?? 'WEEK');
  const countNumber = Number(count);
  const countValid = Number.isInteger(countNumber) && countNumber >= 1 && countNumber <= 999;
  const suggested = countValid ? describeInterval(countNumber, unit) : '';

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={preset ? 'Edit preset' : 'Add a preset'}
    >
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!countValid) return;
          onSave({
            name: name.trim() || suggested,
            intervalCount: countNumber,
            intervalUnit: unit,
          });
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Every"
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            value={count}
            onChange={(event) => setCount(event.target.value)}
            error={countValid ? undefined : 'Enter a number from 1 to 999'}
          />
          <SelectField
            label="Unit"
            value={unit}
            onChange={(event) => setUnit(event.target.value as IntervalUnit)}
          >
            {INTERVAL_UNITS.map((option) => (
              <option key={option} value={option}>
                {UNIT_LABELS[option]}
              </option>
            ))}
          </SelectField>
        </div>
        <TextField
          label="Name"
          hint="Shown on the button in the chore form. Leave empty to use the wording on the right."
          placeholder={suggested}
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {error ? <ErrorNote error={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" pending={pending}>
            {preset ? 'Save preset' : 'Add preset'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function PresetsSection() {
  const presets = usePresets();
  const [sheet, setSheet] = useState<{ preset: CadencePresetDto | null } | null>(null);
  const add = useListMutation(qk.presets, (body: CadencePresetBody) =>
    api.post<CadencePresetDto>('/cadence-presets', body),
  );
  const update = useListMutation(
    qk.presets,
    ({ id, body }: { id: string; body: CadencePresetBody }) =>
      api.patch<CadencePresetDto>(`/cadence-presets/${id}`, body),
  );
  const remove = useListMutation(qk.presets, (id: string) => api.delete(`/cadence-presets/${id}`));

  return (
    <Section title="Repeat presets">
      <p className="mt-3 max-w-prose text-ink-soft">
        One-press choices for “how often” when adding a chore. Changing one here does not change
        chores already made.
      </p>
      <Loaded query={presets} rows={3}>
        {(data) => (
          <ul className="mt-2 border-t border-line">
            {data.map((preset) => (
              <Row
                key={preset.id}
                actions={
                  <>
                    <IconButton
                      label={`Edit ${preset.name}`}
                      onClick={() => {
                        update.reset();
                        setSheet({ preset });
                      }}
                    >
                      <Pencil aria-hidden size={18} />
                    </IconButton>
                    <IconButton
                      label={`Delete ${preset.name}`}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(preset.id)}
                    >
                      <Trash2 aria-hidden size={18} />
                    </IconButton>
                  </>
                }
              >
                <span className="font-medium">{preset.name}</span>
                {describeInterval(preset.intervalCount, preset.intervalUnit) !== preset.name ? (
                  <span className="ml-3 text-sm text-ink-soft">
                    {describeInterval(preset.intervalCount, preset.intervalUnit)}
                  </span>
                ) : null}
              </Row>
            ))}
          </ul>
        )}
      </Loaded>
      <Button
        className="mt-3"
        onClick={() => {
          add.reset();
          setSheet({ preset: null });
        }}
      >
        Add a preset
      </Button>
      {sheet ? (
        <PresetSheet
          key={sheet.preset?.id ?? 'new'}
          preset={sheet.preset}
          pending={add.isPending || update.isPending}
          error={sheet.preset ? update.error : add.error}
          onClose={() => setSheet(null)}
          onSave={(body) => {
            const done = { onSuccess: () => setSheet(null) };
            if (sheet.preset) update.mutate({ id: sheet.preset.id, body }, done);
            else add.mutate(body, done);
          }}
        />
      ) : null}
    </Section>
  );
}

function ProjectsSection() {
  const projects = useProjects();
  const [renaming, setRenaming] = useState<ProjectDto | null>(null);
  const add = useListMutation(qk.projects, (name: string) =>
    api.post<ProjectDto>('/projects', { name }),
  );
  const update = useListMutation(
    qk.projects,
    ({ id, body }: { id: string; body: { name?: string; archived?: boolean } }) =>
      api.patch<ProjectDto>(`/projects/${id}`, body),
  );
  const archive = useListMutation(qk.projects, (id: string) => api.delete(`/projects/${id}`));

  return (
    <Section title="Projects">
      <p className="mt-3 max-w-prose text-ink-soft">
        A label for tasks that belong to one bigger job, such as “Spring clean” or “Guest room”.
        Filter the chore list or the calendar by project to see them together.
      </p>
      <Loaded query={projects} rows={1}>
        {(data) =>
          data.length === 0 ? (
            <p className="mt-3 text-ink-soft">No projects yet.</p>
          ) : (
            <ul className="mt-2 border-t border-line">
              {data.map((project) => (
                <Row
                  key={project.id}
                  actions={
                    project.archivedAt ? (
                      <Button
                        size="sm"
                        variant="quiet"
                        icon={<ArchiveRestore aria-hidden size={16} />}
                        onClick={() => update.mutate({ id: project.id, body: { archived: false } })}
                      >
                        Restore
                      </Button>
                    ) : (
                      <>
                        <IconButton
                          label={`Rename ${project.name}`}
                          onClick={() => {
                            update.reset();
                            setRenaming(project);
                          }}
                        >
                          <Pencil aria-hidden size={18} />
                        </IconButton>
                        <IconButton
                          label={`Archive ${project.name}`}
                          disabled={archive.isPending}
                          onClick={() => archive.mutate(project.id)}
                        >
                          <Trash2 aria-hidden size={18} />
                        </IconButton>
                      </>
                    )
                  }
                >
                  <span className={project.archivedAt ? 'text-ink-soft' : 'font-medium'}>
                    {project.name}
                  </span>
                  {project.archivedAt ? (
                    <span className="ml-3 text-sm text-ink-faint">Archived</span>
                  ) : null}
                </Row>
              ))}
            </ul>
          )
        }
      </Loaded>
      <AddByName
        label="New project"
        placeholder="New project, such as Spring clean"
        button="Add project"
        pending={add.isPending}
        onAdd={(name, done) => add.mutate(name, { onSuccess: done })}
      />
      {renaming ? (
        <RenameSheet
          key={renaming.id}
          title={`Rename ${renaming.name}`}
          initial={renaming.name}
          pending={update.isPending}
          error={update.error}
          onClose={() => setRenaming(null)}
          onSave={(name) =>
            update.mutate(
              { id: renaming.id, body: { name } },
              { onSuccess: () => setRenaming(null) },
            )
          }
        />
      ) : null}
    </Section>
  );
}

/** The household's own vocabulary: the lists a chore's fields are picked from. */
export function ListsPage() {
  return (
    <Page>
      <PageHeader
        title="Lists"
        lead="The areas, tags, presets, and projects that chores are sorted into. Everyone in the household can change them."
        back={{ to: '/more', label: 'More', phoneOnly: true }}
      />
      <AreasSection />
      <TagsSection />
      <PresetsSection />
      <ProjectsSection />
    </Page>
  );
}
