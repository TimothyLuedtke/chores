import { type FormEvent } from 'react';
import { Link } from 'react-router';
import { Plus } from 'lucide-react';
import type { ProjectDto } from '@chores/shared';
import { useHouseholdLists, useProjects } from '@/lib/data';
import { plural } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { Loaded, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useNewListItem } from './ListPickers';
import { ProjectRow } from './ProjectsListPage';

type Kind = 'area' | 'tag';

export interface ListGroup {
  /** The area or tag; null for projects with none. */
  id: string | null;
  name: string;
  projects: ProjectDto[];
  /** Projects in it that are done, not listed. */
  done: number;
}

/**
 * Projects under way, by each project's own area or tags, in the lists'
 * order; then those with none. A project with two tags is under each. Every
 * area and tag is listed, even with nothing in it, so there is somewhere to
 * see it. Templates and archived projects are left out.
 */
export function groupProjects(
  projects: ProjectDto[],
  items: { id: string; name: string }[],
  kind: Kind,
  noneLabel: string,
): ListGroup[] {
  const work = projects.filter((p) => !p.isTemplate && !p.archivedAt);
  const of = (p: ProjectDto) => (kind === 'area' ? (p.areaId ? [p.areaId] : []) : p.tagIds);
  const group = (id: string | null, name: string): ListGroup => {
    const inIt = work.filter((p) => (id === null ? of(p).length === 0 : of(p).includes(id)));
    return {
      id,
      name,
      projects: inIt
        .filter((p) => p.status !== 'DONE')
        // In progress first, then planned, each by name.
        .sort(
          (a, b) =>
            Number(b.status === 'IN_PROGRESS') - Number(a.status === 'IN_PROGRESS') ||
            a.name.localeCompare(b.name),
        ),
      done: inIt.filter((p) => p.status === 'DONE').length,
    };
  };
  const groups = items.map((item) => group(item.id, item.name));
  const none = group(null, noneLabel);
  return none.projects.length > 0 || none.done > 0 ? [...groups, none] : groups;
}

function AddItem({ kind }: { kind: Kind }) {
  const online = useOnline();
  const toast = useToast();
  const item = useNewListItem(kind, { inline: true });
  const word = kind === 'area' ? 'area' : 'tag';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = item.draft.trim();
    try {
      if (await item.commit()) toast({ message: `Added the ${word} ${name}.` });
    } catch {
      // The box shows why.
    }
  };
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="mt-8 flex max-w-md flex-wrap items-end gap-2"
    >
      <TextField
        label={`New ${word}`}
        placeholder={kind === 'area' ? 'New area, such as Garage' : 'New tag, such as woodwork'}
        className="min-w-48 flex-1"
        maxLength={60}
        enterKeyHint="done"
        value={item.draft}
        onChange={(event) => item.setDraft(event.target.value)}
        error={item.error}
      />
      <Button
        type="submit"
        icon={<Plus aria-hidden size={16} />}
        pending={item.pending}
        disabled={!online || !item.draft.trim()}
      >
        Add {word}
      </Button>
    </form>
  );
}

function ByList({ kind, projects }: { kind: Kind; projects: ProjectDto[] }) {
  const lists = useHouseholdLists();
  const groups = groupProjects(
    projects,
    kind === 'area' ? lists.areas : lists.tags,
    kind,
    kind === 'area' ? 'No area' : 'No tag',
  );
  return (
    <>
      {groups.length === 0 ? (
        <p className="py-4 text-ink-soft">
          No {kind === 'area' ? 'areas' : 'tags'} yet. Add one below, or while making a project.
        </p>
      ) : null}
      {groups.map((group) => (
        <Section
          key={group.id ?? 'none'}
          title={group.name}
          aside={<span className="tabular">{group.projects.length}</span>}
        >
          {group.projects.length > 0 ? (
            <ul>
              {group.projects.map((project) => (
                <ProjectRow
                  key={project.id}
                  branch={{ project, depth: 0 }}
                  sectionStatus="IN_PROGRESS"
                />
              ))}
            </ul>
          ) : (
            <p className="py-3 text-sm text-ink-soft">Nothing under way.</p>
          )}
          {group.done > 0 ? (
            <p className="pt-2 text-sm text-ink-faint">And {plural(group.done, 'done project')}.</p>
          ) : null}
        </Section>
      ))}
      <AddItem kind={kind} />
      <p className="mt-3 text-sm text-ink-soft">
        Rename, reorder, or delete them in{' '}
        <Link to="/lists" className="font-semibold text-celadon underline underline-offset-4">
          Lists
        </Link>
        . They are the same {kind === 'area' ? 'areas' : 'tags'} chores use.
      </p>
    </>
  );
}

function ByListPage({ kind }: { kind: Kind }) {
  const projects = useProjects();
  return (
    <Page>
      <PageHeader
        title={kind === 'area' ? 'By area' : 'By tag'}
        lead={
          kind === 'area'
            ? 'Projects under way in each part of the home.'
            : 'Projects under way, by the kind of work. A project with two tags is under both.'
        }
        back={{ to: '/more', label: 'More', phoneOnly: true }}
      />
      <Loaded query={projects}>{(data) => <ByList kind={kind} projects={data} />}</Loaded>
    </Page>
  );
}

export function ProjectsByAreaPage() {
  return <ByListPage kind="area" />;
}

export function ProjectsByTagPage() {
  return <ByListPage kind="tag" />;
}
