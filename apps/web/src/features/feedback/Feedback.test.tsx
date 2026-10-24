import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { FeedbackDto } from '@chores/shared';
import { ApiError } from '@/lib/apiClient';
import { recordError, recordVisit, readTrail } from '@/lib/trail';
import { ErrorNote } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { TIMBERLY, TIM, renderApp } from '@/test/render';
import { FeedbackPage, feedbackAsText } from './FeedbackPage';
import { FeedbackProvider } from './FeedbackProvider';

const problem: FeedbackDto = {
  id: 'f1',
  app: 'CHORES',
  kind: 'PROBLEM',
  text: 'Checking off the bins said it was already done',
  status: 'NEW',
  authorMemberId: TIMBERLY.id,
  authorName: 'Timberly',
  reply: null,
  repliedByName: null,
  repliedAt: null,
  context: {
    errors: [
      {
        at: '2026-10-07T20:12:00.000Z',
        path: '/chores/c1',
        message: 'That was already checked off.',
      },
    ],
    visits: [
      { at: '2026-10-07T20:10:00.000Z', path: '/', title: 'Today' },
      { at: '2026-10-07T20:11:00.000Z', path: '/chores/c1', title: 'Take out the bins' },
    ],
    screen: '390×844',
    appVersion: 'abc1234',
    browser: 'Chrome on Android',
  },
  createdAt: '2026-10-07T20:13:00.000Z',
  updatedAt: '2026-10-07T20:13:00.000Z',
};
const suggestion: FeedbackDto = {
  ...problem,
  id: 'f2',
  kind: 'SUGGESTION',
  text: 'Start the calendar on Monday',
  status: 'DONE',
  authorMemberId: TIM.id,
  authorName: 'Tim',
  reply: 'Done in today’s update',
  repliedByName: 'Tim',
  repliedAt: '2026-10-07T21:00:00.000Z',
  context: null,
};

describe('feedback', () => {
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
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url).split('?')[0] ?? '';
      if (path.endsWith('/feedback/summary')) return json({ unseen: 0 });
      if (path.endsWith('/feedback/seen')) return new Response(null, { status: 204 });
      if (init?.method === 'POST') return json({ ...problem, id: 'new' }, 201);
      if (init?.method === 'PATCH') return json({ ...problem, status: 'PLANNED' });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json([problem, suggestion]);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it('offers Report this on an error, not on a form’s own complaint, and remembers the error', async () => {
    const user = userEvent.setup();
    renderApp(
      <FeedbackProvider>
        <ErrorNote error={new ApiError(409, 'CONFLICT', 'That was already checked off.')} />
        <ErrorNote error={new ApiError(400, 'VALIDATION_FAILED', 'Enter a name')} />
      </FeedbackProvider>,
    );
    expect(screen.getAllByRole('button', { name: 'Report this' })).toHaveLength(1);
    expect(readTrail().errors.map((e) => e.message)).toEqual(['That was already checked off.']);

    await user.click(screen.getByRole('button', { name: 'Report this' }));
    const form = screen.getByRole('dialog', { name: 'Feedback' });
    expect(within(form).getByRole('radio', { name: 'Something’s not working' })).toBeChecked();
    expect(within(form).getByText(/the one you reported/)).toBeInTheDocument();
  });

  it('sends a problem with only what the person left ticked', async () => {
    const user = userEvent.setup();
    recordVisit('/');
    recordError('Lost connection');
    recordError('That was already checked off.');
    renderApp(
      <FeedbackProvider>
        <ErrorNote error={new ApiError(409, 'CONFLICT', 'That was already checked off.')} />
      </FeedbackProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Report this' }));
    const form = screen.getByRole('dialog', { name: 'Feedback' });
    await user.click(within(form).getByRole('checkbox', { name: /Lost connection/ }));
    await user.type(within(form).getByLabelText('What happened?'), 'The bins would not check off');
    await user.click(within(form).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(requests().some((r) => r.method === 'POST')).toBe(true));
    const sent = requests().find((r) => r.method === 'POST');
    expect(sent?.url).toBe('/api/v1/feedback');
    expect(sent?.body).toMatchObject({
      app: 'CHORES',
      kind: 'PROBLEM',
      text: 'The bins would not check off',
      context: {
        errors: [expect.objectContaining({ message: 'That was already checked off.' })],
        visits: [expect.objectContaining({ path: '/' })],
      },
    });
    expect(sent?.body.context.errors).toHaveLength(1);
    expect(
      await screen.findByText('Thanks. It’s in Feedback for everyone to see.'),
    ).toBeInTheDocument();
  });

  it('adds Report to an error toast', async () => {
    function Failing() {
      const toast = useToast();
      return (
        <button
          type="button"
          onClick={() => toast({ message: 'Could not save that.', tone: 'error' })}
        >
          Fail
        </button>
      );
    }
    const user = userEvent.setup();
    renderApp(
      <FeedbackProvider>
        <Failing />
      </FeedbackProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Fail' }));
    await user.click(screen.getByRole('button', { name: 'Report' }));
    expect(screen.getByRole('dialog', { name: 'Feedback' })).toBeInTheDocument();
  });

  it('lists open and closed feedback, with details, and marks it seen', async () => {
    renderApp(
      <FeedbackProvider>
        <FeedbackPage />
      </FeedbackProvider>,
    );
    const open = await screen.findByRole('region', { name: 'Open' });
    expect(
      within(open).getByText('Checking off the bins said it was already done'),
    ).toBeInTheDocument();
    expect(within(open).getByText('Today → Take out the bins')).toBeInTheDocument();
    expect(screen.getByText('Done in today’s update')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        requests().some((r) => r.url.endsWith('/feedback/seen?app=CHORES') && r.method === 'POST'),
      ).toBe(true),
    );
  });

  it('lets an admin reply and change the status, and copy the open items', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp(
      <FeedbackProvider>
        <FeedbackPage />
      </FeedbackProvider>,
    );
    const open = await screen.findByRole('region', { name: 'Open' });
    await user.click(within(open).getByRole('button', { name: 'Reply or change status' }));
    await user.selectOptions(within(open).getByLabelText('Status'), 'PLANNED');
    await user.type(within(open).getByLabelText('Reply'), 'Looking at it Saturday');
    await user.click(within(open).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(requests().find((r) => r.method === 'PATCH')).toEqual({
        method: 'PATCH',
        url: '/api/v1/feedback/f1',
        body: { status: 'PLANNED', reply: 'Looking at it Saturday' },
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Copy open items' }));
    expect(writeText).toHaveBeenCalledWith(feedbackAsText([problem]));
    expect(await screen.findByText('Copied 1 open item')).toBeInTheDocument();
  });

  it('removes feedback after asking', async () => {
    const user = userEvent.setup();
    renderApp(
      <FeedbackProvider>
        <FeedbackPage />
      </FeedbackProvider>,
    );
    const open = await screen.findByRole('region', { name: 'Open' });
    await user.click(within(open).getByRole('button', { name: 'Remove this feedback' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(requests().find((r) => r.method === 'DELETE')?.url).toBe('/api/v1/feedback/f1'),
    );
  });

  it('writes the open items as plain text to paste into a conversation', () => {
    const text = feedbackAsText([problem]);
    expect(text).toContain('Chores feedback: 1 open item');
    expect(text).toContain('1. [Something’s not working] from Timberly');
    expect(text).toContain('   Checking off the bins said it was already done');
    expect(text).toContain('on /chores/c1: "That was already checked off."');
    expect(text).toContain('   Screens: Today → Take out the bins');
    expect(text).toContain('version abc1234 · window 390×844 · Chrome on Android');
  });
});
