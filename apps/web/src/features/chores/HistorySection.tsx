import { useState, type FormEvent } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import type { ChoreDetailDto, CompletionDto, CompletionPage, ISODate } from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { useHouseholdLists } from '@/lib/data';
import { agoLabel, formatDate } from '@/lib/dates';
import { formatMinutes, namesOf } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { useOnline } from '@/lib/useOnline';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { Menu } from '@/components/Menu';
import { ErrorNote, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { useUndoCompletion, useUpdateCompletion } from './mutations';

function EditCompletionSheet({
  completion,
  today,
  onClose,
}: {
  completion: CompletionDto;
  today: ISODate;
  onClose: () => void;
}) {
  const update = useUpdateCompletion();
  const [doneOn, setDoneOn] = useState(completion.doneOn);
  const [minutes, setMinutes] = useState(
    completion.actualMinutes === null ? '' : String(completion.actualMinutes),
  );
  const parsed = minutes.trim() === '' ? null : Number(minutes);
  const minutesError =
    parsed !== null && (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440)
      ? 'Enter whole minutes, up to 1440'
      : undefined;
  const apiError = update.error instanceof ApiError ? update.error : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (minutesError || !doneOn) return;
    update.mutate(
      { id: completion.id, body: { doneOn, actualMinutes: parsed } },
      { onSuccess: onClose },
    );
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title="Edit this entry">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <TextField
          label="Done on"
          type="date"
          max={today}
          value={doneOn}
          onChange={(event) => setDoneOn(event.target.value)}
          error={apiError?.fieldMessage('doneOn')}
        />
        <TextField
          label="Minutes it took"
          hint={
            completion.estimatedMinutes
              ? `Leave empty to count the estimate, ${formatMinutes(completion.estimatedMinutes)}.`
              : 'Leave empty if it was not timed.'
          }
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          inputClassName="max-w-28"
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          error={minutesError ?? apiError?.fieldMessage('actualMinutes')}
        />
        {update.error && (apiError?.details.length ?? 0) === 0 ? (
          <ErrorNote error={update.error} />
        ) : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" pending={update.isPending}>
            Save entry
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Each time the chore was done: when, by whom, and how long it took. */
export function HistorySection({ chore, today }: { chore: ChoreDetailDto; today: ISODate }) {
  const { members } = useHouseholdLists();
  const online = useOnline();
  const toast = useToast();
  const undo = useUndoCompletion();
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<CompletionDto | null>(null);

  const pages = useInfiniteQuery({
    queryKey: qk.chores.completions(chore.id),
    queryFn: ({ pageParam }) =>
      api.get<CompletionPage>(`/chores/${chore.id}/completions`, { limit: 25, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: showAll,
  });

  const all = pages.data?.pages.flatMap((page) => page.items);
  const completions = showAll && all ? all : chore.recentCompletions;
  // The chore arrives with its ten latest entries. There may be more.
  const mayHaveMore = !showAll && chore.recentCompletions.length >= 10;

  return (
    <Section title="History">
      {completions.length === 0 ? (
        <p className="py-4 text-ink-soft">
          Not done yet. Each time it is checked off, it is listed here.
        </p>
      ) : (
        <ul>
          {completions.map((completion) => {
            const took = completion.actualMinutes ?? completion.estimatedMinutes;
            return (
              <li key={completion.id} className="flex items-center gap-2 border-b border-line py-1">
                <div className="min-w-0 flex-1 py-1.5">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">
                      {namesOf(completion.participantIds, members)}
                    </span>
                    <span className="tabular shrink-0 text-sm text-ink-soft">
                      {agoLabel(completion.doneOn, today)}
                    </span>
                  </p>
                  <p className="tabular flex flex-wrap gap-x-3.5 text-sm text-ink-faint">
                    <span>
                      {formatDate(
                        completion.doneOn,
                        'long',
                        completion.doneOn.slice(0, 4) !== today.slice(0, 4),
                      )}
                    </span>
                    {took !== null ? (
                      <span>
                        {formatMinutes(took)}
                        {completion.actualMinutes === null ? ' estimated' : ' timed'}
                      </span>
                    ) : null}
                    {completion.participantIds.length > 1 ? <span>Done together</span> : null}
                  </p>
                </div>
                <Menu
                  label={`More for the entry on ${formatDate(completion.doneOn, 'long')}`}
                  className="-mr-2"
                  items={[
                    {
                      label: 'Edit date or minutes',
                      icon: <Pencil aria-hidden size={16} />,
                      disabled: !online,
                      onSelect: () => setEditing(completion),
                    },
                    {
                      label: 'Remove entry',
                      icon: <Trash2 aria-hidden size={16} />,
                      danger: true,
                      disabled: !online || undo.isPending,
                      onSelect: () =>
                        undo.mutate(completion.id, {
                          onSuccess: () => toast({ message: 'Entry removed' }),
                          onError: (error) =>
                            toast({ message: errorMessage(error), tone: 'error' }),
                        }),
                    },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {pages.isError ? (
        <ErrorNote error={pages.error} onRetry={() => void pages.refetch()} />
      ) : null}
      {mayHaveMore ? (
        <Button size="sm" variant="quiet" className="mt-2 -ml-3" onClick={() => setShowAll(true)}>
          Show earlier entries
        </Button>
      ) : null}
      {showAll && pages.hasNextPage ? (
        <Button
          size="sm"
          variant="quiet"
          className="mt-2 -ml-3"
          pending={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          Show more
        </Button>
      ) : null}
      {editing ? (
        <EditCompletionSheet
          key={editing.id}
          completion={editing}
          today={today}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Section>
  );
}
