import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { LayoutTemplate } from 'lucide-react';
import {
  PROJECT_STATUSES,
  type ProjectDetailDto,
  type ProjectDto,
  type ProjectStatus,
} from '@chores/shared';
import { ApiError } from '@/lib/apiClient';
import { useHouseholdLists, useSession } from '@/lib/data';
import { Button, ButtonLink } from '@/components/Button';
import { Chip, Segmented } from '@/components/Choice';
import { FieldGroup, SelectField, TextArea, TextField } from '@/components/Field';
import { ErrorNote, Loaded, Page, PageHeader } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useCreateProject, useProject, useUpdateProject } from './api';
import { CopyProjectSheet } from './CopyProjectSheet';
import { PeoplePicker } from './People';
import {
  StepsEditor,
  stepRows,
  stepRowsValid,
  stepsBody,
  stepsChanged,
  type StepRow,
} from './StepsEditor';
import { STATUS_LABELS, projectTree, selfAndParts } from './tree';

interface Values {
  name: string;
  notes: string;
  status: ProjectStatus;
  areaId: string;
  tagIds: string[];
  memberIds: string[];
  parentProjectId: string;
  startedOn: string;
  finishedOn: string;
  targetOn: string;
  /** New projects only: one step per line. */
  steps: string;
  /** Existing projects: the steps as the form holds them, and those taken out. */
  stepRows: StepRow[];
  removedSteps: StepRow[];
}

const STATUS_OPTIONS = PROJECT_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }));

function fromProject(project: ProjectDetailDto): Values {
  return {
    name: project.name,
    notes: project.notes ?? '',
    status: project.status,
    areaId: project.areaId ?? '',
    tagIds: project.tagIds,
    memberIds: project.memberIds,
    parentProjectId: project.parentProjectId ?? '',
    startedOn: project.startedOn ?? '',
    finishedOn: project.finishedOn ?? '',
    targetOn: project.targetOn ?? '',
    steps: '',
    stepRows: stepRows(project.steps),
    removedSteps: [],
  };
}

function ProjectForm({
  initial,
  projectId,
  onSteps = [],
  pending,
  error,
  cancelTo,
  onSubmit,
}: {
  initial: Values;
  /** Set when editing, so the project cannot be put inside itself. */
  projectId: string | null;
  /** People on one of the project's steps, who stay on the project. */
  onSteps?: string[];
  pending: boolean;
  error: unknown;
  cancelTo: string;
  onSubmit: (values: Values) => void;
}) {
  const lists = useHouseholdLists();
  const [values, setValues] = useState(initial);
  const [touched, setTouched] = useState(false);
  const set = <K extends keyof Values>(key: K, value: Values[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const apiError = error instanceof ApiError ? error : null;
  const nameError =
    (touched && !values.name.trim() ? 'Enter a name' : undefined) ?? apiError?.fieldMessage('name');

  const excluded = projectId ? selfAndParts(lists.projects, projectId) : new Set<string>();
  // A project sits inside projects, and a template inside templates.
  const isTemplate = lists.projects.find((p) => p.id === projectId)?.isTemplate ?? false;
  const parents = projectTree(
    lists.projects.filter(
      (p) =>
        !excluded.has(p.id) &&
        p.isTemplate === isTemplate &&
        (!p.archivedAt || p.id === values.parentProjectId),
    ),
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!values.name.trim() || !stepRowsValid(values.stepRows)) return;
    onSubmit(values);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      <TextField
        label="Name"
        autoFocus={!projectId}
        maxLength={120}
        placeholder="Set up the homelab"
        value={values.name}
        onChange={(event) => set('name', event.target.value)}
        error={nameError}
      />
      {isTemplate ? null : (
        <FieldGroup legend="Where it stands">
          <Segmented
            label="Where it stands"
            options={STATUS_OPTIONS}
            value={values.status}
            onChange={(status) => set('status', status)}
            className="w-full sm:w-auto sm:min-w-80"
          />
        </FieldGroup>
      )}
      <TextArea
        label="Notes"
        hint="What it is for, how it should end up, anything worth keeping. Dated notes go in the log."
        rows={4}
        maxLength={10_000}
        value={values.notes}
        onChange={(event) => set('notes', event.target.value)}
      />
      {projectId !== null ? (
        <StepsEditor
          rows={values.stepRows}
          removed={values.removedSteps}
          showErrors={touched}
          onChange={(rows, removed) =>
            setValues((current) => ({ ...current, stepRows: rows, removedSteps: removed }))
          }
        />
      ) : (
        <TextArea
          label="Steps"
          hint="Optional. One step per line, in order. You can add times and details after."
          rows={5}
          placeholder={'Order the parts\nInstall Ubuntu\nSet up backups'}
          value={values.steps}
          onChange={(event) => set('steps', event.target.value)}
        />
      )}
      <PeoplePicker
        hint={
          onSteps.length > 0
            ? 'Anyone on a step is on the project too. Take them off the step to take them off here.'
            : 'Anyone taking part. Each step can name its own people as well.'
        }
        value={values.memberIds}
        locked={onSteps}
        onChange={(memberIds) => set('memberIds', memberIds)}
      />
      <SelectField
        label="Part of"
        hint="A project can sit inside a bigger one, and still be a project of its own. Its time adds up into the bigger one."
        value={values.parentProjectId}
        onChange={(event) => set('parentProjectId', event.target.value)}
        error={apiError?.fieldMessage('parentProjectId')}
      >
        <option value="">Nothing: it stands on its own</option>
        {parents.map(({ project, depth }) => (
          <option key={project.id} value={project.id}>
            {`${' '.repeat(depth)}${project.name}`}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Area"
        value={values.areaId}
        onChange={(event) => set('areaId', event.target.value)}
      >
        <option value="">No area</option>
        {lists.areas.map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
      </SelectField>
      {lists.tags.length > 0 ? (
        <FieldGroup
          legend="Tags"
          hint="The same tags chores use, so reports can put them together."
        >
          <div className="flex flex-wrap gap-2">
            {lists.tags.map((tag) => (
              <Chip
                key={tag.id}
                selected={values.tagIds.includes(tag.id)}
                onToggle={() =>
                  set(
                    'tagIds',
                    values.tagIds.includes(tag.id)
                      ? values.tagIds.filter((id) => id !== tag.id)
                      : [...values.tagIds, tag.id],
                  )
                }
              >
                {tag.name}
              </Chip>
            ))}
          </div>
        </FieldGroup>
      ) : null}
      <FieldGroup
        legend="Dates"
        hint={
          isTemplate
            ? 'A project started from this template gets the date moved along with its steps.'
            : 'Started and finished fill themselves in when the project moves along.'
        }
      >
        <div className="flex flex-wrap gap-3">
          {isTemplate ? null : (
            <>
              <TextField
                label="Started"
                type="date"
                value={values.startedOn}
                onChange={(event) => set('startedOn', event.target.value)}
              />
              <TextField
                label="Finished"
                type="date"
                min={values.startedOn || undefined}
                value={values.finishedOn}
                onChange={(event) => set('finishedOn', event.target.value)}
                error={apiError?.fieldMessage('finishedOn')}
              />
            </>
          )}
          <TextField
            label="Hoping to finish by"
            type="date"
            value={values.targetOn}
            onChange={(event) => set('targetOn', event.target.value)}
          />
        </div>
      </FieldGroup>
      {error && !nameError ? <ErrorNote error={error} /> : null}
      <div className="flex justify-end gap-2">
        <ButtonLink to={cancelTo}>Cancel</ButtonLink>
        <Button type="submit" variant="primary" pending={pending}>
          {projectId ? 'Save project' : 'Add project'}
        </Button>
      </div>
    </form>
  );
}

/** Dates the form changed, or the status's own when left as they were. */
function datesBody(values: Values, initial: Values) {
  const date = (key: 'startedOn' | 'finishedOn' | 'targetOn') =>
    values[key] === initial[key] ? undefined : values[key] || null;
  return {
    startedOn: date('startedOn'),
    finishedOn: date('finishedOn'),
    targetOn: date('targetOn'),
  };
}

const EMPTY: Values = {
  name: '',
  notes: '',
  status: 'PLANNED',
  areaId: '',
  tagIds: [],
  memberIds: [],
  parentProjectId: '',
  startedOn: '',
  finishedOn: '',
  targetOn: '',
  steps: '',
  stepRows: [],
  removedSteps: [],
};

/** The household's templates, each a way to start this project with its steps already in. */
function StartFromTemplate() {
  const lists = useHouseholdLists();
  const [source, setSource] = useState<ProjectDto | null>(null);
  const templates = lists.projects.filter(
    (p) => p.isTemplate && !p.archivedAt && p.parentProjectId === null,
  );
  if (templates.length === 0) return null;
  return (
    <section aria-labelledby="from-template" className="mb-8 rounded-md bg-sunken p-4">
      <h2 id="from-template" className="font-semibold">
        Start from a template
      </h2>
      <p className="text-sm text-ink-soft">Its steps, supplies, and people, ready to go.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {templates.map((template) => (
          <Button
            key={template.id}
            size="sm"
            icon={<LayoutTemplate aria-hidden size={16} />}
            onClick={() => setSource(template)}
          >
            {template.name}
          </Button>
        ))}
      </div>
      {source ? (
        <CopyProjectSheet source={source} mode="start" onClose={() => setSource(null)} />
      ) : null}
      <p className="mt-4 text-sm text-ink-soft">Or start from nothing:</p>
    </section>
  );
}

export function NewProjectPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const create = useCreateProject();
  const { member: me } = useSession();
  // "New project inside this one" carries its parent along. Whoever makes it
  // starts out involved.
  const initial = { ...EMPTY, memberIds: [me.id], parentProjectId: params.get('parent') ?? '' };
  const cancelTo = initial.parentProjectId ? `/${initial.parentProjectId}` : '/';

  return (
    <Page>
      <PageHeader title="New project" back={{ to: cancelTo, label: 'Back' }} />
      {initial.parentProjectId ? null : <StartFromTemplate />}
      <ProjectForm
        initial={initial}
        projectId={null}
        pending={create.isPending}
        error={create.error}
        cancelTo={cancelTo}
        onSubmit={(values) =>
          create.mutate(
            {
              name: values.name.trim(),
              notes: values.notes.trim() || null,
              status: values.status,
              areaId: values.areaId || null,
              tagIds: values.tagIds,
              memberIds: values.memberIds,
              parentProjectId: values.parentProjectId || null,
              ...datesBody(values, EMPTY),
              steps: values.steps
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .map((name) => ({ name: name.slice(0, 120) })),
            },
            {
              onSuccess: (project) => {
                toast({ message: `Added: ${project.name}` });
                void navigate(`/${project.id}`, { replace: true });
              },
            },
          )
        }
      />
    </Page>
  );
}

export function EditProjectPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const project = useProject(id);
  const update = useUpdateProject();

  return (
    <Page>
      <PageHeader title="Edit project" back={{ to: `/${id}`, label: 'Back' }} />
      <Loaded query={project}>
        {(data) => {
          const initial = fromProject(data);
          return (
            <ProjectForm
              initial={initial}
              projectId={data.id}
              onSteps={[...new Set(data.steps.flatMap((step) => step.memberIds))]}
              pending={update.isPending}
              error={update.error}
              cancelTo={`/${id}`}
              onSubmit={(values) =>
                update.mutate(
                  {
                    id,
                    body: {
                      name: values.name.trim(),
                      notes: values.notes.trim() || null,
                      status: values.status,
                      areaId: values.areaId || null,
                      tagIds: values.tagIds,
                      memberIds: values.memberIds,
                      parentProjectId: values.parentProjectId || null,
                      ...datesBody(values, initial),
                      // Untouched steps are left alone, so edits made meanwhile stand.
                      ...(stepsChanged(values.stepRows, values.removedSteps, initial.stepRows)
                        ? stepsBody(values.stepRows, values.removedSteps)
                        : {}),
                    },
                  },
                  { onSuccess: () => void navigate(`/${id}`, { replace: true }) },
                )
              }
            />
          );
        }}
      </Loaded>
    </Page>
  );
}
