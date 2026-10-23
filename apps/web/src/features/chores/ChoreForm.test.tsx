import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { ApiError } from '@/lib/apiClient';
import { qk } from '@/lib/queryKeys';
import { AREAS, TIMBERLY, TAGS, TIM, TODAY, renderApp } from '@/test/render';
import { ChoreForm, type ChoreFormProps } from './ChoreForm';
import { emptyChoreForm, formToBody, type ChoreFormValues } from './choreFormValues';

function open(props: Partial<ChoreFormProps> = {}) {
  const onSubmit = vi.fn<(values: ChoreFormValues) => void>();
  const view = renderApp(
    <ChoreForm
      mode="create"
      initial={emptyChoreForm(TODAY)}
      today={TODAY}
      cancelTo="/chores"
      pending={false}
      error={null}
      onSubmit={onSubmit}
      {...props}
    />,
  );
  /** What the form would send to the API. */
  const sent = () => {
    const values = onSubmit.mock.calls[0]?.[0];
    if (!values) throw new Error('The form was not submitted');
    return formToBody(values, TODAY, true);
  };
  return { ...view, onSubmit, sent, user: userEvent.setup() };
}

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Add chore' }));

describe('ChoreForm', () => {
  it('asks for a name before anything is sent', async () => {
    const { onSubmit, user } = open();
    await submit(user);
    expect(await screen.findByText('Enter a name')).toBeInTheDocument();
    expect(screen.getByText('One thing needs fixing above.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Name')).toBeInvalid();
  });

  it('creates a weekly chore for anyone from just a name', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Vacuum the hall');
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      name: 'Vacuum the hall',
      repeatKind: 'INTERVAL',
      intervalCount: 1,
      intervalUnit: 'WEEK',
      recurrenceBasis: 'COMPLETION_DATE',
      assignmentKind: 'ANYONE',
      startDate: TODAY,
      onCalendar: false,
    });
  });

  it('fills the interval from a preset and describes the result', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Check the smoke alarms');
    expect(screen.getByText('Every week, after it was last done.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(screen.getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Every month, after it was last done.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'The day it was due' }));
    expect(screen.getByText('Every month, on a fixed schedule.')).toBeInTheDocument();

    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      intervalCount: 1,
      intervalUnit: 'MONTH',
      recurrenceBasis: 'DUE_DATE',
    });
  });

  it('gives a monthly chore its own calendar event by default, and leaves the choice alone once made', async () => {
    const { user } = open();
    const toggle = screen.getByRole('switch', { name: 'Give it its own calendar event' });
    expect(toggle).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(toggle).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Daily' }));
    expect(toggle).not.toBeChecked();

    // Once the person has decided, the schedule no longer changes it.
    await user.click(toggle);
    expect(toggle).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Daily' }));
    expect(toggle).toBeChecked();
  });

  it('shows only the fields the chosen repeat uses', async () => {
    const { user } = open();
    expect(screen.getByRole('group', { name: 'How often' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Days of the week' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Repeats'), 'WEEKDAYS');
    expect(screen.queryByRole('group', { name: 'How often' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Days of the week' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Repeats'), 'AS_NEEDED');
    expect(screen.queryByLabelText('First due')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'Only in certain months' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('As needed.')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Repeats'), 'ONE_TIME');
    expect(screen.getByLabelText('Due on')).toHaveValue(TODAY);
  });

  it('needs at least one weekday, then sends the days picked', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Water the plants');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'WEEKDAYS');
    await submit(user);
    expect(await screen.findByText('Pick at least one day of the week')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Saturday' }));
    await user.click(screen.getByRole('button', { name: 'Wednesday' }));
    await waitFor(() =>
      expect(screen.queryByText('Pick at least one day of the week')).not.toBeInTheDocument(),
    );
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({ repeatKind: 'WEEKDAYS', weekdays: [3, 6] });
  });

  it('builds a seasonal "first Saturday" chore', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Clear the gutters');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'NTH_WEEKDAY');
    await user.selectOptions(screen.getByLabelText('Which one'), '-1');
    await user.selectOptions(screen.getByLabelText('Day'), '7');
    await user.click(screen.getByRole('switch', { name: 'Only in certain months' }));
    const months = screen.getByRole('group', { name: 'Months' });
    await user.click(within(months).getByRole('button', { name: 'Apr' }));
    await user.click(within(months).getByRole('button', { name: 'Oct' }));
    expect(
      screen.getByText('The last Sunday of the month, in Apr and Oct only.'),
    ).toBeInTheDocument();

    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: -1,
      nthWeekday: 7,
      months: [4, 10],
      onCalendar: true,
    });
  });

  it('needs a person for "One person"', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Take out the bins');
    await user.click(screen.getByRole('radio', { name: 'One person' }));
    await submit(user);
    expect(await screen.findByText('Choose who does it')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Person'), TIMBERLY.id);
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({ assignmentKind: 'FIXED', ownerMemberId: TIMBERLY.id });
  });

  it('starts a rotation with everyone in it, and lets the order be changed', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Mop the floor');
    await user.click(screen.getByRole('radio', { name: 'Take turns' }));

    const people = screen.getByRole('group', { name: 'People, in turn order' });
    expect(
      within(people)
        .getAllByRole('checkbox')
        .map((box) => (box as HTMLInputElement).checked),
    ).toEqual([true, true]);
    expect(within(people).getByRole('button', { name: 'Move Tim earlier' })).toBeDisabled();

    await user.click(within(people).getByRole('button', { name: 'Move Timberly earlier' }));
    await user.click(screen.getByRole('radio', { name: 'Whoever has done it least' }));
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      assignmentKind: 'ROTATING',
      rotationRule: 'FEWEST_DONE',
      rotationMemberIds: [TIMBERLY.id, TIM.id],
    });
  });

  it('will not make a rotation of one', async () => {
    const { onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Mop the floor');
    await user.click(screen.getByRole('radio', { name: 'Take turns' }));
    await user.click(screen.getByRole('checkbox', { name: /Timberly/ }));
    await submit(user);
    expect(await screen.findByText('Pick at least two people to take turns')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not offer turns in a household of one', () => {
    renderApp(
      <ChoreForm
        mode="create"
        initial={emptyChoreForm(TODAY)}
        today={TODAY}
        cancelTo="/chores"
        pending={false}
        error={null}
        onSubmit={() => {}}
      />,
      { members: [TIM] },
    );
    expect(screen.getByRole('radio', { name: 'One person' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Take turns' })).not.toBeInTheDocument();
  });

  it('adds parts, totals their minutes, and sends them', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Clean the bathroom');
    await user.click(screen.getByRole('button', { name: 'Add a part' }));
    await user.click(screen.getByRole('button', { name: 'Add a part' }));
    await user.type(screen.getByLabelText('Part 1'), 'Toilet');
    await user.type(screen.getByLabelText('Minutes for part 1'), '10');
    await user.type(screen.getByLabelText('Part 2'), 'Sink');
    await user.type(screen.getByLabelText('Minutes for part 2'), '15');
    expect(screen.getByText(/parts below add up to 25 min/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove part 1' }));
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent().subtasks).toEqual([{ name: 'Sink', notes: null, estimatedMinutes: 15 }]);
  });

  it('picks tags and an area', async () => {
    const { sent, onSubmit, user } = open();
    await user.type(screen.getByLabelText('Name'), 'Vacuum the stairs');
    await user.selectOptions(screen.getByLabelText('Area'), 'a-kitchen');
    await user.click(screen.getByRole('button', { name: 'vacuum' }));
    await user.type(screen.getByLabelText('Estimated minutes'), '15');
    await submit(user);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      areaId: 'a-kitchen',
      tagIds: ['t-vacuum'],
      estimatedMinutes: 15,
    });
  });

  it('adds a tag that was typed but not added, rather than dropping it', async () => {
    const outdoor = { id: 't-outdoor', name: 'outdoor' };
    const fetchMock = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Response(JSON.stringify(init?.method === 'POST' ? outdoor : [...TAGS, outdoor]), {
          status: init?.method === 'POST' ? 201 : 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { sent, onSubmit, user } = open();
      await user.type(screen.getByLabelText('Name'), 'Sweep the patio');
      await user.click(screen.getByRole('button', { name: 'dust' }));
      await user.type(screen.getByLabelText('New tag'), 'outdoor');
      expect(screen.getByLabelText('New tag')).toHaveAttribute('enterkeyhint', 'done');
      await submit(user);
      await waitFor(() => expect(onSubmit).toHaveBeenCalled());
      const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
      expect(posts.map(([url, init]) => [String(url), init?.body])).toEqual([
        [expect.stringMatching(/\/tags$/), JSON.stringify({ name: 'outdoor' })],
      ]);
      expect(sent().tagIds).toEqual(['t-dust', 't-outdoor']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses a tag that already exists when its name is typed, whatever the case', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { sent, onSubmit, user } = open();
      await user.type(screen.getByLabelText('Name'), 'Vacuum the stairs');
      await user.type(screen.getByLabelText('New tag'), 'Vacuum');
      await submit(user);
      await waitFor(() => expect(onSubmit).toHaveBeenCalled());
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
      expect(sent().tagIds).toEqual(['t-vacuum']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('puts the server’s field messages beside their fields, and other errors in a note', async () => {
    const { rerender } = open();
    const fieldError = new ApiError(400, 'VALIDATION_FAILED', 'Check the form', [
      { field: 'startDate', message: 'Pick a real date' },
    ]);
    rerender(
      <ChoreForm
        mode="create"
        initial={emptyChoreForm(TODAY)}
        today={TODAY}
        cancelTo="/chores"
        pending={false}
        error={fieldError}
        onSubmit={() => {}}
      />,
    );
    expect(await screen.findByText('Pick a real date')).toBeInTheDocument();
    expect(screen.queryByText('Check the form')).not.toBeInTheDocument();

    const otherError = new ApiError(409, 'CONFLICT', 'That chore is archived.');
    rerender(
      <ChoreForm
        mode="create"
        initial={emptyChoreForm(TODAY)}
        today={TODAY}
        cancelTo="/chores"
        pending={false}
        error={otherError}
        onSubmit={() => {}}
      />,
    );
    expect(await screen.findByText('That chore is archived.')).toBeInTheDocument();
  });

  it('opens an existing chore for editing without the parts section', () => {
    open({
      mode: 'edit',
      initial: {
        ...emptyChoreForm(TODAY),
        name: 'Wash towels',
        assignmentKind: 'FIXED',
        ownerMemberId: TIM.id,
      },
    });
    expect(screen.getByLabelText('Name')).toHaveValue('Wash towels');
    expect(screen.getByLabelText('Person')).toHaveValue(TIM.id);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Parts' })).not.toBeInTheDocument();
  });

  it('shows the chore’s area and person even when those lists arrive after the form opens', async () => {
    // As on a cold load of the edit page: the chore is there before the lists are.
    const { queryClient } = open({
      mode: 'edit',
      initial: {
        ...emptyChoreForm(TODAY),
        name: 'Wash towels',
        areaId: 'a-late',
        assignmentKind: 'FIXED',
        ownerMemberId: 'm-late',
      },
    });
    queryClient.setQueryData(qk.areas, [...AREAS, { id: 'a-late', name: 'Laundry', sortOrder: 9 }]);
    queryClient.setQueryData(qk.members, [
      TIM,
      TIMBERLY,
      { ...TIMBERLY, id: 'm-late', displayName: 'Sam' },
    ]);

    await waitFor(() => expect(screen.getByLabelText('Area')).toHaveValue('a-late'));
    expect(screen.getByLabelText('Area')).toHaveDisplayValue('Laundry');
    expect(screen.getByLabelText('Person')).toHaveDisplayValue('Sam');
  });
});
