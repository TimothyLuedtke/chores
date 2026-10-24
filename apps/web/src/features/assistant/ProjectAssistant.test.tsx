import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { AssistantReplyDto, ProjectDetailDto } from '@chores/shared';
import { TIM, renderApp } from '@/test/render';
import { AssistantButton } from './AssistantButton';
import { AssistantProvider } from './AssistantProvider';
import { stepFromLine } from './ProjectCardEditor';

const homelab = {
  id: 'p-homelab',
  name: 'Set up the homelab',
  status: 'IN_PROGRESS',
  tagIds: [],
  steps: [{ id: 's-rack', name: 'Wire the rack' }],
} as unknown as ProjectDetailDto;

const NO_NEW_NAMES = { newAreaName: null, newTagNames: [] };

const reply: AssistantReplyDto = {
  reply: 'Here is a plan, a change, and your time.',
  proposals: [
    {
      kind: 'create_project',
      id: 'p1',
      heard: 'paint the hall',
      replaces: null,
      ...NO_NEW_NAMES,
      body: {
        name: 'Paint the hall',
        status: 'PLANNED',
        steps: [
          { name: 'Buy paint', estimatedMinutes: 45 },
          { name: 'Tape the edges', estimatedMinutes: null },
        ],
        supplies: [{ name: 'Painter’s tape', quantity: '2 rolls', costCents: 899 }],
      },
    },
    {
      kind: 'update_project',
      id: 'p2',
      heard: 'the rack is done',
      replaces: null,
      ...NO_NEW_NAMES,
      projectId: homelab.id,
      updates: {
        changes: {},
        addSteps: [{ name: 'Set up backups', estimatedMinutes: 120 }],
        stepChanges: [{ stepId: 's-rack', done: true }],
        addSupplies: [],
        logNote: 'The rack is wired.',
      },
      current: homelab,
    },
    {
      kind: 'log_time',
      id: 'p3',
      heard: 'two hours on the rack',
      replaces: null,
      ...NO_NEW_NAMES,
      projectId: homelab.id,
      projectName: homelab.name,
      stepName: 'Wire the rack',
      body: {
        projectId: homelab.id,
        stepId: 's-rack',
        memberId: TIM.id,
        startedAt: '2026-10-07T13:00:00.000Z',
        endedAt: '2026-10-07T15:00:00.000Z',
        note: null,
      },
      timeGuessed: true,
    },
  ],
  notUnderstood: [],
  suggestions: [],
};

describe('the assistant, about projects', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const requests = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: init?.method ?? 'GET',
      url: String(url).replace('/api/v1', ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));
  const writes = () =>
    requests().filter((r) => r.method !== 'GET' && !r.url.startsWith('/assistant'));

  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/assistant')) return json({ available: true });
      if (path.endsWith('/assistant/messages')) return json(reply);
      if (init?.method === 'POST' && path.endsWith('/time-entries')) {
        return json({ id: 'entry-1' }, 201);
      }
      if (init?.method === 'POST' && path.endsWith('/projects')) {
        return json({ id: 'p-hall', name: 'Paint the hall' }, 201);
      }
      if (init?.method && init.method !== 'GET') return json({}, 200);
      return json([]);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  async function openAndAsk() {
    const user = userEvent.setup();
    renderApp(
      <AssistantProvider>
        <AssistantButton scope="projects" focusProjectId={homelab.id} />
      </AssistantProvider>,
      { route: '/projects/p-homelab' },
    );
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    const dialog = screen.getByRole('dialog', { name: 'Assistant' });
    expect(within(dialog).getByText(/Plan projects, keep them up to date/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Message to the assistant'), 'plan the hall');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await within(dialog).findByText('Here is a plan, a change, and your time.');
    return { user, dialog };
  }

  it('asks about projects, with the open one, and shows a card for each proposal', async () => {
    const { dialog } = await openAndAsk();
    const sent = requests().find((r) => r.url === '/assistant/messages');
    expect(sent?.body).toMatchObject({ scope: 'projects', focusProjectId: homelab.id });
    expect(sent?.body).not.toHaveProperty('focusChoreId');

    const plan = within(dialog).getByRole('article', { name: 'New project: Paint the hall' });
    expect(within(plan).getByText('Buy paint · 45 min')).toBeInTheDocument();
    expect(within(plan).getByText(/Painter’s tape · 2 rolls · \$8\.99/)).toBeInTheDocument();

    const change = within(dialog).getByRole('article', {
      name: 'Project changes: Set up the homelab',
    });
    expect(within(change).getByText('Set up backups · 2 hr')).toBeInTheDocument();
    expect(within(change).getByText('Wire the rack: done')).toBeInTheDocument();
    expect(within(change).getByText('The rack is wired.')).toBeInTheDocument();
    // A change to a project is adjusted by asking again, not in a form.
    expect(within(change).queryByRole('button', { name: 'Edit' })).toBeNull();

    const time = within(dialog).getByRole('article', { name: 'Log time: Set up the homelab' });
    expect(within(time).getByText('2 hr')).toBeInTheDocument();
    expect(within(time).getByText(/a guess: adjust it/)).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('saves each card through the usual endpoints, and logged time can be undone', async () => {
    const { user, dialog } = await openAndAsk();
    const change = within(dialog).getByRole('article', {
      name: 'Project changes: Set up the homelab',
    });
    await user.click(within(change).getByRole('button', { name: 'Save' }));
    expect(await within(change).findByText('Saved')).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: 'POST',
        url: '/projects/p-homelab/steps',
        body: { name: 'Set up backups', estimatedMinutes: 120 },
      },
      { method: 'PATCH', url: '/project-steps/s-rack', body: { done: true } },
      { method: 'POST', url: '/projects/p-homelab/notes', body: { text: 'The rack is wired.' } },
    ]);
    // What it saved is still shown.
    expect(within(change).getByText('Set up backups · 2 hr')).toBeInTheDocument();

    const time = within(dialog).getByRole('article', { name: 'Log time: Set up the homelab' });
    await user.click(within(time).getByRole('button', { name: 'Log it' }));
    expect(await within(time).findByText('Logged')).toBeInTheDocument();
    expect(writes().at(-1)).toMatchObject({ method: 'POST', url: '/time-entries' });
    await user.click(within(time).getByRole('button', { name: 'Undo' }));
    expect(await within(time).findByRole('button', { name: 'Log it' })).toBeInTheDocument();
    expect(writes().at(-1)).toEqual({
      method: 'DELETE',
      url: '/time-entries/entry-1',
      body: undefined,
    });

    const plan = within(dialog).getByRole('article', { name: 'New project: Paint the hall' });
    await user.click(within(plan).getByRole('button', { name: 'Save' }));
    expect(await within(plan).findByRole('link', { name: 'Open project' })).toHaveAttribute(
      'href',
      '/projects/p-hall',
    );
  });

  it('keeps the projects conversation apart from the chores one', async () => {
    await openAndAsk();
    expect(sessionStorage.getItem('chores.assistant-conversation.projects')).toContain(
      'Paint the hall',
    );
    expect(sessionStorage.getItem('chores.assistant-conversation')).toBeNull();
  });

  it('reads a step and its time from one line', () => {
    expect(stepFromLine('Install Ubuntu')).toEqual({
      name: 'Install Ubuntu',
      estimatedMinutes: null,
    });
    expect(stepFromLine('Install Ubuntu, 90 min')).toEqual({
      name: 'Install Ubuntu',
      estimatedMinutes: 90,
    });
    expect(stepFromLine('Paint, two coats, 3 hours')).toEqual({
      name: 'Paint, two coats',
      estimatedMinutes: 180,
    });
  });
});
