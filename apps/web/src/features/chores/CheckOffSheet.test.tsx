import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { ApiError } from '@/lib/apiClient';
import { KID, TIMBERLY, TIM, TODAY, renderApp } from '@/test/render';
import { CheckOffSheet, type CheckOffSheetProps } from './CheckOffSheet';

const chore = {
  id: 'c1',
  name: 'Clean the bathroom',
  estimatedMinutes: 40,
  state: {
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
  },
} satisfies CheckOffSheetProps['chore'];

function open(props: Partial<CheckOffSheetProps> = {}) {
  const onSubmit = vi.fn();
  const onOpenChange = vi.fn();
  renderApp(
    <CheckOffSheet
      open
      chore={chore}
      members={[TIM, TIMBERLY, KID]}
      meId={TIM.id}
      today={TODAY}
      onOpenChange={onOpenChange}
      onSubmit={onSubmit}
      {...props}
    />,
  );
  return { onSubmit, onOpenChange, user: userEvent.setup() };
}

describe('CheckOffSheet', () => {
  it('starts with the signed-in person ticked, and sends just them', async () => {
    const { onSubmit, user } = open();
    expect(
      screen.getByRole('dialog', { name: 'Check off Clean the bathroom' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Tim \(you\)/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Timberly' })).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).toHaveBeenCalledWith({ doneBy: [TIM.id] });
  });

  it('keeps the date and the minutes out of the way until asked for', async () => {
    const { user } = open();
    expect(screen.queryByLabelText('Done on')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Minutes it took')).not.toBeInTheDocument();

    const more = screen.getByRole('button', { name: 'More options' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Done on')).toHaveValue(TODAY);
    expect(screen.getByLabelText('Minutes it took')).toHaveValue(null);
  });

  it('records a chore someone else did, including a member who does not sign in', async () => {
    const { onSubmit, user } = open();
    await user.click(screen.getByRole('checkbox', { name: /Tim \(you\)/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Robin' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).toHaveBeenCalledWith({ doneBy: [KID.id] });
  });

  it('records a chore done together, in the household’s order, and says how the time is split', async () => {
    const { onSubmit, user } = open();
    // Ticked out of order on purpose.
    await user.click(screen.getByRole('checkbox', { name: 'Robin' }));
    await user.click(screen.getByRole('checkbox', { name: 'Timberly' }));
    expect(screen.getByText(/split evenly: 13 min each/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done together' }));
    expect(onSubmit).toHaveBeenCalledWith({ doneBy: [TIM.id, TIMBERLY.id, KID.id] });
  });

  it('will not send with nobody ticked', async () => {
    const { onSubmit, user } = open();
    await user.click(screen.getByRole('checkbox', { name: /Tim \(you\)/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one person');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends an earlier date and the minutes it took when they are entered', async () => {
    const { onSubmit, user } = open();
    await user.click(screen.getByRole('button', { name: 'More options' }));
    const date = screen.getByLabelText('Done on');
    await user.clear(date);
    await user.type(date, '2026-10-05');
    await user.type(screen.getByLabelText('Minutes it took'), '55');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).toHaveBeenCalledWith({
      doneBy: [TIM.id],
      doneOn: '2026-10-05',
      actualMinutes: 55,
    });
  });

  it('refuses a date in the future', async () => {
    const { onSubmit, user } = open();
    await user.click(screen.getByRole('button', { name: 'More options' }));
    const date = screen.getByLabelText('Done on');
    await user.clear(date);
    await user.type(date, '2026-10-09');
    expect(screen.getByText('The date cannot be in the future')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('refuses minutes that are not a whole number in range', async () => {
    const { onSubmit, user } = open();
    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.type(screen.getByLabelText('Minutes it took'), '5000');
    expect(screen.getByText(/whole number of minutes, up to 1440/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows what the server said went wrong', () => {
    open({ error: new ApiError(409, 'CONFLICT', 'That was already checked off.') });
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(
      'That was already checked off.',
    );
  });

  it('puts a server message about the date beside the date', async () => {
    const error = new ApiError(400, 'VALIDATION_FAILED', 'Check the form', [
      { field: 'doneOn', message: 'That date is before the last time this was done' },
    ]);
    const { user } = open({ error });
    await user.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByLabelText('Done on')).toHaveAccessibleDescription(
      /before the last time this was done/,
    );
  });

  it('closes on Cancel without sending', async () => {
    const { onSubmit, onOpenChange, user } = open();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the button as busy while the check-off is on its way', () => {
    open({ pending: true });
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
  });
});
