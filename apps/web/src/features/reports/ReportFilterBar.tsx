import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { ReportSource } from '@chores/shared';
import { useHouseholdLists } from '@/lib/data';
import { Button } from '@/components/Button';
import { Chip, Segmented } from '@/components/Choice';
import { FieldGroup } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { projectTree } from '@/features/projects/tree';
import { LIST_FILTERS, countFilters, type ListFilter, type ReportFilterState } from './filters';

const SOURCE_OPTIONS: { value: ReportSource; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'chores', label: 'Chores' },
  { value: 'projects', label: 'Projects' },
];

/** The name a chosen filter shows on its chip. */
function useFilterNames() {
  const lists = useHouseholdLists();
  return (key: ListFilter, id: string): string => {
    if (key === 'members') return lists.members.find((m) => m.id === id)?.displayName ?? 'Someone';
    if (key === 'areas') return lists.areaName(id) ?? 'An area';
    if (key === 'tags') return lists.tagName(id) ?? 'A tag';
    return lists.projectName(id) ?? 'A project';
  };
}

function FilterSheet({
  filters,
  onChange,
  onClose,
}: {
  filters: ReportFilterState;
  onChange: (filters: ReportFilterState) => void;
  onClose: () => void;
}) {
  const lists = useHouseholdLists();
  const [draft, setDraft] = useState(filters);
  const toggle = (key: ListFilter, id: string) =>
    setDraft({
      ...draft,
      [key]: draft[key].includes(id) ? draft[key].filter((x) => x !== id) : [...draft[key], id],
    });
  const chips = (key: ListFilter, options: { id: string; name: string }[]) => (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <Chip
          key={option.id}
          selected={draft[key].includes(option.id)}
          onToggle={() => toggle(key, option.id)}
        >
          {option.name}
        </Chip>
      ))}
    </div>
  );
  const projects = projectTree(
    lists.workProjects.filter((p) => !p.archivedAt || draft.projects.includes(p.id)),
  );

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Filters"
      description="Show only time that matches. Within one kind, any choice matches."
      wide
      footer={
        <>
          <Button
            variant="quiet"
            onClick={() => setDraft({ ...draft, members: [], areas: [], tags: [], projects: [] })}
          >
            Clear all
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onChange(draft);
              onClose();
            }}
          >
            Show
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {lists.members.length > 1 ? (
          <FieldGroup legend="People" hint="Only their share of anything done together counts.">
            {chips(
              'members',
              lists.members
                .filter((m) => m.isActive || draft.members.includes(m.id))
                .map((m) => ({ id: m.id, name: m.displayName })),
            )}
          </FieldGroup>
        ) : null}
        {lists.areas.length > 0 ? (
          <FieldGroup legend="Areas">
            {chips(
              'areas',
              lists.areas.map((a) => ({ id: a.id, name: a.name })),
            )}
          </FieldGroup>
        ) : null}
        {lists.tags.length > 0 ? (
          <FieldGroup legend="Tags">
            {chips(
              'tags',
              lists.tags.map((t) => ({ id: t.id, name: t.name })),
            )}
          </FieldGroup>
        ) : null}
        {projects.length > 0 ? (
          <FieldGroup
            legend="Projects"
            hint="A project counts with the projects inside it, and with its chores."
          >
            {chips(
              'projects',
              projects.map(({ project, depth }) => ({
                id: project.id,
                name: depth > 0 ? `${'› '.repeat(depth)}${project.name}` : project.name,
              })),
            )}
          </FieldGroup>
        ) : null}
      </div>
    </Sheet>
  );
}

/**
 * Narrows a report: chores, projects, or both, and certain people, areas,
 * tags, or projects. Each chosen filter shows as a chip that removes it.
 */
export function ReportFilterBar({
  filters,
  onChange,
}: {
  filters: ReportFilterState;
  onChange: (filters: ReportFilterState) => void;
}) {
  const [open, setOpen] = useState(false);
  const nameOf = useFilterNames();
  const count = countFilters(filters);

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Count"
          options={SOURCE_OPTIONS}
          value={filters.source}
          onChange={(source) => onChange({ ...filters, source })}
          className="w-full sm:w-auto sm:min-w-80"
        />
        <Button
          icon={<SlidersHorizontal aria-hidden size={16} />}
          onClick={() => setOpen(true)}
          aria-label={count > 0 ? `Filters, ${count} chosen` : 'Filters'}
        >
          Filters{count > 0 ? ` (${count})` : ''}
        </Button>
      </div>
      {count > 0 ? (
        <ul aria-label="Chosen filters" className="mt-3 flex flex-wrap gap-2">
          {LIST_FILTERS.flatMap((key) =>
            filters[key].map((id) => (
              <li key={`${key}:${id}`}>
                <button
                  type="button"
                  aria-label={`Remove ${nameOf(key, id)}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-cobalt bg-cobalt-wash px-3 text-sm font-medium text-cobalt hover:bg-cobalt/10"
                  onClick={() =>
                    onChange({ ...filters, [key]: filters[key].filter((x) => x !== id) })
                  }
                >
                  {nameOf(key, id)}
                  <X aria-hidden size={14} />
                </button>
              </li>
            )),
          )}
        </ul>
      ) : null}
      {open ? (
        <FilterSheet filters={filters} onChange={onChange} onClose={() => setOpen(false)} />
      ) : null}
    </div>
  );
}
