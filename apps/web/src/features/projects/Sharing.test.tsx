import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { ProjectDetailDto, TimeEntryDto } from '@chores/shared';
import { TIM, renderApp } from '@/test/render';
import { InlineNotes } from './InlineNotes';
import { SplitTimeSheet, shareOut } from './SplitTimeSheet';

const hall = {
  id: 'p-hall',
  name: 'Paint the hall',
  steps: [
    { id: 's-tape', name: 'Tape the edges', done: true, estimatedMinutes: 30, trackedMinutes: 0 },
    { id: 's-coat', name: 'First coat', done: false, estimatedMinutes: null, trackedMinutes: 15 },
    { id: 's-dry', name: 'Let it dry', done: false, estimatedMinutes: null, trackedMinutes: 0 },
  ],
} as unknown as ProjectDetailDto;

const twoHours: TimeEntryDto = {
  id: 'e-1',
  projectId: hall.id,
  stepId: null,
  stepName: null,
  memberId: TIM.id,
  startedAt: '2026-10-07T18:00:00.000Z',
  endedAt: '2026-10-07T20:00:00.000Z',
  running: false,
  minutes: 120,
  source: 'TIMER',
  note: null,
  needsReview: false,
  editedAt: null,
  createdAt: '2026-10-07T18:00:00.000Z',
};

describe('sharing project time between steps', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (url) => {
      const body = String(url).endsWith(`/projects/${hall.id}`) ? hall : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('adds up what is given and what is left', () => {
    expect(shareOut(120, {})).toEqual({ given: 0, left: 120 });
    expect(shareOut(120, { a: '30', b: '60', c: 'x', d: '-5' })).toEqual({ given: 90, left: 30 });
    expect(shareOut(119.6, { a: '125' })).toEqual({ given: 125, left: -5 });
  });

  it('gives each step its minutes, the rest with one press, and sends them in step order', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderApp(<SplitTimeSheet entry={twoHours} onClose={onClose} />);
    const sheet = await screen.findByRole('dialog', { name: 'Share the time between steps' });
    await within(sheet).findByLabelText('Minutes on First coat');

    await user.type(within(sheet).getByLabelText('Minutes on First coat'), '45');
    expect(within(sheet).getByRole('status')).toHaveTextContent(
      '45 min given out. 1 hr 15 min stays on the project as a whole.',
    );
    await user.type(within(sheet).getByLabelText('Minutes on Tape the edges'), '30');
    await user.click(within(sheet).getByRole('button', { name: 'Give Let it dry the rest' }));
    expect(within(sheet).getByLabelText('Minutes on Let it dry')).toHaveValue(45);
    expect(within(sheet).getByRole('status')).toHaveTextContent('2 hr given out. All of it.');

    await user.click(within(sheet).getByRole('button', { name: 'Share it' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, init] =
      fetchMock.mock.calls.find(([called]) => String(called).endsWith('/split')) ?? [];
    expect(String(url)).toBe('/api/v1/time-entries/e-1/split');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      parts: [
        { stepId: 's-tape', minutes: 30 },
        { stepId: 's-coat', minutes: 45 },
        { stepId: 's-dry', minutes: 45 },
      ],
    });
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('will not share out more than there is', async () => {
    const user = userEvent.setup();
    renderApp(<SplitTimeSheet entry={twoHours} onClose={() => {}} />);
    const sheet = await screen.findByRole('dialog', { name: 'Share the time between steps' });
    await within(sheet).findByLabelText('Minutes on First coat');
    await user.type(within(sheet).getByLabelText('Minutes on First coat'), '150');
    expect(within(sheet).getByRole('status')).toHaveTextContent(
      'That is 30 min more than there is.',
    );
    expect(within(sheet).getByRole('button', { name: 'Share it' })).toBeDisabled();
  });
});

describe('notes written in place', () => {
  it('shows a step’s notes, and adds, edits, or clears them without opening a form', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn((_notes: string | null, done: () => void) => done());
    const { rerender } = renderApp(
      <InlineNotes small notes={null} label="notes for Tape the edges" onSave={onSave} />,
    );
    await user.click(screen.getByRole('button', { name: 'Add notes for Tape the edges' }));
    await user.type(
      screen.getByRole('textbox', { name: 'notes for Tape the edges' }),
      '  Blue tape ',
    );
    await user.click(screen.getByRole('button', { name: 'Save notes' }));
    expect(onSave).toHaveBeenLastCalledWith('Blue tape', expect.any(Function));
    expect(screen.queryByRole('textbox')).toBeNull();

    rerender(
      <InlineNotes small notes="Blue tape" label="notes for Tape the edges" onSave={onSave} />,
    );
    expect(screen.getByText('Blue tape')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit notes for Tape the edges' }));
    await user.clear(screen.getByRole('textbox', { name: 'notes for Tape the edges' }));
    await user.click(screen.getByRole('button', { name: 'Save notes' }));
    expect(onSave).toHaveBeenLastCalledWith(null, expect.any(Function));
  });

  it('says when a project has no notes, and offers none to change when locked', () => {
    renderApp(
      <InlineNotes notes={null} label="notes for Paint the hall" onSave={() => {}} locked />,
    );
    expect(screen.getByText('No notes yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
