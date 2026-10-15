import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { AssistantResultDto, ChoreDetailDto } from '@chores/shared';
import { TIMBERLY, TIM, TODAY, renderApp } from '@/test/render';
import { AssistantPage } from './AssistantPage';
import { bodyToForm, loadDrafts, withChanges } from './drafts';

const vacuum = {
  id: 'c-vacuum',
  name: 'Vacuum',
  notes: null,
  ownEstimatedMinutes: 20,
  estimatedMinutes: 20,
  areaId: null,
  tagIds: [],
  startDate: TODAY,
  repeatKind: 'WEEKDAYS',
  intervalCount: null,
  intervalUnit: null,
  recurrenceBasis: null,
  weekdays: [6],
  dayOfMonth: null,
  nthWeek: null,
  nthWeekday: null,
  months: [],
  assignmentKind: 'ANYONE',
  ownerMemberId: null,
  rotationRule: null,
  rotation: [],
} as unknown as ChoreDetailDto;

const result: AssistantResultDto = {
  proposals: [
    {
      kind: 'create',
      id: 'p1',
      heard: 'gutters in April and October',
      body: {
        name: 'Clean the gutters',
        startDate: TODAY,
        repeatKind: 'INTERVAL',
        intervalCount: 1,
        intervalUnit: 'YEAR',
        recurrenceBasis: 'COMPLETION_DATE',
        months: [4, 10],
        assignmentKind: 'FIXED',
        ownerMemberId: TIM.id,
        areaId: 'a-kitchen',
        tagIds: [],
      },
    },
    {
      kind: 'update',
      id: 'p2',
      heard: 'Timberly and I take turns vacuuming',
      choreId: vacuum.id,
      changes: {
        assignmentKind: 'ROTATING',
        ownerMemberId: null,
        rotationRule: 'IN_TURN',
        rotationMemberIds: [TIMBERLY.id, TIM.id],
      },
      current: vacuum,
    },
  ],
  notUnderstood: ['There is no one called Sam in the household.'],
};

describe('AssistantPage', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const requests = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: init?.method ?? 'GET',
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));

  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('says so when the server has no AI provider', async () => {
    fetchMock.mockResolvedValue(json({ available: false }));
    renderApp(<AssistantPage />);
    expect(await screen.findByText('This is not set up on this server.')).toBeInTheDocument();
    expect(screen.queryByLabelText('What should change?')).not.toBeInTheDocument();
  });

  it('reads the words, shows each proposal to check, and saves only after asking', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/assistant')) return json({ available: true });
      if (path.endsWith('/assistant/proposals')) return json(result);
      if (init?.method === 'POST') return json({ id: 'c-new' }, 201);
      return json(
        { statusCode: 409, code: 'CONFLICT', message: 'Someone else just changed this chore.' },
        409,
      );
    });
    renderApp(<AssistantPage />);

    await user.type(
      await screen.findByLabelText('What should change?'),
      'Gutters in April and October, me. Timberly and I take turns vacuuming.',
    );
    await user.click(screen.getByRole('button', { name: 'Read it' }));

    expect(await screen.findByText('Check these before saving')).toBeInTheDocument();
    expect(screen.getByText('There is no one called Sam in the household.')).toBeInTheDocument();
    const [gutters, vacuuming] = within(
      screen.getByRole('list', { name: 'Proposed changes' }),
    ).getAllByRole('listitem');
    expect(within(gutters as HTMLElement).getByText('Clean the gutters')).toBeInTheDocument();
    expect(
      within(gutters as HTMLElement).getByText(/Every year.*Apr and Oct only/),
    ).toBeInTheDocument();
    expect(within(gutters as HTMLElement).getByText('Kitchen')).toBeInTheDocument();
    expect(within(vacuuming as HTMLElement).getByText('Anyone')).toBeInTheDocument();
    expect(
      within(vacuuming as HTMLElement).getByText('Timberly and Tim, taking turns in order'),
    ).toBeInTheDocument();
    expect(
      within(vacuuming as HTMLElement).getByRole('link', { name: /Edit before saving/ }),
    ).toHaveAttribute('href', '/chores/c-vacuum/edit?draft=p2');
    // Nothing has been saved yet.
    expect(requests().filter((r) => r.url.includes('/chores'))).toEqual([]);
    // The drafts survive a trip to the chore form.
    expect(loadDrafts()?.drafts.map((d) => d.id)).toEqual(['p1', 'p2']);

    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));

    expect(
      await within(vacuuming as HTMLElement).findByText('Someone else just changed this chore.'),
    ).toBeInTheDocument();
    const saves = requests().filter((r) => r.url.includes('/chores'));
    expect(saves).toEqual([
      {
        method: 'POST',
        url: '/api/v1/chores',
        body: result.proposals[0]?.kind === 'create' ? result.proposals[0].body : null,
      },
      {
        method: 'PATCH',
        url: '/api/v1/chores/c-vacuum',
        body: result.proposals[1]?.kind === 'update' ? result.proposals[1].changes : null,
      },
    ]);
    // The one that saved is marked, and only the failed one is left to save.
    expect(within(gutters as HTMLElement).getByText(/Saved/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeInTheDocument();
  });

  it('leaves out a proposal that is unticked', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith('/assistant') ? json({ available: true }) : json(result),
    );
    renderApp(<AssistantPage />);
    await user.type(await screen.findByLabelText('What should change?'), 'gutters and vacuuming');
    await user.click(screen.getByRole('button', { name: 'Read it' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Include: Vacuum' }));
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeInTheDocument();
  });
});

describe('draft helpers', () => {
  it('shows a chore as it would be after the change, rotation included', () => {
    const after = withChanges(vacuum, {
      assignmentKind: 'ROTATING',
      rotationMemberIds: [TIMBERLY.id, TIM.id],
      estimatedMinutes: 30,
    });
    expect(after).toMatchObject({
      assignmentKind: 'ROTATING',
      ownEstimatedMinutes: 30,
      rotation: [
        { memberId: TIMBERLY.id, position: 0 },
        { memberId: TIM.id, position: 1 },
      ],
      weekdays: [6],
    });
  });

  it('turns a proposed chore into the chore form’s values', () => {
    const create = result.proposals[0];
    if (create?.kind !== 'create') throw new Error('expected a new chore');
    expect(bodyToForm(create.body)).toMatchObject({
      name: 'Clean the gutters',
      repeatKind: 'INTERVAL',
      intervalCount: '1',
      intervalUnit: 'YEAR',
      limitMonths: true,
      months: [4, 10],
      assignmentKind: 'FIXED',
      ownerMemberId: TIM.id,
      areaId: 'a-kitchen',
    });
  });
});
