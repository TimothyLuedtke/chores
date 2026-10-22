import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import type { ChoreDto, ChoreState } from '@chores/shared';
import { dishLevel } from '@/components/Dish';
import { addDays } from '@/lib/dates';
import { TIMBERLY, TIM, TODAY, renderApp } from '@/test/render';
import { ChoreList, dueText } from './ChoreList';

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

describe('dueText', () => {
  it('says when a chore is due, in a few words', () => {
    expect(dueText({ state: state() }, TODAY)).toEqual({ text: 'Today', tone: 'due' });
    expect(
      dueText({ state: state({ status: 'OVERDUE', effectiveDueOn: '2026-10-05' }) }, TODAY),
    ).toEqual({
      text: '2 days late',
      tone: 'late',
    });
    expect(
      dueText({ state: state({ status: 'UPCOMING', effectiveDueOn: '2026-10-08' }) }, TODAY),
    ).toEqual({
      text: 'Tomorrow',
      tone: 'plain',
    });
  });

  it('covers chores with no date, paused, snoozed, or finished', () => {
    const noDate = state({ status: 'NO_DATE', dueOn: null, effectiveDueOn: null });
    expect(dueText({ state: noDate }, TODAY).text).toBe('Not done yet');
    expect(dueText({ state: { ...noDate, lastDoneOn: '2026-10-04' } }, TODAY).text).toBe(
      'Done 3 days ago',
    );
    expect(dueText({ state: { ...noDate, lastDoneOn: '2026-09-20' } }, TODAY).text).toBe(
      'Done on Sep 20',
    );
    expect(
      dueText({ state: state({ status: 'PAUSED', effectiveDueOn: '2026-10-20' }) }, TODAY),
    ).toEqual({
      text: 'Paused until Oct 20',
      tone: 'wait',
    });
    expect(
      dueText(
        {
          state: state({
            status: 'UPCOMING',
            effectiveDueOn: '2026-10-10',
            snoozedUntil: '2026-10-10',
          }),
        },
        TODAY,
      ),
    ).toEqual({ text: 'Snoozed to Saturday', tone: 'wait' });
    expect(dueText({ state: state({ status: 'FINISHED' }) }, TODAY).text).toBe('Finished');
  });
});

describe('dishLevel', () => {
  it('fills with urgency, and is only full when the chore is due', () => {
    expect(dishLevel('UPCOMING', 0)).toBe(0);
    expect(dishLevel('UPCOMING', 0.5)).toBe(0.5);
    expect(dishLevel('UPCOMING', 0.99)).toBe(0.9);
    expect(dishLevel('DUE_TODAY', 1)).toBe(1);
    expect(dishLevel('OVERDUE', 3.2)).toBe(1);
    expect(dishLevel('NO_DATE', null)).toBe(0);
  });
});

describe('ChoreList', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const requests = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: init?.method,
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));

  it('says when someone was passed over because they are away', () => {
    renderApp(
      <ChoreList
        today={TODAY}
        chores={[
          chore({
            assignmentKind: 'ROTATING',
            state: state({
              turnMemberId: TIMBERLY.id,
              awaySkipped: [{ memberId: TIM.id, awayUntil: '2026-10-18' }],
            }),
          }),
        ]}
      />,
    );
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Timberly')).toBeInTheDocument();
    expect(within(row).getByText('You’re away until Oct 18')).toBeInTheDocument();
  });

  it('says when the one person who does a chore is away', () => {
    renderApp(
      <ChoreList
        today={TODAY}
        chores={[
          chore({
            assignmentKind: 'FIXED',
            ownerMemberId: TIMBERLY.id,
            state: state({ turnMemberId: TIMBERLY.id, ownerAwayUntil: '2026-10-18' }),
          }),
        ]}
      />,
    );
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Timberly')).toBeInTheDocument();
    expect(within(row).getByText('Away until Oct 18')).toBeInTheDocument();
  });

  it('shows whose turn it is, the area, the time, and how many parts are ticked', () => {
    renderApp(
      <ChoreList
        today={TODAY}
        chores={[
          chore({ subtaskCount: 4, subtasksTicked: 2 }),
          chore({
            id: 'c2',
            name: 'Vacuum',
            assignmentKind: 'ROTATING',
            state: state({ turnMemberId: TIMBERLY.id }),
          }),
          chore({
            id: 'c3',
            name: 'Water the plants',
            assignmentKind: 'ANYONE',
            areaId: null,
            state: state({ turnMemberId: null }),
          }),
        ]}
      />,
    );
    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText('You')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('Kitchen')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('5 min')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('2 of 4')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('Timberly')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('Anyone')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Vacuum/ })).toHaveAttribute('href', '/chores/c2');
  });

  it('says who did each chore last, and when, where asked', () => {
    const chores = [
      chore({ state: state({ lastDoneOn: addDays(TODAY, -1), lastDoneBy: [TIMBERLY.id] }) }),
      chore({
        id: 'c2',
        name: 'Vacuum',
        state: state({ lastDoneOn: addDays(TODAY, -3), lastDoneBy: [TIM.id, TIMBERLY.id] }),
      }),
      chore({
        id: 'c3',
        name: 'Defrost the freezer',
        repeatKind: 'AS_NEEDED',
        state: state({ status: 'NO_DATE', lastDoneOn: addDays(TODAY, -2), lastDoneBy: [TIM.id] }),
      }),
      chore({ id: 'c4', name: 'Water the plants' }),
    ];
    const { unmount } = renderApp(<ChoreList today={TODAY} chores={chores} />);
    expect(screen.queryByText(/Last:/)).not.toBeInTheDocument();
    unmount();

    renderApp(<ChoreList today={TODAY} chores={chores} showLastDone />);
    const rows = screen.getAllByRole('listitem') as HTMLElement[];
    expect(rows[0]).toHaveTextContent('Last: Timberly, yesterday');
    expect(rows[1]).toHaveTextContent('Last: You and Timberly, 3 days ago');
    // The day is already at the right, as "Done 2 days ago".
    expect(rows[2]).toHaveTextContent('Last: You');
    expect(rows[2]).not.toHaveTextContent('You, 2 days ago');
    expect(rows[3]).not.toHaveTextContent('Last');
  });

  it('checks a chore off with one press, naming the occurrence, and offers Undo', async () => {
    const user = userEvent.setup();
    const bins = chore();
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'POST') return json({ completion: { id: 'done-1' }, chore: bins }, 201);
      if (init?.method === 'DELETE') return json(bins);
      return json([]);
    });
    renderApp(<ChoreList today={TODAY} chores={[bins]} />);

    await user.click(screen.getByRole('button', { name: 'Check off Take out the bins' }));
    expect(await screen.findByText('Done: Take out the bins')).toBeInTheDocument();
    expect(requests()[0]).toEqual({
      method: 'POST',
      url: '/api/v1/chores/c1/completions',
      body: { occurrenceDueOn: TODAY },
    });

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(requests()).toContainEqual({
        method: 'DELETE',
        url: '/api/v1/completions/done-1',
        body: undefined,
      }),
    );
  });

  it('says so, calmly, when someone else got there first', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      json({ statusCode: 409, code: 'CONFLICT', message: 'That was already checked off.' }, 409),
    );
    renderApp(<ChoreList today={TODAY} chores={[chore()]} />);
    await user.click(screen.getByRole('button', { name: 'Check off Take out the bins' }));
    const note = await screen.findByText('That was already checked off.');
    expect(note.closest('[role="status"]')).not.toBeNull();
  });

  it('offers the other ways to deal with a chore from its menu', async () => {
    const user = userEvent.setup();
    renderApp(<ChoreList today={TODAY} chores={[chore()]} />);
    await user.click(screen.getByRole('button', { name: 'More for Take out the bins' }));
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Check off another way', 'Snooze', 'Skip this time', 'Edit']);

    await user.click(within(menu).getByRole('menuitem', { name: 'Check off another way' }));
    expect(
      await screen.findByRole('dialog', { name: 'Check off Take out the bins' }),
    ).toBeInTheDocument();
  });

  it('skips a chore and offers Undo', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => json(chore()));
    renderApp(<ChoreList today={TODAY} chores={[chore()]} />);
    await user.click(screen.getByRole('button', { name: 'More for Take out the bins' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Skip this time' }));
    expect(await screen.findByText('Skipped: Take out the bins')).toBeInTheDocument();
    expect(requests()[0]).toMatchObject({ method: 'POST', url: '/api/v1/chores/c1/skip' });

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(requests()).toContainEqual({
        method: 'DELETE',
        url: '/api/v1/chores/c1/skip',
        body: undefined,
      }),
    );
  });

  it('does not offer to skip or snooze a chore with no date', async () => {
    const user = userEvent.setup();
    const asNeeded = chore({
      repeatKind: 'AS_NEEDED',
      state: state({ status: 'NO_DATE', dueOn: null, effectiveDueOn: null, urgency: null }),
    });
    renderApp(<ChoreList today={TODAY} chores={[asNeeded]} />);
    await user.click(screen.getByRole('button', { name: 'More for Take out the bins' }));
    expect(await screen.findByRole('menuitem', { name: 'Snooze' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Skip this time' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Check off another way' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('offers to stop snoozing a snoozed chore', async () => {
    const user = userEvent.setup();
    const snoozed = chore({
      state: state({
        status: 'UPCOMING',
        effectiveDueOn: '2026-10-09',
        snoozedUntil: '2026-10-09',
      }),
    });
    renderApp(<ChoreList today={TODAY} chores={[snoozed]} />);
    expect(screen.getByText('Snoozed to Friday')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More for Take out the bins' }));
    expect(await screen.findByRole('menuitem', { name: 'Stop snoozing' })).toBeInTheDocument();
    // It can also be pushed further without stopping first.
    expect(screen.getByRole('menuitem', { name: 'Snooze again' })).toBeInTheDocument();
  });

  it('cannot check off an archived chore', () => {
    renderApp(<ChoreList today={TODAY} chores={[chore({ archivedAt: '2026-10-01T00:00:00Z' })]} />);
    expect(screen.getByRole('button', { name: 'Check off Take out the bins' })).toBeDisabled();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });
});
