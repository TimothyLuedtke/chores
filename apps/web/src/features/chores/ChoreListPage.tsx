import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, ListFilter, Plus, X } from 'lucide-react';
import {
  CHORE_SORTS,
  CHORE_STATUSES,
  REPEAT_KINDS,
  type ChoreDto,
  type ChoreListQuery,
  type ChoreSort,
  type ChoreStatus,
  type RepeatKind,
} from '@chores/shared';
import { api } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession } from '@/lib/data';
import { plural } from '@/lib/describe';
import { closest } from '@/lib/fuzzy';
import { qk } from '@/lib/queryKeys';
import { Button, ButtonLink, IconButton } from '@/components/Button';
import { Toggle } from '@/components/Choice';
import { SelectField } from '@/components/Field';
import { EmptyState, Loaded, LoadingRows, Page, PageHeader } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { AssistantButton } from '@/features/assistant/AssistantButton';
import { ChoreList } from './ChoreList';
import { REPEAT_LABELS, SORT_LABELS, STATUS_LABELS } from './labels';
import { ChoreSearch } from './ChoreSearch';
import { searchChores } from './searchChores';
import { StarterChores } from './StarterChores';
import { TidyUpButton } from './TidyUp';

const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T =>
  value !== null && (list as readonly string[]).includes(value);

/** Reads the list's filters and sort from the address bar, so a view can be bookmarked or shared. */
export function parseChoreListParams(params: URLSearchParams): ChoreListQuery {
  const sort = params.get('sort');
  const status = params.get('status');
  const kind = params.get('kind');
  return {
    assignee: params.get('who') ?? undefined,
    areaId: params.get('area') ?? undefined,
    tagId: params.get('tag') ?? undefined,
    projectId: params.get('project') ?? undefined,
    status: isOneOf<ChoreStatus>(CHORE_STATUSES, status) ? status : undefined,
    repeatKind: isOneOf<RepeatKind>(REPEAT_KINDS, kind) ? kind : undefined,
    archived: params.get('archived') === 'true' ? true : undefined,
    sort: isOneOf<ChoreSort>(CHORE_SORTS, sort) ? sort : undefined,
    order: params.get('order') === 'desc' ? 'desc' : undefined,
  };
}

const PARAM_NAMES = {
  assignee: 'who',
  areaId: 'area',
  tagId: 'tag',
  projectId: 'project',
  status: 'status',
  repeatKind: 'kind',
  archived: 'archived',
  sort: 'sort',
  order: 'order',
} as const satisfies Record<keyof ChoreListQuery, string>;

export function ChoreListPage() {
  const { today, member } = useSession();
  const lists = useHouseholdLists();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = parseChoreListParams(searchParams);

  // The search narrows the loaded list in the browser, so it sits beside the
  // filters in the address but is not sent to the API.
  const search = searchParams.get('q') ?? '';

  const set = (changes: Partial<ChoreListQuery>, options: { clearSearch?: boolean } = {}) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      const name = PARAM_NAMES[key as keyof ChoreListQuery];
      if (value === undefined || value === '' || value === false) next.delete(name);
      else next.set(name, String(value));
    }
    if (options.clearSearch) next.delete('q');
    // Changing a filter keeps the page where it is, not back at the top.
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const setSearch = (text: string) => {
    const next = new URLSearchParams(searchParams);
    if (text) next.set('q', text);
    else next.delete('q');
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const chores = useQuery({
    queryKey: qk.chores.list({ ...query }),
    queryFn: () => api.get<ChoreDto[]>('/chores', { ...query }),
    placeholderData: (previous) => previous,
  });

  const chips: { kind: string; label: string; clear: Partial<ChoreListQuery> }[] = [];
  if (query.areaId)
    chips.push({
      kind: 'area',
      label: lists.areaName(query.areaId) ?? 'Area',
      clear: { areaId: undefined },
    });
  if (query.tagId)
    chips.push({
      kind: 'tag',
      label: `#${lists.tagName(query.tagId) ?? 'tag'}`,
      clear: { tagId: undefined },
    });
  if (query.projectId)
    chips.push({
      kind: 'project',
      label: lists.projectName(query.projectId) ?? 'Project',
      clear: { projectId: undefined },
    });
  if (query.status)
    chips.push({
      kind: 'status',
      label: STATUS_LABELS[query.status],
      clear: { status: undefined },
    });
  if (query.repeatKind)
    chips.push({
      kind: 'repeat',
      label: REPEAT_LABELS[query.repeatKind],
      clear: { repeatKind: undefined },
    });
  if (query.archived)
    chips.push({ kind: 'archived', label: 'Archived', clear: { archived: undefined } });
  const filtered = chips.length > 0 || Boolean(query.assignee) || Boolean(search.trim());

  return (
    <Page>
      <PageHeader
        title="Chores"
        brandOnPhone
        actions={
          <>
            <TidyUpButton />
            <AssistantButton />
            <ButtonLink to="/chores/new" variant="primary" icon={<Plus aria-hidden size={18} />}>
              New chore
            </ButtonLink>
          </>
        }
      />

      <ChoreSearch
        chores={chores.data ?? []}
        lists={lists}
        value={search}
        onChange={setSearch}
        onFilter={(changes) => set(changes, { clearSearch: true })}
      />

      <div className="mt-3 flex items-end gap-2">
        <SelectField
          label="Whose chores"
          hideLabel
          className="min-w-0 flex-1"
          value={query.assignee ?? ''}
          onChange={(event) => set({ assignee: event.target.value || undefined })}
        >
          <option value="">Everyone</option>
          <option value="me">My turn</option>
          <option value="anyone">Anyone</option>
          {lists.activeMembers
            .filter((m) => m.id !== member.id)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
        </SelectField>
        <SelectField
          label="Sort by"
          hideLabel
          className="min-w-0 flex-1"
          value={query.sort ?? 'due'}
          onChange={(event) =>
            set({
              sort: event.target.value === 'due' ? undefined : (event.target.value as ChoreSort),
            })
          }
        >
          {CHORE_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {SORT_LABELS[sort]}
            </option>
          ))}
        </SelectField>
        <IconButton
          label={query.order === 'desc' ? 'Order is reversed. Put it back' : 'Reverse the order'}
          aria-pressed={query.order === 'desc'}
          className={cn(
            'border border-line-strong bg-surface',
            query.order === 'desc' && 'border-cobalt bg-cobalt-wash text-cobalt',
          )}
          onClick={() => set({ order: query.order === 'desc' ? undefined : 'desc' })}
        >
          <ArrowUpDown aria-hidden size={18} />
        </IconButton>
        <IconButton
          label={chips.length > 0 ? `Filters, ${chips.length} on` : 'Filters'}
          className={cn(
            'border border-line-strong bg-surface',
            chips.length > 0 && 'border-cobalt bg-cobalt-wash text-cobalt',
          )}
          onClick={() => setFiltersOpen(true)}
        >
          <ListFilter aria-hidden size={18} />
        </IconButton>
      </div>

      {chips.length > 0 ? (
        <ul aria-label="Filters on" className="mt-3 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip.kind}>
              <button
                type="button"
                onClick={() => set(chip.clear)}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-cobalt-wash pr-2.5 pl-3.5 text-sm font-medium text-cobalt hover:bg-cobalt hover:text-on-cobalt"
              >
                {chip.label}
                <X aria-hidden size={14} />
                <span className="sr-only">Remove filter</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 border-t-2 border-ink">
        <Loaded query={chores} rows={6}>
          {(data) => {
            // While a new list loads, the old one is shown. An old, empty, filtered
            // list must not be taken for a household with no chores.
            if (data.length === 0 && chores.isPlaceholderData) return <LoadingRows rows={4} />;
            if (data.length === 0 && !filtered)
              return (
                <div className="pt-6">
                  <StarterChores />
                </div>
              );
            if (data.length === 0) {
              return (
                <EmptyState
                  title="No chores match."
                  action={
                    <Button onClick={() => setSearchParams({}, { replace: true })}>
                      Clear filters
                    </Button>
                  }
                >
                  Loosen the filters to see more.
                </EmptyState>
              );
            }

            // With a search, the list narrows to what it found. Unless a sort was
            // chosen, the best matches come first.
            const text = search.trim();
            const hits = text ? searchChores(data, text, lists) : null;
            const found = hits ? new Set(hits.map((hit) => hit.chore.id)) : null;
            const shown = hits
              ? query.sort
                ? data.filter((chore) => found?.has(chore.id))
                : hits.map((hit) => hit.chore)
              : data;
            if (hits && shown.length === 0) {
              const guess = closest(
                text,
                data.map((chore) => chore.name),
              );
              return (
                <EmptyState
                  title={`Nothing matches “${text}”.`}
                  action={
                    <>
                      {guess ? (
                        <Button variant="primary" onClick={() => setSearch(guess)}>
                          Search for “{guess}”
                        </Button>
                      ) : null}
                      <Button onClick={() => setSearch('')}>Clear the search</Button>
                    </>
                  }
                >
                  {guess ? `The closest name is “${guess}”.` : 'Try fewer or shorter words.'}
                  {chips.length > 0 || query.assignee ? ' The filters above narrow it too.' : ''}
                </EmptyState>
              );
            }
            return (
              <ChoreList
                chores={shown}
                today={today}
                label="Chores"
                showLastDone
                highlights={
                  hits ? new Map(hits.map((hit) => [hit.chore.id, hit.ranges])) : undefined
                }
                footer={
                  <p className="tabular mt-3 text-sm text-ink-faint">
                    {hits
                      ? `${shown.length} of ${plural(data.length, 'chore')} match “${text}”`
                      : plural(data.length, 'chore')}
                  </p>
                }
              />
            );
          }}
        </Loaded>
      </div>

      <Sheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Filter chores"
        footer={
          <>
            <Button
              onClick={() =>
                set({
                  areaId: undefined,
                  tagId: undefined,
                  projectId: undefined,
                  status: undefined,
                  repeatKind: undefined,
                  archived: undefined,
                })
              }
            >
              Clear all
            </Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>
              Show {chores.data ? plural(chores.data.length, 'chore') : 'chores'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <SelectField
            label="Area"
            value={query.areaId ?? ''}
            onChange={(e) => set({ areaId: e.target.value || undefined })}
          >
            <option value="">Any area</option>
            {lists.areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Tag"
            value={query.tagId ?? ''}
            onChange={(e) => set({ tagId: e.target.value || undefined })}
          >
            <option value="">Any tag</option>
            {lists.tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </SelectField>
          {lists.workProjects.length > 0 ? (
            <SelectField
              label="Project"
              value={query.projectId ?? ''}
              onChange={(e) => set({ projectId: e.target.value || undefined })}
            >
              <option value="">Any project</option>
              {lists.workProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                  {project.archivedAt ? ' (archived)' : ''}
                </option>
              ))}
            </SelectField>
          ) : null}
          <SelectField
            label="Status"
            value={query.status ?? ''}
            onChange={(e) =>
              set({ status: (e.target.value || undefined) as ChoreStatus | undefined })
            }
          >
            <option value="">Any status</option>
            {(['OVERDUE', 'DUE_TODAY', 'UPCOMING', 'PAUSED', 'NO_DATE', 'FINISHED'] as const).map(
              (status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ),
            )}
          </SelectField>
          <SelectField
            label="Repeats"
            value={query.repeatKind ?? ''}
            onChange={(e) =>
              set({ repeatKind: (e.target.value || undefined) as RepeatKind | undefined })
            }
          >
            <option value="">Any schedule</option>
            {REPEAT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {REPEAT_LABELS[kind]}
              </option>
            ))}
          </SelectField>
          <Toggle
            label="Archived chores"
            hint="Show the chores that were archived, in place of the current ones."
            checked={query.archived === true}
            onChange={(checked) => set({ archived: checked || undefined })}
          />
        </div>
      </Sheet>
    </Page>
  );
}
