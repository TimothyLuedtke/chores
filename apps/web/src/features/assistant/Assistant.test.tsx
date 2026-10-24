import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { AssistantReplyDto, ChoreDetailDto, CreateChoreBody } from '@chores/shared';
import { TIMBERLY, TIM, TODAY, renderApp } from '@/test/render';
import { AssistantButton } from './AssistantButton';
import { AssistantProvider, useAssistant } from './AssistantProvider';
import { PAUSE_TO_SEND_MS } from './AssistantSheet';
import { TalkPage } from './TalkPage';
import { TalkSection } from './TalkSection';
import { requestFor, withReply, type Conversation } from './conversation';

const vacuum = {
  id: 'c-vacuum',
  name: 'Vacuum',
  notes: null,
  ownEstimatedMinutes: 20,
  estimatedMinutes: 20,
  areaId: null,
  projectId: null,
  tagIds: [],
  onCalendar: false,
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

const gutters: CreateChoreBody = {
  name: 'Clean the gutters',
  startDate: TODAY,
  repeatKind: 'INTERVAL',
  intervalCount: 6,
  intervalUnit: 'MONTH',
  recurrenceBasis: 'DUE_DATE',
  months: [4, 10],
  assignmentKind: 'FIXED',
  ownerMemberId: TIM.id,
  areaId: 'a-kitchen',
  tagIds: [],
};

const NO_NEW_NAMES = { newAreaName: null, newTagNames: [] };

const firstReply: AssistantReplyDto = {
  reply: 'Here are two changes. There is no Sam in the household.',
  proposals: [
    {
      kind: 'create',
      id: 'p1',
      heard: 'gutters',
      replaces: null,
      ...NO_NEW_NAMES,
      body: { ...gutters },
    },
    {
      kind: 'update',
      id: 'p2',
      heard: 'Timberly and I take turns',
      replaces: null,
      ...NO_NEW_NAMES,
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
  notUnderstood: [],
  suggestions: ['I did the gutters today', 'Timberly does the gutters'],
};

/** A stand-in for the browser's speech recognition, driven by the test. */
class FakeRecognition extends EventTarget {
  static last: FakeRecognition | null = null;
  /** Set to make start() refuse, as Safari does without a tap. */
  static refuse = false;
  lang = '';
  continuous = false;
  interimResults = false;
  constructor() {
    super();
    FakeRecognition.last = this;
  }
  start() {
    if (FakeRecognition.refuse) throw new Error('not allowed without a tap');
  }
  stop() {
    this.dispatchEvent(new Event('end'));
  }
  abort() {}
  hear(transcript: string, isFinal: boolean) {
    const results = { length: 1, 0: { isFinal, 0: { transcript } } };
    this.dispatchEvent(Object.assign(new Event('result'), { resultIndex: 0, results }));
  }
  /** Fails the way the browser does, then stops. */
  fail(error: string) {
    this.dispatchEvent(Object.assign(new Event('error'), { error }));
    this.dispatchEvent(new Event('end'));
  }
}

describe('the assistant', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const requests = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      method: init?.method ?? 'GET',
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }));
  const sent = () => requests().filter((r) => r.url.endsWith('/assistant/messages'));
  const saves = () => requests().filter((r) => /\/chores/.test(r.url) && r.method !== 'GET');

  let replies: (AssistantReplyDto | Response)[];

  beforeEach(() => {
    sessionStorage.clear();
    FakeRecognition.last = null;
    FakeRecognition.refuse = false;
    replies = [firstReply];
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/assistant')) return json({ available: true });
      if (path.endsWith('/assistant/messages')) {
        const next = replies.shift() ?? {
          reply: 'Done.',
          proposals: [],
          notUnderstood: [],
          suggestions: [],
        };
        return next instanceof Response ? next : json(next);
      }
      if (init?.method === 'POST' && path.endsWith('/completions')) {
        return json({ completion: { id: 'done-1' }, chore: vacuum }, 201);
      }
      if (init?.method === 'POST')
        return json({ ...vacuum, id: 'c-new', name: 'Clean the gutters' }, 201);
      if (init?.method === 'PATCH') return json({ ...vacuum, assignmentKind: 'ROTATING' });
      if (init?.method === 'DELETE') return json(vacuum);
      return json([]);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  function open(props: { focusChoreId?: string } = {}) {
    const user = userEvent.setup();
    renderApp(
      <AssistantProvider>
        <AssistantButton {...props} />
      </AssistantProvider>,
    );
    return user;
  }

  async function say(user: ReturnType<typeof userEvent.setup>, words: string) {
    await user.type(screen.getByLabelText('Message to the assistant'), words);
    await user.click(screen.getByRole('button', { name: 'Send' }));
  }

  it('sends a message it is opened with, once', async () => {
    function Asker() {
      const assistant = useAssistant();
      return assistant ? (
        <button type="button" onClick={() => assistant.open({ ask: 'Tidy up my chores' })}>
          Tidy
        </button>
      ) : null;
    }
    const user = userEvent.setup();
    renderApp(
      <AssistantProvider>
        <Asker />
      </AssistantProvider>,
    );
    await user.click(await screen.findByRole('button', { name: 'Tidy' }));
    const dialog = screen.getByRole('dialog', { name: 'Assistant' });
    expect(
      await within(dialog).findByText('Here are two changes. There is no Sam in the household.'),
    ).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.body).toMatchObject({
      messages: [{ role: 'user', text: 'Tidy up my chores' }],
      focusChoreId: null,
    });
  });

  it('shows no button when the server has no AI provider', async () => {
    fetchMock.mockImplementation(async () => json({ available: false }));
    open();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Ask the assistant' })).not.toBeInTheDocument();
  });

  it('answers in the conversation with a card for each proposal, and saves only when asked', async () => {
    const user = open({ focusChoreId: vacuum.id });
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    const dialog = screen.getByRole('dialog', { name: 'Assistant' });

    await say(user, 'Gutters in April and October, me. Timberly and I take turns vacuuming.');

    expect(
      await within(dialog).findByText('Here are two changes. There is no Sam in the household.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Gutters in April and October, me/)).toBeInTheDocument();
    const newChore = within(dialog).getByRole('article', { name: 'New chore: Clean the gutters' });
    expect(within(newChore).getByText(/Every 6 months.*Apr and Oct only/)).toBeInTheDocument();
    expect(within(newChore).getByText('Kitchen')).toBeInTheDocument();
    const change = within(dialog).getByRole('article', { name: 'Change: Vacuum' });
    expect(within(change).getByText('Anyone')).toBeInTheDocument();
    expect(within(change).getByText('Timberly and Tim, taking turns in order')).toBeInTheDocument();

    expect(sent()[0]?.body).toEqual({
      messages: [
        {
          role: 'user',
          text: 'Gutters in April and October, me. Timberly and I take turns vacuuming.',
        },
      ],
      drafts: [],
      scope: 'chores',
      focusChoreId: vacuum.id,
    });
    expect(saves()).toEqual([]);

    await user.click(within(change).getByRole('button', { name: 'Save' }));
    expect(await within(change).findByText('Saved')).toBeInTheDocument();
    expect(saves()).toEqual([
      {
        method: 'PATCH',
        url: '/api/v1/chores/c-vacuum',
        body: firstReply.proposals[1]?.kind === 'update' ? firstReply.proposals[1].changes : null,
      },
    ]);

    await user.click(within(dialog).getByRole('button', { name: 'Save it' }));
    expect(await within(newChore).findByText('Saved')).toBeInTheDocument();
    expect(saves()[1]).toMatchObject({ method: 'POST', url: '/api/v1/chores', body: gutters });
    expect(within(newChore).getByRole('link', { name: 'Open chore' })).toHaveAttribute(
      'href',
      '/chores/c-new',
    );
  });

  it('makes a proposed new area and tag before saving, and each new name only once', async () => {
    const bins = { ...vacuum, id: 'c-bins', name: 'Take out the bins', tagIds: ['t-dust'] };
    replies = [
      {
        reply: 'I would give these an area and tags.',
        proposals: [
          {
            kind: 'update',
            id: 'o1',
            heard: 'organize',
            replaces: null,
            choreId: vacuum.id,
            changes: {},
            newAreaName: 'Dining room',
            newTagNames: ['trash'],
            current: vacuum,
          },
          {
            kind: 'update',
            id: 'o2',
            heard: 'organize',
            replaces: null,
            choreId: bins.id,
            changes: { tagIds: ['t-dust'] },
            newAreaName: null,
            newTagNames: ['Trash'],
            current: bins,
          },
        ],
        notUnderstood: [],
        suggestions: [],
      },
    ];
    const lists: Record<string, { id: string; name: string }[]> = { areas: [], tags: [] };
    const fallback = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url, init) => {
      const list = /\/(areas|tags)$/.exec(String(url))?.[1];
      if (!list) return (fallback as typeof fetch)(url, init);
      const items = lists[list] as { id: string; name: string }[];
      if (init?.method === 'POST') {
        const { name } = JSON.parse(String(init.body)) as { name: string };
        const item = { id: `${list}-${name}`, name };
        items.push(item);
        return json(item, 201);
      }
      return json(items);
    });

    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    const dialog = screen.getByRole('dialog', { name: 'Assistant' });
    await say(user, 'Give every chore an area and tags');

    const card = await within(dialog).findByRole('article', { name: 'Change: Vacuum' });
    expect(within(card).getByText('Dining room (new)')).toBeInTheDocument();
    expect(within(card).getByText('trash (new)')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save all 2' }));
    await waitFor(() => expect(saves()).toHaveLength(2));
    const made = requests().filter((r) => /\/(areas|tags)$/.test(r.url) && r.method === 'POST');
    expect(made.map((r) => [r.url.split('/').at(-1), r.body])).toEqual([
      ['areas', { name: 'Dining room' }],
      ['tags', { name: 'trash' }],
    ]);
    expect(saves().map((r) => [r.url.split('/').at(-1), r.body])).toEqual([
      ['c-vacuum', { areaId: 'areas-Dining room', tagIds: ['tags-trash'] }],
      ['c-bins', { tagIds: ['t-dust', 'tags-trash'] }],
    ]);
  });

  it('sends what is still unsaved with the next message, and shows a revision in its place', async () => {
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    await say(user, 'gutters and vacuuming');
    await screen.findByRole('article', { name: 'New chore: Clean the gutters' });
    await user.click(screen.getByRole('button', { name: 'Dismiss Vacuum' }));

    replies.push({
      reply: 'Made it every 3 months.',
      proposals: [
        {
          kind: 'create',
          id: 'p3',
          heard: 'every 3 months',
          replaces: 'p1',
          ...NO_NEW_NAMES,
          body: { ...gutters, intervalCount: 3 },
        },
      ],
      notUnderstood: ['Removing chores has to be done in the app.'],
      suggestions: [],
    });
    await say(user, 'make the gutters every 3 months');

    expect(await screen.findByText('Made it every 3 months.')).toBeInTheDocument();
    expect(sent()[1]?.body).toEqual({
      messages: [
        { role: 'user', text: 'gutters and vacuuming' },
        { role: 'assistant', text: 'Here are two changes. There is no Sam in the household.' },
        { role: 'user', text: 'make the gutters every 3 months' },
      ],
      drafts: [{ id: 'p1', kind: 'create', body: gutters, ...NO_NEW_NAMES }],
      scope: 'chores',
      focusChoreId: null,
    });
    const [old, revised] = screen.getAllByRole('article', { name: 'New chore: Clean the gutters' });
    expect(within(old as HTMLElement).getByText('Replaced below')).toBeInTheDocument();
    expect(within(revised as HTMLElement).getByText(/Every 3 months/)).toBeInTheDocument();
    expect(screen.getByText('Removing chores has to be done in the app.')).toBeInTheDocument();
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
  });

  it('opens a card in the chore form, and saves the person’s version', async () => {
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    await say(user, 'gutters');
    await user.click(await screen.findByRole('button', { name: 'Edit Clean the gutters' }));

    const form = screen.getByRole('dialog', { name: 'Adjust the new chore' });
    const name = within(form).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Clear the gutters');
    await user.click(within(form).getByRole('button', { name: 'Done' }));

    const card = await screen.findByRole('article', { name: 'New chore: Clear the gutters' });
    expect(within(card).getByText(/edited by you/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    await within(card).findByText('Saved');
    expect(saves()[0]).toMatchObject({
      method: 'POST',
      body: { name: 'Clear the gutters', intervalCount: 6, months: [4, 10] },
    });
  });

  it('shows chores said to be done, by whoever did them, and marks them done only when confirmed', async () => {
    const myTurn = {
      ...vacuum,
      assignmentKind: 'ROTATING',
      state: { dueOn: TODAY, turnMemberId: TIM.id },
    };
    replies = [
      {
        reply: 'Here’s the vacuuming to mark done by Timberly. That was your turn.',
        notUnderstood: [],
        suggestions: [],
        proposals: [
          {
            kind: 'complete',
            id: 'd1',
            heard: 'Timberly vacuumed yesterday',
            replaces: null,
            ...NO_NEW_NAMES,
            choreId: vacuum.id,
            body: { doneBy: [TIMBERLY.id], doneOn: '2026-10-06', actualMinutes: null },
            current: myTurn as unknown as ChoreDetailDto,
          },
        ],
      },
    ];
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    await say(user, 'Timberly vacuumed yesterday');

    const card = await screen.findByRole('article', { name: 'Mark done: Vacuum' });
    expect(within(card).getByText('Timberly')).toBeInTheDocument();
    expect(within(card).getByText('Yesterday')).toBeInTheDocument();
    expect(within(card).getByText('It was your turn')).toBeInTheDocument();

    // Adjust it in the check-off sheet: Tim helped.
    await user.click(within(card).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Adjust: Vacuum' });
    expect(within(sheet).getByRole('checkbox', { name: 'Timberly' })).toBeChecked();
    expect(within(sheet).getByLabelText('Done on')).toHaveValue('2026-10-06');
    await user.click(within(sheet).getByRole('checkbox', { name: /Tim \(you\)/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(within(card).getByText('You and Timberly')).toBeInTheDocument();
    expect(within(card).queryByText('It was your turn')).not.toBeInTheDocument();
    expect(saves()).toEqual([]);

    await user.click(within(card).getByRole('button', { name: 'Mark done' }));
    expect(await within(card).findByText('Marked done')).toBeInTheDocument();
    expect(saves()).toEqual([
      {
        method: 'POST',
        url: `/api/v1/chores/${vacuum.id}/completions`,
        body: {
          doneBy: [TIM.id, TIMBERLY.id],
          doneOn: '2026-10-06',
          actualMinutes: null,
          occurrenceDueOn: TODAY,
        },
      },
    ]);

    await user.click(within(card).getByRole('button', { name: 'Undo' }));
    expect(await within(card).findByRole('button', { name: 'Mark done' })).toBeInTheDocument();
    expect(requests().filter((r) => r.method === 'DELETE')[0]).toEqual({
      method: 'DELETE',
      url: '/api/v1/completions/done-1',
      body: undefined,
    });
  });

  it('offers the assistant’s suggested replies, and sends one with a tap', async () => {
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    expect(screen.queryByRole('list', { name: 'Suggested replies' })).not.toBeInTheDocument();
    await say(user, 'gutters and vacuuming');

    const offered = await screen.findByRole('list', { name: 'Suggested replies' });
    expect(
      within(offered)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['I did the gutters today', 'Timberly does the gutters']);
    await user.click(within(offered).getByRole('button', { name: 'Timberly does the gutters' }));

    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]?.body.messages.at(-1)).toEqual({
      role: 'user',
      text: 'Timberly does the gutters',
    });
    // The next reply had none to offer, so the old ones are gone.
    await screen.findByText('Done.');
    expect(screen.queryByRole('list', { name: 'Suggested replies' })).not.toBeInTheDocument();
  });

  it('turns speech into text to send, where the browser can', async () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    await user.click(screen.getByRole('button', { name: 'Talk instead of typing' }));
    expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    act(() => FakeRecognition.last?.hear('vacuum every', false));
    expect(screen.getByText('vacuum every…')).toBeInTheDocument();
    act(() => FakeRecognition.last?.hear('vacuum every Saturday', true));
    expect(screen.getByLabelText('Message to the assistant')).toHaveValue('vacuum every Saturday');
    await user.click(screen.getByRole('button', { name: 'Stop listening' }));
    expect(screen.getByRole('button', { name: 'Talk instead of typing' })).toBeInTheDocument();
  });

  it('says when the assistant could not answer, and tries again', async () => {
    replies = [
      json(
        { statusCode: 503, code: 'INTERNAL_ERROR', message: 'The assistant is busy right now.' },
        503,
      ),
      firstReply,
    ];
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Ask the assistant' }));
    await say(user, 'gutters');
    expect(await screen.findByText('The assistant is busy right now.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Here are two changes/)).toBeInTheDocument();
    expect(screen.queryByText('The assistant is busy right now.')).not.toBeInTheDocument();
    expect(sent()[1]?.body.messages).toEqual([{ role: 'user', text: 'gutters' }]);
  });
});

describe('the talk link and voice mode', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const sent = () =>
    fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/assistant/messages'))
      .map(([, init]) => JSON.parse(String(init?.body)));

  beforeEach(() => {
    sessionStorage.clear();
    FakeRecognition.last = null;
    FakeRecognition.refuse = false;
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith('/assistant')
        ? json({ available: true })
        : json({
            reply: 'Here’s the dishes to mark done.',
            proposals: [],
            notUnderstood: [],
            suggestions: ['Timberly helped', 'That was yesterday'],
          }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  const talk = () =>
    renderApp(
      <AssistantProvider>
        <TalkPage />
      </AssistantProvider>,
      { route: '/talk' },
    );

  it('opens the assistant already listening, and a pause in speech sends', async () => {
    talk();
    expect(await screen.findByRole('dialog', { name: 'Assistant' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByText('Listening. Pause when you’re done, and it sends.'),
    ).toBeInTheDocument();

    act(() => FakeRecognition.last?.hear('I did the dishes', true));
    expect(sent()).toEqual([]);
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: PAUSE_TO_SEND_MS + 1000 });
    expect(sent()[0].messages).toEqual([{ role: 'user', text: 'I did the dishes' }]);
    expect(await screen.findByText('Here’s the dishes to mark done.')).toBeInTheDocument();
    // Listening stopped with the send; the next turn is one tap away.
    expect(screen.getByRole('button', { name: 'Tap to talk' })).toBeInTheDocument();
  });

  it('stops listening and sends only the suggestion when one is tapped', async () => {
    const user = userEvent.setup();
    talk();
    await screen.findByRole('dialog', { name: 'Assistant' });
    act(() => FakeRecognition.last?.hear('I did the dishes', true));
    await waitFor(() => expect(sent()).toHaveLength(1), { timeout: PAUSE_TO_SEND_MS + 1000 });
    const offered = await screen.findByRole('list', { name: 'Suggested replies' });

    await user.click(screen.getByRole('button', { name: 'Tap to talk' }));
    act(() => FakeRecognition.last?.hear('half a', false));
    await user.click(within(offered).getByRole('button', { name: 'Timberly helped' }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1].messages.at(-1)).toEqual({ role: 'user', text: 'Timberly helped' });
    expect(screen.getByRole('button', { name: 'Tap to talk' })).toBeInTheDocument();
  });

  it('waits for Send when the words were typed', async () => {
    const user = userEvent.setup();
    talk();
    await screen.findByRole('dialog', { name: 'Assistant' });
    await user.click(screen.getByRole('button', { name: 'Stop listening' }));
    await user.type(screen.getByLabelText('Message to the assistant'), 'I did the dishes');
    await new Promise((resolve) => setTimeout(resolve, PAUSE_TO_SEND_MS + 300));
    expect(sent()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(sent()).toHaveLength(1);
  });

  it('says so when the browser has speech to text turned off, and stops offering it', async () => {
    talk();
    await screen.findByRole('dialog', { name: 'Assistant' });
    // Brave has the API but blocks the service: it fails with "network" while online.
    act(() => FakeRecognition.last?.fail('network'));
    expect(
      screen.getByText(
        'This browser has speech to text turned off. Use your keyboard’s microphone, or open Chores in Chrome.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Message to the assistant')).toHaveAttribute(
      'placeholder',
      'Type, or use your keyboard’s microphone',
    );
  });

  it('blames the connection only when there is none', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    talk();
    await screen.findByRole('dialog', { name: 'Assistant' });
    act(() => FakeRecognition.last?.fail('network'));
    expect(screen.getByText('Speech to text needs a connection.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tap to talk' })).toBeInTheDocument();
  });

  it('offers a tap to talk where the browser will not start listening by itself', async () => {
    FakeRecognition.refuse = true;
    const user = userEvent.setup();
    talk();
    await screen.findByRole('dialog', { name: 'Assistant' });
    const tap = screen.getByRole('button', { name: 'Tap to talk' });
    expect(tap).toHaveAttribute('aria-pressed', 'false');
    FakeRecognition.refuse = false;
    await user.click(tap);
    expect(screen.getByRole('button', { name: 'Stop listening' })).toBeInTheDocument();
  });

  it('explains in Settings how to put the talk link one press away', async () => {
    renderApp(
      <AssistantProvider>
        <TalkSection />
      </AssistantProvider>,
    );
    expect(
      await screen.findByRole('heading', { name: 'Talk to the assistant' }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue(`${window.location.origin}/talk`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try it' })).toHaveAttribute('href', '/talk');
    for (const device of ['iPhone or iPad', 'Android', 'Computer']) {
      expect(screen.getByText(device)).toBeInTheDocument();
    }
  });
});

describe('the conversation sent to the assistant', () => {
  it('leaves out errors and settled cards, and keeps to the size limits', () => {
    let conversation: Conversation = {
      turns: Array.from({ length: 40 }, (_, i) => ({
        id: `t${i}`,
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `message ${i}`,
        cardIds: [],
        notes: [],
        suggestions: [],
        failed: i === 39,
      })),
      cards: {},
    };
    conversation = withReply(conversation, firstReply);
    conversation.cards.p2 = { ...conversation.cards.p2!, status: 'saved' };
    const { messages, drafts } = requestFor(conversation);
    expect(messages).toHaveLength(30);
    expect(messages.at(-1)?.text).toBe(firstReply.reply);
    expect(messages.some((m) => m.text === 'message 39')).toBe(false);
    expect(drafts).toEqual([{ id: 'p1', kind: 'create', body: gutters, ...NO_NEW_NAMES }]);
  });
});
