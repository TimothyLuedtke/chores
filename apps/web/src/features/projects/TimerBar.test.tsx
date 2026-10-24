import { screen } from '@testing-library/react';
import type { TimeEntryDto } from '@chores/shared';
import { qk } from '@/lib/queryKeys';
import { TIMBERLY, TIM, renderApp } from '@/test/render';
import type { Timers } from './api';
import { TimerBar } from './TimerBar';
import { TimerProvider } from './TimerProvider';
import { spanFrom } from './TimeEntrySheet';

function entry(overrides: Partial<TimeEntryDto>): TimeEntryDto {
  return {
    id: 'e-1',
    projectId: 'p-homelab',
    stepId: 's-rack',
    stepName: 'Wire the rack',
    memberId: TIM.id,
    startedAt: new Date(Date.now() - 65 * 60_000).toISOString(),
    endedAt: null,
    running: true,
    minutes: 65,
    source: 'TIMER',
    note: null,
    needsReview: false,
    editedAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderBar(running: TimeEntryDto[]) {
  const result = renderApp(
    <TimerProvider>
      <TimerBar />
    </TimerProvider>,
  );
  const timers: Timers = { now: new Date().toISOString(), running, skewMs: 0 };
  result.queryClient.setQueryData(qk.timers, timers);
  return result;
}

describe('TimerBar', () => {
  it('shows your running timer: the step, its project, and the time so far', async () => {
    renderBar([entry({})]);
    const bar = await screen.findByRole('status', { name: 'Running timer' });
    expect(bar).toHaveTextContent('Wire the rack');
    expect(bar).toHaveTextContent(/1:0[45]:\d\d/);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('asks whether work is still going after eight hours', async () => {
    renderBar([entry({ startedAt: new Date(Date.now() - 9 * 3_600_000).toISOString() })]);
    const bar = await screen.findByRole('status', { name: 'Running timer' });
    expect(bar).toHaveTextContent('Still going?');
    expect(screen.getByRole('button', { name: 'Stop at…' })).toBeInTheDocument();
  });

  it('shows nothing for someone else’s timer', () => {
    renderBar([entry({ memberId: TIMBERLY.id })]);
    expect(screen.queryByRole('status', { name: 'Running timer' })).toBeNull();
  });
});

describe('time entered by hand', () => {
  it('takes an end before the start as the next morning', () => {
    expect(spanFrom('2026-10-24', '22:00', '01:30', 'America/Chicago')).toEqual({
      startedAt: '2026-10-25T03:00:00.000Z',
      endedAt: '2026-10-25T06:30:00.000Z',
    });
    expect(spanFrom('2026-10-24', '09:00', '10:15', 'America/Chicago')).toEqual({
      startedAt: '2026-10-24T14:00:00.000Z',
      endedAt: '2026-10-24T15:15:00.000Z',
    });
  });
});
