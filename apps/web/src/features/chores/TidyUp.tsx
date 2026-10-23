import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Broom, Check, Sparkles } from 'lucide-react';
import type { ChoreDto, TagDto, UpdateChoreBody } from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists } from '@/lib/data';
import { joinList, plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { recordError } from '@/lib/trail';
import { Button, buttonClass } from '@/components/Button';
import { Chip } from '@/components/Choice';
import { SelectField, TextField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useAssistant } from '@/features/assistant/AssistantProvider';
import { invalidateChoreData } from './mutations';

/** What a chore has not been given yet: an area, tags, or how long it takes. */
export function missingDetails(chore: ChoreDto): string[] {
  const missing: string[] = [];
  if (!chore.areaId) missing.push('area');
  if (chore.tagIds.length === 0) missing.push('tags');
  if (chore.estimatedMinutes === null) missing.push('time');
  return missing;
}

/** Live chores that are missing an area, tags, or a time. */
export function needsTidying(chores: ChoreDto[]): ChoreDto[] {
  return chores.filter(
    (chore) =>
      !chore.archivedAt && chore.state.status !== 'FINISHED' && missingDetails(chore).length > 0,
  );
}

/** What the assistant is asked to do from here. */
export const TIDY_REQUEST =
  'Give every chore that is missing them an area and tags, and estimate how long each chore without a time takes.';

interface Draft {
  areaId: string;
  tagIds: string[];
  minutes: string;
}

const draftOf = (chore: ChoreDto): Draft => ({
  areaId: chore.areaId ?? '',
  tagIds: chore.tagIds,
  // A chore whose parts have minutes takes its time from them.
  minutes: chore.ownEstimatedMinutes === null ? '' : String(chore.ownEstimatedMinutes),
});

/** The minutes typed, or null for none. Undefined when they are not a sensible number. */
function readMinutes(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= 1440 ? value : undefined;
}

/** Only what the person changed, for the chore's PATCH. */
function changesOf(before: Draft, after: Draft): UpdateChoreBody {
  const changes: UpdateChoreBody = {};
  if (after.areaId !== before.areaId) changes.areaId = after.areaId || null;
  const sameTags =
    after.tagIds.length === before.tagIds.length &&
    after.tagIds.every((id) => before.tagIds.includes(id));
  if (!sameTags) changes.tagIds = after.tagIds;
  if (after.minutes.trim() !== before.minutes.trim()) {
    const minutes = readMinutes(after.minutes);
    if (minutes !== undefined) changes.estimatedMinutes = minutes;
  }
  return changes;
}

type RowStatus = { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string };

/**
 * Every chore missing an area, tags, or a time, each with those three to fill
 * in, saved together. The list is the one there was on opening, so a chore
 * stays put once it is filled in.
 */
function TidyUpSheet({ chores, onClose }: { chores: ChoreDto[]; onClose: () => void }) {
  const lists = useHouseholdLists();
  const queryClient = useQueryClient();
  const toast = useToast();
  const assistant = useAssistant();
  // What was saved last, to measure changes against.
  const [saved, setSaved] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(chores.map((chore) => [chore.id, draftOf(chore)])),
  );
  const [drafts, setDrafts] = useState(saved);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const [saving, setSaving] = useState(false);

  const edit = (id: string, change: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] as Draft), ...change } }));

  const changed = chores.filter(
    (chore) =>
      Object.keys(changesOf(saved[chore.id] as Draft, drafts[chore.id] as Draft)).length > 0,
  );
  const badMinutes = chores.some(
    (chore) => readMinutes((drafts[chore.id] as Draft).minutes) === undefined,
  );

  // --- A tag the household does not have yet, made here so every row can use it. ---
  const [newTag, setNewTag] = useState('');
  const addTag = useMutation({
    mutationFn: (name: string) => api.post<TagDto>('/tags', { name }),
    onSuccess: (tag) => {
      queryClient.setQueryData<TagDto[]>(qk.tags, (current) =>
        current && !current.some((t) => t.id === tag.id) ? [...current, tag] : current,
      );
      void queryClient.invalidateQueries({ queryKey: qk.tags });
      setNewTag('');
    },
  });
  const submitNewTag = () => {
    const name = newTag.trim();
    if (!name) return;
    if (lists.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) setNewTag('');
    else addTag.mutate(name);
  };

  // One at a time, so a failure shows on its own row and the rest still save.
  const saveAll = async () => {
    setSaving(true);
    let count = 0;
    for (const chore of changed) {
      const draft = drafts[chore.id] as Draft;
      setStatus((current) => ({ ...current, [chore.id]: { kind: 'saving' } }));
      try {
        await api.patch<ChoreDto>(
          `/chores/${chore.id}`,
          changesOf(saved[chore.id] as Draft, draft),
        );
        setSaved((current) => ({ ...current, [chore.id]: draft }));
        setStatus((current) => ({ ...current, [chore.id]: { kind: 'saved' } }));
        count += 1;
      } catch (error) {
        const message = errorMessage(error);
        recordError(message);
        setStatus((current) => ({ ...current, [chore.id]: { kind: 'failed', message } }));
      }
    }
    setSaving(false);
    if (count > 0) toast({ message: `Saved ${plural(count, 'chore')}` });
    void invalidateChoreData(queryClient);
  };

  // What a row still lacks, by its saved values.
  const stillMissing = (chore: ChoreDto) => {
    const draft = saved[chore.id] as Draft;
    return missingDetails({
      ...chore,
      areaId: draft.areaId || null,
      tagIds: draft.tagIds,
      estimatedMinutes: chore.estimatedMinutes ?? (readMinutes(draft.minutes) || null),
    });
  };

  return (
    <Sheet
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title="Tidy up"
      description={
        chores.length === 0
          ? 'Every chore has an area, tags, and a time.'
          : `${plural(chores.length, 'chore')} ${chores.length === 1 ? 'is' : 'are'} missing an area, tags, or a time. Fill in what you know, then save.`
      }
      footer={
        chores.length > 0 ? (
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={() => void saveAll()}
              pending={saving}
              disabled={changed.length === 0 || badMinutes}
            >
              {changed.length === 0 ? 'Save' : `Save ${plural(changed.length, 'chore')}`}
            </Button>
            <Button variant="quiet" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : undefined
      }
    >
      {chores.length > 0 ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <TextField
              label="New tag"
              hideLabel
              placeholder="New tag"
              className="w-40"
              maxLength={40}
              enterKeyHint="done"
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitNewTag();
                }
              }}
              error={addTag.error ? errorMessage(addTag.error) : undefined}
            />
            <Button onClick={submitNewTag} pending={addTag.isPending} disabled={!newTag.trim()}>
              Add tag
            </Button>
            {assistant ? (
              <Button
                variant="quiet"
                className="ml-auto text-cobalt"
                icon={<Sparkles aria-hidden size={16} />}
                onClick={() => {
                  onClose();
                  assistant.open({ ask: TIDY_REQUEST });
                }}
              >
                Ask the assistant
              </Button>
            ) : null}
          </div>

          <ul aria-label="Chores to tidy" className="mt-4 space-y-3">
            {chores.map((chore) => {
              const draft = drafts[chore.id] as Draft;
              const row = status[chore.id];
              const missing = stillMissing(chore);
              const minutesError =
                readMinutes(draft.minutes) === undefined ? 'Whole minutes, 1 to 1440' : undefined;
              return (
                <li
                  key={chore.id}
                  aria-label={chore.name}
                  className="rounded-lg border border-line p-3"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/chores/${chore.id}`}
                      className="min-w-0 truncate font-semibold hover:underline"
                    >
                      {chore.name}
                    </Link>
                    <span
                      className={cn(
                        'shrink-0 text-sm',
                        row?.kind === 'saved' && missing.length === 0
                          ? 'font-medium text-celadon'
                          : 'text-ochre',
                      )}
                    >
                      {row?.kind === 'saving' ? (
                        'Saving…'
                      ) : missing.length === 0 ? (
                        <>
                          <Check aria-hidden size={14} className="mr-1 inline" />
                          All set
                        </>
                      ) : (
                        `No ${joinList(missing)}`
                      )}
                    </span>
                  </div>
                  {row?.kind === 'failed' ? (
                    <p role="alert" className="mt-1 text-sm font-medium text-iron">
                      {row.message}
                    </p>
                  ) : null}
                  <div className="mt-2 grid grid-cols-[1fr_7rem] gap-3">
                    <SelectField
                      label="Area"
                      value={draft.areaId}
                      onChange={(event) => edit(chore.id, { areaId: event.target.value })}
                    >
                      <option value="">No area</option>
                      {lists.areas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name}
                        </option>
                      ))}
                    </SelectField>
                    <TextField
                      label="Minutes"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={1440}
                      value={draft.minutes}
                      placeholder={
                        chore.estimatedMinutes !== null && !draft.minutes
                          ? String(chore.estimatedMinutes)
                          : undefined
                      }
                      onChange={(event) => edit(chore.id, { minutes: event.target.value })}
                      error={minutesError}
                    />
                  </div>
                  <fieldset className="mt-2">
                    <legend className="sr-only">Tags for {chore.name}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {lists.tags.map((tag) => {
                        const on = draft.tagIds.includes(tag.id);
                        return (
                          <Chip
                            key={tag.id}
                            selected={on}
                            onToggle={() =>
                              edit(chore.id, {
                                tagIds: on
                                  ? draft.tagIds.filter((id) => id !== tag.id)
                                  : [...draft.tagIds, tag.id],
                              })
                            }
                          >
                            {tag.name}
                          </Chip>
                        );
                      })}
                    </div>
                  </fieldset>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </Sheet>
  );
}

/**
 * The broom on the Chores page: how many chores are missing an area, tags,
 * or a time, and the sheet to fill them in.
 */
export function TidyUpButton() {
  const [open, setOpen] = useState(false);
  // Every live chore, whatever the page is filtered to.
  const chores = useQuery({
    queryKey: qk.chores.list({}),
    queryFn: () => api.get<ChoreDto[]>('/chores', {}),
  });
  const untidy = chores.data ? needsTidying(chores.data) : null;
  // The list as it was on opening, so rows do not vanish as they are filled in.
  const [snapshot, setSnapshot] = useState<ChoreDto[]>([]);
  const count = untidy?.length ?? 0;
  const label = count > 0 ? `Tidy up: ${plural(count, 'chore')} missing details` : 'Tidy up';

  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={!untidy}
        onClick={() => {
          setSnapshot(untidy ?? []);
          setOpen(true);
        }}
        className={buttonClass('secondary', 'md', 'relative w-11 px-0!')}
      >
        <Broom aria-hidden size={20} />
        {count > 0 ? (
          <span
            aria-hidden
            className="tabular absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-ochre px-1 text-center text-xs leading-5 font-semibold text-surface"
          >
            {count}
          </span>
        ) : null}
      </button>
      {open ? <TidyUpSheet chores={snapshot} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
