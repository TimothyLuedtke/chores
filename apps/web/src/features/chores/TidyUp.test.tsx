import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import type { ChoreDto } from '@chores/shared';
import { renderApp } from '@/test/render';
import { TidyUpButton, missingDetails, needsTidying } from './TidyUp';

const chore = (changes: Partial<ChoreDto>): ChoreDto =>
  ({
    id: 'c1',
    name: 'Vacuum the kitchen',
    areaId: 'a-kitchen',
    tagIds: ['t-vacuum'],
    estimatedMinutes: 15,
    ownEstimatedMinutes: 15,
    archivedAt: null,
    state: { status: 'UPCOMING' },
    ...changes,
  }) as unknown as ChoreDto;

const tidy = chore({});
const toilet = chore({
  id: 'c2',
  name: 'Clean the toilet',
  areaId: null,
  tagIds: [],
  estimatedMinutes: null,
  ownEstimatedMinutes: null,
});
const dust = chore({ id: 'c3', name: 'Dust the shelves', tagIds: [] });

describe('tidying up', () => {
  it('finds live chores with no area, no tags, or no time', () => {
    expect(missingDetails(toilet)).toEqual(['area', 'tags', 'time']);
    expect(missingDetails(dust)).toEqual(['tags']);
    // Minutes from its parts count as a time.
    expect(missingDetails(chore({ ownEstimatedMinutes: null }))).toEqual([]);
    expect(
      needsTidying([
        tidy,
        toilet,
        dust,
        chore({ id: 'c4', tagIds: [], archivedAt: '2026-10-01T00:00:00Z' }),
        chore({ id: 'c5', tagIds: [], state: { status: 'FINISHED' } as ChoreDto['state'] }),
      ]).map((c) => c.id),
    ).toEqual(['c2', 'c3']);
  });

  describe('the broom', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    const patches = () =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method === 'PATCH')
        .map(([url, init]) => [String(url).split('/').at(-1), JSON.parse(String(init?.body))]);

    beforeEach(() => {
      vi.stubGlobal('fetch', fetchMock);
      fetchMock.mockImplementation(async (url, init) => {
        if (init?.method === 'PATCH') return json(tidy);
        if (String(url).includes('/chores')) return json([tidy, toilet, dust]);
        return json([]);
      });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      fetchMock.mockReset();
    });

    it('lists what each chore is missing, and saves only what was filled in', async () => {
      const user = userEvent.setup();
      renderApp(<TidyUpButton />);
      await user.click(
        await screen.findByRole('button', { name: 'Tidy up: 2 chores missing details' }),
      );
      const dialog = screen.getByRole('dialog', { name: 'Tidy up' });
      const list = within(dialog).getByRole('list', { name: 'Chores to tidy' });
      expect(within(list).getAllByRole('listitem')).toHaveLength(2);

      const toiletRow = within(list).getByRole('listitem', { name: 'Clean the toilet' });
      expect(toiletRow).toHaveTextContent('No area, tags, and time');
      await user.selectOptions(within(toiletRow).getByLabelText('Area'), 'Bathroom');
      await user.type(within(toiletRow).getByLabelText('Minutes'), '5');
      await user.click(within(toiletRow).getByRole('button', { name: 'dust' }));

      const dustRow = within(list).getByRole('listitem', { name: 'Dust the shelves' });
      expect(dustRow).toHaveTextContent('No tags');
      await user.click(within(dustRow).getByRole('button', { name: 'dust' }));

      await user.click(within(dialog).getByRole('button', { name: 'Save 2 chores' }));
      await waitFor(() => expect(patches()).toHaveLength(2));
      expect(patches()).toEqual([
        ['c2', { areaId: 'a-bathroom', tagIds: ['t-dust'], estimatedMinutes: 5 }],
        ['c3', { tagIds: ['t-dust'] }],
      ]);
      // Filled in rows stay, marked as done.
      expect(await within(toiletRow).findByText('All set')).toBeInTheDocument();
      expect(within(dustRow).getByText('All set')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('will not save minutes that are not a sensible number', async () => {
      const user = userEvent.setup();
      renderApp(<TidyUpButton />);
      await user.click(await screen.findByRole('button', { name: /Tidy up/ }));
      const row = screen.getByRole('listitem', { name: 'Clean the toilet' });
      await user.type(within(row).getByLabelText('Minutes'), '2000');
      expect(within(row).getByText('Whole minutes, 1 to 1440')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });
  });
});
