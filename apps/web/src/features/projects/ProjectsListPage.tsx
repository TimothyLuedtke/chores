import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CornerDownRight, Plus, Search } from 'lucide-react';
import type { ProjectDto, ProjectStatus } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useProjects } from '@/lib/data';
import { formatMinutes, plural } from '@/lib/describe';
import { fuzzyMatch } from '@/lib/fuzzy';
import { Avatar } from '@/components/Avatar';
import { Button, ButtonLink } from '@/components/Button';
import { TextField } from '@/components/Field';
import { AssistantButton } from '@/features/assistant/AssistantButton';
import { EmptyState, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { ComingUp } from './ComingUp';
import { PeopleStack } from './People';
import { SearchResults } from './SearchResults';
import { TimeButton } from './TimeButton';
import { useTimer } from './TimerProvider';
import { STATUS_LABELS, projectTree, timeSummary, type Branch } from './tree';

const SECTIONS: ProjectStatus[] = ['IN_PROGRESS', 'PLANNED', 'DONE'];

export function ProjectRow({
  branch,
  sectionStatus,
}: {
  branch: Branch;
  sectionStatus: ProjectStatus;
}) {
  const { project, depth } = branch;
  const lists = useHouseholdLists();
  const timer = useTimer();
  const timing = timer.running.filter((entry) => entry.projectId === project.id);
  const facts = (
    project.isTemplate
      ? [
          'Template',
          lists.areaName(project.areaId),
          project.stepCount > 0 ? plural(project.stepCount, 'step') : null,
          project.plannedMinutes !== null
            ? `${formatMinutes(project.plannedMinutes)} planned`
            : null,
        ]
      : [
          project.status !== sectionStatus ? STATUS_LABELS[project.status] : null,
          lists.areaName(project.areaId),
          project.stepCount > 0 ? `${project.stepsDone} of ${project.stepCount} steps` : null,
          timeSummary(project.totalTrackedMinutes, project.plannedMinutes),
        ]
  ).filter(Boolean);

  return (
    <li className="flex items-center gap-2 border-b border-line py-1">
      <div
        className="flex min-w-0 flex-1 items-start gap-2 py-2"
        style={{ paddingLeft: `${Math.min(depth, 4) * 1.25}rem` }}
      >
        {depth > 0 ? (
          <CornerDownRight aria-hidden size={16} className="mt-1 shrink-0 text-ink-faint" />
        ) : null}
        <div className="min-w-0 flex-1">
          <Link
            to={`/${project.id}`}
            className={cn(
              'font-medium hover:underline',
              project.archivedAt && 'text-ink-soft',
              project.status === 'DONE' && 'text-ink-soft',
            )}
          >
            {project.name}
          </Link>
          {facts.length > 0 || project.tagIds.length > 0 || project.memberIds.length > 0 ? (
            <div className="flex items-center gap-2 text-sm text-ink-soft">
              <PeopleStack memberIds={project.memberIds} />
              <p className="min-w-0">
                {facts.join(' · ')}
                {project.tagIds.length > 0 ? (
                  <span className="text-ink-faint">
                    {facts.length > 0 ? ' · ' : ''}
                    {project.tagIds
                      .map((id) => lists.tagName(id))
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                ) : null}
              </p>
            </div>
          ) : null}
        </div>
      </div>
      {timing.length > 0 ? (
        <span className="flex shrink-0 -space-x-1" title="Being timed now">
          {timing.map((entry) => {
            const member = lists.members.find((m) => m.id === entry.memberId);
            return member ? (
              <Avatar key={entry.id} member={member} members={lists.members} size="sm" />
            ) : null;
          })}
          <span className="sr-only">Being timed now</span>
        </span>
      ) : null}
      {project.archivedAt || project.isTemplate ? null : (
        <TimeButton projectId={project.id} name={project.name} />
      )}
    </li>
  );
}

function ProjectList({ projects }: { projects: ProjectDto[] }) {
  const [params, setParams] = useSearchParams();
  const showArchived = params.get('archived') === '1';
  const [query, setQuery] = useState('');
  // Looking inside projects waits for a pause in typing.
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const shown = useMemo(
    () => projects.filter((p) => showArchived || !p.archivedAt),
    [projects, showArchived],
  );
  const templates = projectTree(shown.filter((p) => p.isTemplate));
  const matches = useMemo(() => {
    if (!query.trim()) return null;
    return shown
      .map((project) => ({ project, match: fuzzyMatch(query, project.name) }))
      .filter((m) => m.match !== null)
      .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
      .map(({ project }) => project);
  }, [shown, query]);
  const archivedCount = projects.filter((p) => p.archivedAt).length;

  if (projects.length === 0) {
    return (
      <EmptyState
        title="No projects yet"
        action={
          <ButtonLink to="/new" variant="primary" icon={<Plus aria-hidden size={18} />}>
            New project
          </ButtonLink>
        }
      >
        A project is a one-off piece of work, such as setting up a homelab or painting the hall,
        with steps, supplies, notes, and the time each part takes.
      </EmptyState>
    );
  }

  // Projects are grouped by the status of the project at the top of their
  // tree; templates have a section of their own, after them.
  const tree = projectTree(shown.filter((p) => !p.isTemplate));
  const sections = SECTIONS.map((status) => {
    const branches: Branch[] = [];
    let topStatus: ProjectStatus | null = null;
    for (const branch of tree) {
      if (branch.depth === 0) topStatus = branch.project.status;
      if (topStatus === status) branches.push(branch);
    }
    return { status, branches };
  });

  return (
    <>
      <div className="relative mb-6">
        <Search
          aria-hidden
          size={18}
          className="pointer-events-none absolute top-3.5 left-3 text-ink-faint"
        />
        <TextField
          label="Search projects"
          hideLabel
          type="search"
          placeholder="Search projects, steps, supplies, notes"
          inputClassName="pl-10"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {matches ? null : <ComingUp />}
      {matches ? (
        <>
          {matches.length > 0 ? (
            <ul aria-label="Matching projects">
              {matches.map((project) => (
                <ProjectRow
                  key={project.id}
                  branch={{ project, depth: 0 }}
                  sectionStatus={project.status}
                />
              ))}
            </ul>
          ) : null}
          <SearchResults q={settled} nameMatches={matches.length} />
        </>
      ) : (
        sections
          .filter((section) => section.branches.length > 0)
          .map((section) => (
            <Section
              key={section.status}
              title={STATUS_LABELS[section.status]}
              aside={
                <span className="tabular">
                  {section.branches.filter((b) => b.depth === 0).length}
                </span>
              }
            >
              <ul>
                {section.branches.map((branch) => (
                  <ProjectRow
                    key={branch.project.id}
                    branch={branch}
                    sectionStatus={section.status}
                  />
                ))}
              </ul>
            </Section>
          ))
      )}
      {!matches && templates.length > 0 ? (
        <Section
          title="Templates"
          aside={<span className="tabular">{templates.filter((b) => b.depth === 0).length}</span>}
        >
          <ul>
            {templates.map((branch) => (
              <ProjectRow key={branch.project.id} branch={branch} sectionStatus="PLANNED" />
            ))}
          </ul>
        </Section>
      ) : null}
      {archivedCount > 0 ? (
        <Button
          variant="quiet"
          size="sm"
          className="mt-6"
          onClick={() => {
            const next = new URLSearchParams(params);
            if (showArchived) next.delete('archived');
            else next.set('archived', '1');
            setParams(next, { replace: true });
          }}
        >
          {showArchived ? 'Hide archived projects' : `Show archived projects (${archivedCount})`}
        </Button>
      ) : null}
    </>
  );
}

export function ProjectsListPage() {
  const projects = useProjects();
  return (
    <Page>
      <PageHeader
        title="Projects"
        brandOnPhone
        actions={
          <>
            <AssistantButton scope="projects" />
            <ButtonLink to="/new" variant="primary" icon={<Plus aria-hidden size={18} />}>
              New project
            </ButtonLink>
          </>
        }
      />
      <Loaded query={projects}>{(data) => <ProjectList projects={data} />}</Loaded>
    </Page>
  );
}
