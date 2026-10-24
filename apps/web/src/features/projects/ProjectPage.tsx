import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  Archive,
  ArchiveRestore,
  Clock,
  Copy,
  LayoutTemplate,
  Pencil,
  Play,
  Plus,
} from 'lucide-react';
import {
  PROJECT_STATUSES,
  type ProjectDetailDto,
  type ProjectDto,
  type ProjectStatus,
} from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useSession } from '@/lib/data';
import { addDays, formatDay } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { Avatar, MemberName } from '@/components/Avatar';
import { Button, ButtonLink } from '@/components/Button';
import { Chip, Segmented } from '@/components/Choice';
import { Menu } from '@/components/Menu';
import { ErrorNote, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { Sheet } from '@/components/Sheet';
import { AssistantButton } from '@/features/assistant/AssistantButton';
import { useToast } from '@/components/Toast';
import { useProject, useSetRelated, useTimeEntries, useUpdateProject } from './api';
import { CopyProjectSheet, type CopyMode } from './CopyProjectSheet';
import { InlineNotes } from './InlineNotes';
import { LogSection } from './LogSection';
import { PeoplePicker } from './People';
import { StepsSection } from './StepsSection';
import { SuppliesSection } from './SuppliesSection';
import { TimeButton } from './TimeButton';
import { TimeEntryList } from './TimeEntryList';
import { TimeEntrySheet } from './TimeEntrySheet';
import { useTimer } from './TimerProvider';
import { STATUS_LABELS, ancestorsOf, timeSummary } from './tree';

const STATUS_OPTIONS = PROJECT_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }));
/** The project page shows this many entries before "Show all". */
const RECENT_ENTRIES = 10;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 border-b border-line py-2.5">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** Who is involved, changed in place. People on a step stay on the project. */
function PeopleFact({ project, locked }: { project: ProjectDetailDto; locked: boolean }) {
  const lists = useHouseholdLists();
  const update = useUpdateProject();
  const [draft, setDraft] = useState<string[] | null>(null);
  const onSteps = [...new Set(project.steps.flatMap((step) => step.memberIds))];
  const people = project.memberIds
    .map((id) => lists.members.find((m) => m.id === id))
    .filter((m) => m !== undefined);

  return (
    <Fact label="Who’s involved">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {people.length > 0 ? (
          people.map((member) => (
            <MemberName key={member.id} member={member} members={lists.members} />
          ))
        ) : (
          <span className="text-ink-soft">Nobody named yet</span>
        )}
        {locked ? null : (
          <Button
            size="sm"
            variant="quiet"
            aria-label={people.length > 0 ? 'Change who’s involved' : 'Add people'}
            onClick={() => setDraft(project.memberIds)}
          >
            {people.length > 0 ? 'Change' : 'Add people'}
          </Button>
        )}
      </div>
      {draft ? (
        <Sheet
          open
          onOpenChange={(open) => !open && setDraft(null)}
          title="Who’s involved"
          description={
            onSteps.length > 0
              ? 'Anyone on a step is on the project too. Take them off the step to take them off here.'
              : 'Each step can name its own people as well.'
          }
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              update.mutate(
                { id: project.id, body: { memberIds: draft } },
                { onSuccess: () => setDraft(null) },
              );
            }}
          >
            <PeoplePicker legend="People" value={draft} locked={onSteps} onChange={setDraft} />
            {update.error ? <ErrorNote error={update.error} /> : null}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="submit" variant="primary" pending={update.isPending}>
                Save
              </Button>
            </div>
          </form>
        </Sheet>
      ) : null}
    </Fact>
  );
}

function ProjectLink({ project }: { project: ProjectDto }) {
  return (
    <Link to={`/${project.id}`} className="font-medium text-celadon hover:underline">
      {project.name}
    </Link>
  );
}

/** Time on this project: who spent how long, and every entry, to correct or add to. */
function TimeSection({ project }: { project: ProjectDetailDto }) {
  const { today } = useSession();
  const lists = useHouseholdLists();
  const online = useOnline();
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  // A year back is as far as one request goes; older time still counts in the totals.
  const entries = useTimeEntries({ from: addDays(today, -365), to: today, projectId: project.id });

  return (
    <Section
      title="Time"
      aside={
        timeSummary(project.trackedMinutes, project.plannedMinutes) ? (
          <span className="tabular">
            {timeSummary(project.trackedMinutes, project.plannedMinutes)}
          </span>
        ) : null
      }
    >
      {project.totalTrackedMinutes > project.trackedMinutes ? (
        <p className="mt-2 text-sm text-ink-soft">
          {formatMinutes(project.totalTrackedMinutes)} with the projects inside it.
        </p>
      ) : null}
      <Loaded query={entries} rows={2}>
        {(data) => {
          const perMember = lists.members
            .map((m) => ({
              member: m,
              minutes: data.filter((e) => e.memberId === m.id).reduce((s, e) => s + e.minutes, 0),
            }))
            .filter((row) => row.minutes > 0);
          return data.length === 0 ? (
            <p className="py-4 text-ink-soft">
              No time yet. Press ▶ on the project or a step to start a timer, or add time you
              already spent.
            </p>
          ) : (
            <>
              {perMember.length > 1 ? (
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {perMember.map(({ member, minutes }) => (
                    <span key={member.id} className="inline-flex items-center gap-1.5">
                      <Avatar member={member} members={lists.members} size="sm" />
                      <span className="tabular">{formatMinutes(minutes)}</span>
                    </span>
                  ))}
                </p>
              ) : null}
              <TimeEntryList
                entries={all ? data : data.slice(0, RECENT_ENTRIES)}
                showProject={false}
              />
              {data.length > RECENT_ENTRIES && !all ? (
                <Button variant="quiet" size="sm" className="mt-2" onClick={() => setAll(true)}>
                  Show all {data.length}
                </Button>
              ) : null}
            </>
          );
        }}
      </Loaded>
      {online && !project.archivedAt ? (
        <Button
          size="sm"
          className="mt-3"
          icon={<Clock aria-hidden size={16} />}
          onClick={() => setAdding(true)}
        >
          Add time
        </Button>
      ) : null}
      {adding ? <TimeEntrySheet projectId={project.id} onClose={() => setAdding(false)} /> : null}
    </Section>
  );
}

function RelatedSheet({ project, onClose }: { project: ProjectDetailDto; onClose: () => void }) {
  const lists = useHouseholdLists();
  const setRelated = useSetRelated();
  const [chosen, setChosen] = useState(project.relatedProjectIds);
  const others = lists.projects.filter(
    (p) =>
      p.id !== project.id &&
      p.isTemplate === project.isTemplate &&
      (!p.archivedAt || chosen.includes(p.id)),
  );
  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title="Related projects"
      description="Projects to see alongside this one. Unlike a project inside it, their time stays their own."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            pending={setRelated.isPending}
            onClick={() =>
              setRelated.mutate({ id: project.id, projectIds: chosen }, { onSuccess: onClose })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        {others.map((p) => (
          <Chip
            key={p.id}
            selected={chosen.includes(p.id)}
            onToggle={() =>
              setChosen(
                chosen.includes(p.id) ? chosen.filter((id) => id !== p.id) : [...chosen, p.id],
              )
            }
          >
            {p.name}
          </Chip>
        ))}
      </div>
      {others.length === 0 ? (
        <p className="text-ink-soft">There are no other projects yet.</p>
      ) : null}
      {setRelated.error ? <ErrorNote error={setRelated.error} /> : null}
    </Sheet>
  );
}

/** Where a project sits: what it is part of, what is inside it, what it relates to, and its chores. */
function LinksSection({ project }: { project: ProjectDetailDto }) {
  const lists = useHouseholdLists();
  const online = useOnline();
  const [editingRelated, setEditingRelated] = useState(false);
  const parts = lists.projects.filter((p) => p.parentProjectId === project.id && !p.archivedAt);
  const related = lists.projects.filter((p) => project.relatedProjectIds.includes(p.id));

  return (
    <Section title="Connected">
      <dl className="mt-1">
        <Fact label="Projects inside">
          {parts.length === 0 ? (
            <span className="block text-ink-soft">None</span>
          ) : (
            <ul className="flex flex-col gap-1">
              {parts.map((p) => (
                <li key={p.id}>
                  <ProjectLink project={p} />
                  <span className="text-sm text-ink-soft">
                    {' '}
                    · {STATUS_LABELS[p.status]}
                    {p.totalTrackedMinutes > 0 ? ` · ${formatMinutes(p.totalTrackedMinutes)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {online && !project.archivedAt ? (
            <ButtonLink
              to={`/new?parent=${project.id}`}
              size="sm"
              variant="quiet"
              className="mt-1 -ml-3"
              icon={<Plus aria-hidden size={16} />}
            >
              New project inside this one
            </ButtonLink>
          ) : null}
        </Fact>
        <Fact label="Related">
          {related.length === 0 ? (
            <span className="block text-ink-soft">None</span>
          ) : (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {related.map((p) => (
                <li key={p.id}>
                  <ProjectLink project={p} />
                </li>
              ))}
            </ul>
          )}
          {online ? (
            <Button
              size="sm"
              variant="quiet"
              className="mt-1 -ml-3"
              onClick={() => setEditingRelated(true)}
            >
              Change related projects
            </Button>
          ) : null}
        </Fact>
        <Fact label="Chores">
          {project.chores.length === 0 ? (
            <span className="block text-ink-soft">None</span>
          ) : (
            <ul className="flex flex-col gap-1">
              {project.chores.map((chore) => (
                <li key={chore.id}>
                  <Link to={`/chores/${chore.id}`} className="font-medium hover:underline">
                    {chore.name}
                  </Link>
                  {chore.archived ? (
                    <span className="text-sm text-ink-soft"> · archived</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {online && !project.archivedAt ? (
            <ButtonLink
              to={`/chores/new?project=${project.id}`}
              size="sm"
              variant="quiet"
              className="mt-1 -ml-3"
              icon={<Plus aria-hidden size={16} />}
            >
              Add a chore for it
            </ButtonLink>
          ) : null}
        </Fact>
      </dl>
      {editingRelated ? (
        <RelatedSheet project={project} onClose={() => setEditingRelated(false)} />
      ) : null}
    </Section>
  );
}

/**
 * Opened at a search hit (`#step-…`, `#supply-…`, `#note-…`, `#notes`), the
 * page scrolls there, gives it focus for screen readers, and flashes it.
 */
function useScrollToHit() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.animate?.(
      [{ backgroundColor: 'var(--ochre-wash)' }, { backgroundColor: 'transparent' }],
      { duration: 2000, easing: 'ease-out' },
    );
  }, [hash]);
}

function ProjectDetail({ project }: { project: ProjectDetailDto }) {
  const { today } = useSession();
  useScrollToHit();
  const navigate = useNavigate();
  const lists = useHouseholdLists();
  const online = useOnline();
  const toast = useToast();
  const timer = useTimer();
  const update = useUpdateProject();
  const [copying, setCopying] = useState<CopyMode | null>(null);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });
  const ancestors = ancestorsOf(lists.projects, project.id);
  const parent = ancestors.at(-1);
  const archived = Boolean(project.archivedAt);
  const template = project.isTemplate;
  const othersTiming = timer.running.filter(
    (entry) => entry.projectId === project.id && entry.memberId !== timer.mine?.memberId,
  );
  const tags = project.tagIds.map((id) => lists.tagName(id)).filter(Boolean);

  const setStatus = (status: ProjectStatus) =>
    update.mutate({ id: project.id, body: { status } }, { onError: fail });
  const setArchived = (value: boolean) =>
    update.mutate(
      { id: project.id, body: { archived: value } },
      {
        onSuccess: () => toast({ message: value ? 'Archived.' : 'Restored.' }),
        onError: fail,
      },
    );

  return (
    <>
      <PageHeader
        title={project.name}
        back={parent ? { to: `/${parent.id}`, label: parent.name } : { to: '/', label: 'Projects' }}
        lead={
          ancestors.length > 1 ? (
            <span className="text-sm">Part of {ancestors.map((a) => a.name).join(' › ')}</span>
          ) : undefined
        }
        actions={
          <>
            {archived || template ? null : (
              <TimeButton projectId={project.id} name={project.name} />
            )}
            {template ? null : <AssistantButton scope="projects" focusProjectId={project.id} />}
            <Menu
              label="Project actions"
              items={[
                {
                  label: 'Edit project',
                  icon: <Pencil aria-hidden size={16} />,
                  onSelect: () => void navigate(`/${project.id}/edit`),
                  disabled: !online,
                },
                {
                  label: template ? 'Duplicate template' : 'Duplicate',
                  icon: <Copy aria-hidden size={16} />,
                  onSelect: () => setCopying('duplicate'),
                  disabled: !online,
                },
                template
                  ? {
                      label: 'Start a project from it',
                      icon: <Play aria-hidden size={16} />,
                      onSelect: () => setCopying('start'),
                      disabled: !online,
                    }
                  : {
                      label: 'Save as template',
                      icon: <LayoutTemplate aria-hidden size={16} />,
                      onSelect: () => setCopying('template'),
                      disabled: !online,
                    },
                archived
                  ? {
                      label: 'Restore',
                      icon: <ArchiveRestore aria-hidden size={16} />,
                      onSelect: () => setArchived(false),
                      disabled: !online,
                    }
                  : {
                      label: 'Archive',
                      icon: <Archive aria-hidden size={16} />,
                      onSelect: () => setArchived(true),
                      disabled: !online,
                    },
              ]}
            />
          </>
        }
      />
      {copying ? (
        <CopyProjectSheet source={project} mode={copying} onClose={() => setCopying(null)} />
      ) : null}
      {template ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-celadon-wash px-3 py-2 text-sm">
          <p>A template: plan it here, then start projects from it. It is never timed.</p>
          <Button
            size="sm"
            variant="primary"
            icon={<Play aria-hidden size={16} />}
            disabled={!online || archived}
            onClick={() => setCopying('start')}
          >
            Start a project
          </Button>
        </div>
      ) : null}
      {archived ? (
        <p className="mb-5 rounded-md bg-sunken px-3 py-2 text-sm text-ink-soft">
          {template
            ? 'Archived: hidden from the list.'
            : 'Archived: hidden from the list. Its time still counts.'}
        </p>
      ) : null}
      {othersTiming.length > 0 ? (
        <p className="mb-5 flex items-center gap-2 text-sm text-ink-soft">
          {othersTiming.map((entry) => {
            const member = lists.members.find((m) => m.id === entry.memberId);
            return member ? (
              <span key={entry.id} className="inline-flex items-center gap-1.5">
                <Avatar member={member} members={lists.members} size="sm" />
                {member.displayName} is timing {entry.stepName ?? 'it'} now.
              </span>
            ) : null;
          })}
        </p>
      ) : null}
      {template ? null : (
        <Segmented
          label="Where it stands"
          options={STATUS_OPTIONS}
          value={project.status}
          onChange={setStatus}
          className="w-full sm:w-auto sm:min-w-80"
        />
      )}
      <dl className="mt-5">
        <PeopleFact project={project} locked={!online || archived} />
        {project.startedOn || project.finishedOn || project.targetOn ? (
          <Fact label="Dates">
            {[
              project.startedOn ? `Started ${formatDay(project.startedOn, today)}` : null,
              project.finishedOn ? `finished ${formatDay(project.finishedOn, today)}` : null,
              project.targetOn && !project.finishedOn
                ? `hoping for ${formatDay(project.targetOn, today)}`
                : null,
            ]
              .filter(Boolean)
              .join(', ')
              .replace(/^./, (c) => c.toUpperCase())}
          </Fact>
        ) : null}
        {lists.areaName(project.areaId) || tags.length > 0 ? (
          <Fact label="Area and tags">
            {[lists.areaName(project.areaId), tags.join(', ')].filter(Boolean).join(' · ')}
          </Fact>
        ) : null}
      </dl>
      <Section title="Notes" id="notes">
        <InlineNotes
          notes={project.notes}
          label={`notes for ${project.name}`}
          locked={!online || archived}
          pending={update.isPending}
          onSave={(notes, done) =>
            update.mutate({ id: project.id, body: { notes } }, { onSuccess: done, onError: fail })
          }
        />
      </Section>
      <StepsSection project={project} />
      <SuppliesSection project={project} />
      {template ? null : <TimeSection project={project} />}
      {template ? null : <LogSection project={project} />}
      <LinksSection project={project} />
    </>
  );
}

export function ProjectPage() {
  const { id = '' } = useParams();
  const project = useProject(id);
  return (
    <Page>
      <Loaded query={project}>{(data) => <ProjectDetail project={data} />}</Loaded>
    </Page>
  );
}
