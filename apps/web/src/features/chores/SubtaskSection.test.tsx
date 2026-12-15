import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import type { ChoreDetailDto, SubtaskDto } from '@chores/shared';
import { ApiError, api } from '@/lib/apiClient';
import { renderApp } from '@/test/render';
import { SubtaskSection } from './SubtaskSection';

const part = (id: string, name: string) =>
  ({ id, name, choreId: 'c1', notes: null, estimatedMinutes: null, ticked: false }) as SubtaskDto;

const chore = {
  id: 'c1',
  name: 'Clean the bathroom',
  archivedAt: null,
  subtaskCount: 2,
  subtasksTicked: 0,
  subtasks: [part('s1', 'Toilet'), part('s2', 'Sink')],
} as unknown as ChoreDetailDto;

afterEach(() => vi.restoreAllMocks());

describe('SubtaskSection', () => {
  it('shows ticks in the press itself, before the server answers', () => {
    vi.spyOn(api, 'put').mockReturnValue(new Promise(() => {}));
    renderApp(<SubtaskSection chore={chore} />);

    // fireEvent does not wait, so this is what the person sees straight after a press.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Toilet' }));
    expect(screen.getByRole('checkbox', { name: 'Toilet' })).toBeChecked();
    expect(screen.getByText('1 of 2 ticked')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sink' }));
    expect(screen.getByRole('checkbox', { name: 'Toilet' })).toBeChecked();
    expect(screen.getByText('2 of 2 ticked')).toBeInTheDocument();
  });

  it('goes back to what is saved for every tick the server refuses', async () => {
    vi.spyOn(api, 'put').mockRejectedValue(new ApiError(409, 'CONFLICT', 'It could not be saved.'));
    renderApp(<SubtaskSection chore={chore} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Toilet' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sink' }));
    await waitFor(() => expect(screen.getByText('0 of 2 ticked')).toBeInTheDocument());
    expect(screen.getByRole('checkbox', { name: 'Toilet' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sink' })).not.toBeChecked();
  });
});
