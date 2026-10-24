import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ProjectDto } from '@chores/shared';
import { qk } from '@/lib/queryKeys';
import { renderApp } from '@/test/render';
import type { Timers } from './api';
import { ProjectsListPage } from './ProjectsListPage';
import { TimerProvider } from './TimerProvider';

function project(overrides: Partial<ProjectDto> & { id: string; name: string }): ProjectDto {
  return {
    status: 'IN_PROGRESS',
    areaId: null,
    tagIds: [],
    memberIds: [],
    parentProjectId: null,
    parentStepId: null,
    startedOn: null,
    finishedOn: null,
    targetOn: null,
    archivedAt: null,
    isTemplate: false,
    createdAt: '2026-10-01T00:00:00.000Z',
    stepCount: 0,
    stepsDone: 0,
    plannedMinutes: null,
    trackedMinutes: 0,
    totalTrackedMinutes: 0,
    ...overrides,
  };
}

const PROJECTS = [
  project({
    id: 'homelab',
    name: 'Set up the homelab',
    stepCount: 7,
    stepsDone: 3,
    plannedMinutes: 600,
    totalTrackedMinutes: 250,
  }),
  // Done itself, but shown under its parent, which is still going.
  project({
    id: 'chores',
    name: 'Build the Chores app',
    parentProjectId: 'homelab',
    status: 'DONE',
  }),
  project({ id: 'garden', name: 'Plant the garden', status: 'PLANNED' }),
  project({
    id: 'old',
    name: 'Spring clean',
    status: 'DONE',
    archivedAt: '2026-05-01T00:00:00.000Z',
  }),
];

function renderList() {
  const result = renderApp(
    <TimerProvider>
      <ProjectsListPage />
    </TimerProvider>,
    { route: '/' },
  );
  result.queryClient.setQueryData(qk.projects, PROJECTS);
  const timers: Timers = { now: new Date().toISOString(), running: [], skewMs: 0 };
  result.queryClient.setQueryData(qk.timers, timers);
  return result;
}

describe('ProjectsListPage', () => {
  it('groups projects by where they stand, each project inside its parent', async () => {
    renderList();
    const inProgress = await screen.findByRole('region', { name: 'In progress' });
    const rows = within(inProgress).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      'Set up the homelab',
      'Build the Chores app',
    ]);
    expect(rows[0]).toHaveTextContent('3 of 7 steps');
    expect(rows[0]).toHaveTextContent('4 hr 10 min of 10 hr planned');
    // A part whose status differs from its section says so.
    expect(rows[1]).toHaveTextContent('Done');
    expect(screen.getByRole('region', { name: 'Planned' })).toHaveTextContent('Plant the garden');
    // Archived projects stay out of sight until asked for.
    expect(screen.queryByText('Spring clean')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show archived projects (1)' }));
    expect(screen.getByText('Spring clean')).toBeInTheDocument();
  });

  it('every project that is not archived can be timed from the list', async () => {
    renderList();
    expect(
      await screen.findByRole('button', { name: 'Start timing Set up the homelab' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start timing Plant the garden' }),
    ).toBeInTheDocument();
  });

  it('search finds projects wherever they sit', async () => {
    renderList();
    await userEvent.type(
      await screen.findByRole('searchbox', { name: 'Search projects' }),
      'chores',
    );
    const list = screen.getByRole('list', { name: 'Matching projects' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Build the Chores app']);
  });
});
