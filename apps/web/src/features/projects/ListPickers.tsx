import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { AreaDto, TagDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useHouseholdLists } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { FieldGroup, SelectField, TextField } from '@/components/Field';

type Kind = 'area' | 'tag';

/**
 * A new area or tag, typed on the spot. `commit` adds what was typed (or
 * picks the one already called that, in any case) and gives its ID, so a
 * form can add a name that was typed but never added when it is saved.
 * `inline` is for a box that is always showing, such as on the By area page.
 */
export function useNewListItem(kind: Kind, { inline = false }: { inline?: boolean } = {}) {
  const queryClient = useQueryClient();
  const lists = useHouseholdLists();
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const key = kind === 'area' ? qk.areas : qk.tags;
  const create = useMutation({
    mutationFn: (name: string) =>
      api.post<AreaDto | TagDto>(kind === 'area' ? '/areas' : '/tags', { name }),
    onSuccess: (item) => {
      queryClient.setQueryData<(AreaDto | TagDto)[]>(key, (current) =>
        current && !current.some((other) => other.id === item.id) ? [...current, item] : current,
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  /** Adds the typed name, if any. Throws when the server refuses it; `error` says why. */
  const commit = async (): Promise<string | null> => {
    const name = draft.trim();
    // A form's new-area box only counts while it is showing; a page's is always there.
    if (!name || (kind === 'area' && !inline && !open)) return null;
    const existing = (kind === 'area' ? lists.areas : lists.tags).find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    );
    const id = existing?.id ?? (await create.mutateAsync(name)).id;
    setDraft('');
    setOpen(false);
    return id;
  };

  return {
    draft,
    setDraft,
    /** Areas only: whether the new-area box is showing. */
    open,
    setOpen: (value: boolean) => {
      create.reset();
      if (!value) setDraft('');
      setOpen(value);
    },
    commit,
    pending: create.isPending,
    error: create.error ? (create.error as Error).message : undefined,
  };
}

export type NewListItem = ReturnType<typeof useNewListItem>;

const NEW = '__new__';

/** An area picked from the list, or a new one added right there. */
export function AreaPicker({
  label = 'Area',
  hint,
  emptyLabel = 'No area',
  value,
  onChange,
  newArea,
}: {
  label?: string;
  hint?: string;
  emptyLabel?: string;
  value: string;
  onChange: (areaId: string) => void;
  newArea: NewListItem;
}) {
  const lists = useHouseholdLists();
  const add = async () => {
    try {
      const id = await newArea.commit();
      if (id) onChange(id);
    } catch {
      // The box shows why.
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <SelectField
        label={label}
        hint={hint}
        value={newArea.open ? NEW : value}
        onChange={(event) => {
          if (event.target.value === NEW) newArea.setOpen(true);
          else {
            newArea.setOpen(false);
            onChange(event.target.value);
          }
        }}
      >
        <option value="">{emptyLabel}</option>
        {lists.areas.map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
        <option value={NEW}>New area…</option>
      </SelectField>
      {newArea.open ? (
        <div className="flex max-w-md flex-wrap items-end gap-2">
          <TextField
            label="New area"
            autoFocus
            placeholder="Garage"
            className="min-w-40 flex-1"
            maxLength={60}
            enterKeyHint="done"
            value={newArea.draft}
            onChange={(event) => newArea.setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void add();
              }
              if (event.key === 'Escape') newArea.setOpen(false);
            }}
            error={newArea.error}
          />
          <Button
            onClick={() => void add()}
            pending={newArea.pending}
            disabled={!newArea.draft.trim()}
          >
            Add area
          </Button>
          <Button variant="quiet" onClick={() => newArea.setOpen(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Tags picked from the list, with a box to add a new one. */
export function TagPicker({
  hint,
  value,
  onChange,
  newTag,
}: {
  hint?: string;
  value: string[];
  onChange: (tagIds: string[]) => void;
  newTag: NewListItem;
}) {
  const lists = useHouseholdLists();
  const add = async () => {
    try {
      const id = await newTag.commit();
      if (id) onChange([...new Set([...value, id])]);
    } catch {
      // The box shows why.
    }
  };
  return (
    <FieldGroup legend="Tags" hint={hint}>
      {lists.tags.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {lists.tags.map((tag) => (
            <Chip
              key={tag.id}
              selected={value.includes(tag.id)}
              onToggle={() =>
                onChange(
                  value.includes(tag.id) ? value.filter((id) => id !== tag.id) : [...value, tag.id],
                )
              }
            >
              {tag.name}
            </Chip>
          ))}
        </div>
      ) : null}
      <div className="flex max-w-xs items-end gap-2">
        <TextField
          label="New tag"
          hideLabel
          placeholder="New tag"
          className="flex-1"
          maxLength={60}
          // Phone keyboards otherwise offer "Next", which moves on without adding it.
          enterKeyHint="done"
          value={newTag.draft}
          onChange={(event) => newTag.setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void add();
            }
          }}
          error={newTag.error}
        />
        <Button
          icon={<Plus aria-hidden size={16} />}
          onClick={() => void add()}
          pending={newTag.pending}
          disabled={!newTag.draft.trim()}
        >
          Add tag
        </Button>
      </div>
    </FieldGroup>
  );
}

/**
 * Adds what was typed into the new-area and new-tag boxes, and gives the
 * area and tags with them in. Null when the server refused one of them;
 * its box says why, and the form waits.
 */
export async function withNewListItems<T extends { areaId: string; tagIds: string[] }>(
  values: T,
  newArea: NewListItem,
  newTag: NewListItem,
): Promise<T | null> {
  try {
    const areaId = await newArea.commit();
    const tagId = await newTag.commit();
    return {
      ...values,
      areaId: areaId ?? values.areaId,
      tagIds: tagId ? [...new Set([...values.tagIds, tagId])] : values.tagIds,
    };
  } catch {
    return null;
  }
}
