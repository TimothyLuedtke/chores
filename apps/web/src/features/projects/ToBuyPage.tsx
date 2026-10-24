import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ExternalLink } from 'lucide-react';
import type { ToBuyDto } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { plural } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Segmented } from '@/components/Choice';
import { EmptyState, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useToBuy, useUpdateSupply } from './api';
import { storeLabel, storeLink } from './store';
import { formatCents } from './SuppliesSection';

const GROUPINGS = [
  { value: 'project', label: 'Project' },
  { value: 'where', label: 'Where' },
] as const;

export interface ToBuyGroup {
  key: string;
  title: string;
  /** Set when the group is a project, for a link to it. */
  projectId: string | null;
  items: ToBuyDto[];
}

/**
 * Groups what is to buy by project, or by where to get it. Stores group as
 * written, whatever the case (named as capitalised if anyone did); links
 * group by their site; "Anywhere" is last.
 */
export function groupToBuy(items: ToBuyDto[], by: 'project' | 'where'): ToBuyGroup[] {
  const groups = new Map<string, ToBuyGroup>();
  for (const item of items) {
    const label = item.supply.store ? storeLabel(item.supply.store) : null;
    const key = by === 'project' ? item.supply.projectId : label ? label.toLowerCase() : '';
    let group = groups.get(key);
    if (!group) {
      group =
        by === 'project'
          ? { key, title: item.projectName, projectId: item.supply.projectId, items: [] }
          : { key, title: label ?? 'Anywhere', projectId: null, items: [] };
      groups.set(key, group);
    }
    // "Home Depot" reads better than "home depot" when both are used.
    if (by === 'where' && label && group.title === group.title.toLowerCase()) {
      group.title = label;
    }
    group.items.push(item);
  }
  const list = [...groups.values()];
  if (by === 'where') {
    list.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.title.localeCompare(b.title)));
  }
  return list;
}

/** What the listed things will cost, as far as costs are known. */
export function toBuyTotal(items: ToBuyDto[]): { cents: number; uncosted: number } {
  return {
    cents: items.reduce((sum, item) => sum + (item.supply.costCents ?? 0), 0),
    uncosted: items.filter((item) => item.supply.costCents === null).length,
  };
}

function ToBuyList({ items }: { items: ToBuyDto[] }) {
  const online = useOnline();
  const toast = useToast();
  const update = useUpdateSupply();
  const [params, setParams] = useSearchParams();
  const by = params.get('by') === 'where' ? 'where' : 'project';
  // Ticked here, shown ticked at once; the row goes when the list refreshes.
  const [got, setGot] = useState<ReadonlySet<string>>(new Set());

  if (items.length === 0) {
    return (
      <EmptyState title="Nothing to buy">
        Supplies not yet got, from projects still under way, gather here.
      </EmptyState>
    );
  }
  const total = toBuyTotal(items);
  const tick = (item: ToBuyDto) => {
    const { id, name } = item.supply;
    setGot((current) => new Set(current).add(id));
    update.mutate(
      { id, body: { have: true } },
      {
        onSuccess: () => toast({ message: `Got: ${name}` }),
        onError: (error) => {
          setGot((current) => new Set([...current].filter((other) => other !== id)));
          toast({ message: errorMessage(error), tone: 'error' });
        },
      },
    );
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="tabular text-ink-soft">
          {plural(items.length, 'thing')} to get
          {total.cents > 0 ? ` · ${formatCents(total.cents)}` : ''}
          {total.uncosted > 0 && total.cents > 0 ? ` (${total.uncosted} with no cost)` : ''}
        </p>
        <Segmented
          label="Group by"
          size="sm"
          options={GROUPINGS}
          value={by}
          onChange={(value) => {
            const next = new URLSearchParams(params);
            if (value === 'where') next.set('by', 'where');
            else next.delete('by');
            setParams(next, { replace: true });
          }}
        />
      </div>
      {groupToBuy(items, by).map((group) => {
        const subtotal = toBuyTotal(group.items).cents;
        return (
          <Section
            key={group.key || 'anywhere'}
            title={group.title}
            aside={subtotal > 0 ? <span className="tabular">{formatCents(subtotal)}</span> : null}
          >
            {group.projectId ? (
              <Link
                to={`/${group.projectId}`}
                className="mb-1 inline-block text-sm text-celadon hover:underline"
              >
                Open the project
              </Link>
            ) : null}
            <ul>
              {group.items.map((item) => {
                const { supply } = item;
                const link = supply.store ? storeLink(supply.store) : null;
                const details = [
                  by === 'where' ? item.projectName : null,
                  by === 'project' && supply.store && !link ? `At: ${supply.store}` : null,
                  item.stepName ? `For: ${item.stepName}` : null,
                ].filter(Boolean);
                return (
                  <li key={supply.id} className="flex items-center gap-2 border-b border-line py-1">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Got ${supply.name}`}
                        className="size-5 shrink-0 accent-(--celadon)"
                        checked={got.has(supply.id)}
                        disabled={!online || got.has(supply.id)}
                        onChange={() => tick(item)}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium">
                          {supply.name}
                          {supply.quantity ? (
                            <span className="font-normal text-ink-soft"> · {supply.quantity}</span>
                          ) : null}
                        </span>
                        {details.length > 0 ? (
                          <span className="truncate text-sm text-ink-soft">
                            {details.join(' · ')}
                          </span>
                        ) : null}
                      </span>
                    </label>
                    {link && by === 'project' ? (
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-sm text-celadon hover:underline"
                      >
                        {link.label}
                        <ExternalLink aria-hidden size={14} />
                        <span className="sr-only">(opens a new tab)</span>
                      </a>
                    ) : link ? (
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${supply.name} at ${link.label} (opens a new tab)`}
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-celadon hover:bg-sunken"
                      >
                        <ExternalLink aria-hidden size={16} />
                      </a>
                    ) : null}
                    {supply.costCents !== null ? (
                      <span className="tabular shrink-0 text-sm text-ink-faint">
                        {formatCents(supply.costCents)}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Section>
        );
      })}
    </>
  );
}

/** Everything still to get, across projects under way. */
export function ToBuyPage() {
  const toBuy = useToBuy();
  return (
    <Page>
      <PageHeader title="To buy" brandOnPhone />
      <Loaded query={toBuy}>{(items) => <ToBuyList items={items} />}</Loaded>
    </Page>
  );
}
