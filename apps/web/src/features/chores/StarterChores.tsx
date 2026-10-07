import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StarterChoreDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { describeInterval, formatMinutes, plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { Button, ButtonLink } from '@/components/Button';
import { ErrorNote, Loaded } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { invalidateChoreData } from './mutations';

/**
 * Offered to a household with no chores yet: a ready-made set to pick from,
 * so nobody starts from a blank page.
 */
export function StarterChores() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const starters = useQuery({
    queryKey: qk.starterChores,
    queryFn: () => api.get<StarterChoreDto[]>('/starter-chores'),
    staleTime: Infinity,
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(starters.data?.map((s) => s.key));

  const byArea = useMemo(() => {
    const groups = new Map<string, StarterChoreDto[]>();
    for (const starter of starters.data ?? []) {
      groups.set(starter.area, [...(groups.get(starter.area) ?? []), starter]);
    }
    return [...groups.entries()];
  }, [starters.data]);

  const importChores = useMutation({
    mutationFn: () =>
      api.post<{ created: number }>('/starter-chores/import', { keys: [...selected] }),
    onSuccess: ({ created }) => {
      toast({ message: `Added ${plural(created, 'chore')}` });
      void invalidateChoreData(queryClient);
      void queryClient.invalidateQueries({ queryKey: qk.areas });
      void queryClient.invalidateQueries({ queryKey: qk.tags });
    },
  });

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };

  return (
    <div>
      <h2 className="text-xl">Start with some common chores</h2>
      <p className="mt-1 max-w-prose text-ink-soft">
        Untick any you do not want. Each one starts today, open to anyone, and you can change the
        schedule and who does it afterwards.
      </p>
      <Loaded query={starters}>
        {() => (
          <div className="mt-4">
            {byArea.map(([area, items]) => (
              <fieldset key={area} className="mt-5 first:mt-0">
                <legend className="w-full border-b-2 border-ink pb-1 font-semibold [font-stretch:88%]">
                  {area}
                </legend>
                {items.map((starter) => (
                  <label
                    key={starter.key}
                    className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line py-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cobalt"
                  >
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-(--cobalt)"
                      checked={selected.has(starter.key)}
                      onChange={() => toggle(starter.key)}
                    />
                    <span className="min-w-0 flex-1 font-medium">{starter.name}</span>
                    <span className="tabular shrink-0 text-right text-sm text-ink-soft">
                      {describeInterval(starter.intervalCount, starter.intervalUnit)}
                      <span className="ml-3 inline-block min-w-14 text-ink-faint">
                        {formatMinutes(starter.estimatedMinutes)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
            {importChores.error ? <ErrorNote error={importChores.error} /> : null}
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                variant="primary"
                pending={importChores.isPending}
                disabled={selected.size === 0}
                onClick={() => importChores.mutate()}
              >
                Add {plural(selected.size, 'chore')}
              </Button>
              <ButtonLink to="/chores/new">Write my own instead</ButtonLink>
            </div>
          </div>
        )}
      </Loaded>
    </div>
  );
}
