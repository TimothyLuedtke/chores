import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { ChoreDto, ChoreState } from '@chores/shared';
import { TIM, TODAY, renderApp } from '@/test/render';
import { ChoreListPage } from './ChoreListPage';

const state = (changes: Partial<ChoreState> = {}): ChoreState => ({
  dueOn: TODAY,
  effectiveDueOn: TODAY,
  status: 'DUE_TODAY',
  turnMemberId: TIM.id,
  urgency: 1,
  lastDoneOn: null,
  lastDoneBy: [],
  snoozedUntil: null,
  suggestion: null,
  awaySkipped: [],
  ownerAwayUntil: null,
  ...changes,
});

const chore = (changes: Partial<ChoreDto> = {}): ChoreDto => ({
  id: 'c1',
  name: 'Take out the bins',
  notes: null,
  estimatedMinutes: 5,
  ownEstimatedMinutes: 5,
  areaId: 'a-kitchen',
  projectId: null,
  tagIds: [],
  onCalendar: false,
  archivedAt: null,
  createdAt: '2026-09-01T00:00:00Z',
  startDate: '2026-09-01',
  repeatKind: 'INTERVAL',
  intervalCount: 1,
  intervalUnit: 'WEEK',
  recurrenceBasis: 'DUE_DATE',
  weekdays: [],
  dayOfMonth: null,
  nthWeek: null,
  nthWeekday: null,
  months: [],
  assignmentKind: 'FIXED',
  ownerMemberId: TIM.id,
  rotationRule: null,
  rotation: [],
  subtaskCount: 0,
  subtasksTicked: 0,
  frequency: 'WEEKLY',
  state: state(),
  ...changes,
});

const chores = [
  chore({ id: 'c1', name: 'Vacuum the living room', areaId: 'a-bathroom' }),
  chore({ id: 'c2', name: 'Do the dishes', areaId: 'a-kitchen', tagIds: ['t-dust'] }),
  chore({
    id: 'c3',
    name: 'Wipe the kitchen counters',
    areaId: 'a-kitchen',
    notes: 'Use the blue cloth',
  }),
];

describe('searching the chore list', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const listRequests = () =>
    fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/chores'));

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => json(chores));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const rows = () =>
    within(screen.getByRole('list', { name: 'Chores' }))
      .getAllByRole('listitem')
      .map((row) => within(row).getByRole('link').querySelector('.truncate')?.textContent);

  it('narrows the list as you type, forgiving typos, and marks what matched', async () => {
    const user = userEvent.setup();
    renderApp(<ChoreListPage />, { route: '/chores' });
    await screen.findByRole('list', { name: 'Chores' });

    await user.type(screen.getByRole('combobox', { name: 'Search chores' }), 'vaccum');
    expect(rows()).toEqual(['Vacuum the living room']);
    expect(screen.getByText('1 of 3 chores match “vaccum”')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Chores' })).getByText('Vacuum', {
        selector: 'mark',
      }),
    ).toBeInTheDocument();

    // Areas, tags, and notes count too, below names.
    await user.clear(screen.getByRole('combobox', { name: 'Search chores' }));
    await user.type(screen.getByRole('combobox', { name: 'Search chores' }), 'kitchen');
    expect(rows()).toEqual(['Wipe the kitchen counters', 'Do the dishes']);
    await user.clear(screen.getByRole('combobox', { name: 'Search chores' }));
    await user.type(screen.getByRole('combobox', { name: 'Search chores' }), 'blue cloth');
    expect(rows()).toEqual(['Wipe the kitchen counters']);
  });

  it('suggests chores, and areas and people to filter by, and works by keyboard', async () => {
    const user = userEvent.setup();
    renderApp(<ChoreListPage />, { route: '/chores' });
    await screen.findByRole('list', { name: 'Chores' });
    const search = screen.getByRole('combobox', { name: 'Search chores' });

    await user.type(search, 'kitch');
    const box = screen.getByRole('listbox', { name: 'Suggestions' });
    const options = within(box)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toContain('Wipe the kitchen countersKitchen');
    expect(options).toContain('Kitchen');

    // Down to the area, then Enter filters by it and clears the search.
    const areaIndex = options.indexOf('Kitchen');
    for (let i = 0; i <= areaIndex; i++) await user.keyboard('{ArrowDown}');
    expect(search).toHaveAttribute(
      'aria-activedescendant',
      within(box).getAllByRole('option')[areaIndex]?.id,
    );
    await user.keyboard('{Enter}');
    await waitFor(() => expect(listRequests().at(-1)).toContain('areaId=a-kitchen'));
    expect(search).toHaveValue('');
  });

  it('offers recent searches and quick views before anything is typed', async () => {
    const user = userEvent.setup();
    renderApp(<ChoreListPage />, { route: '/chores' });
    await screen.findByRole('list', { name: 'Chores' });
    const search = screen.getByRole('combobox', { name: 'Search chores' });

    await user.click(search);
    let options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'Due today',
      'Overdue',
      'My turn',
      'As needed',
    ]);

    await user.type(search, 'dishes{Enter}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // Clearing it brings the suggestions back, the search now among them.
    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options[0]?.textContent).toBe('dishes');

    await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Overdue' }));
    await waitFor(() => expect(listRequests().at(-1)).toContain('status=OVERDUE'));
  });

  it('suggests the closest name when nothing matches', async () => {
    const user = userEvent.setup();
    renderApp(<ChoreListPage />, { route: '/chores' });
    await screen.findByRole('list', { name: 'Chores' });

    await user.type(screen.getByRole('combobox', { name: 'Search chores' }), 'disshes wahsing');
    expect(screen.getByText('Nothing matches “disshes wahsing”.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Search for “Do the dishes”' }));
    expect(rows()).toEqual(['Do the dishes']);
  });
});
