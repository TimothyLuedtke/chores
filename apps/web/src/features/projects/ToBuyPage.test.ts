import type { ToBuyDto } from '@chores/shared';
import { groupToBuy, toBuyTotal } from './ToBuyPage';

function item(
  id: string,
  projectId: string,
  projectName: string,
  store: string | null,
  costCents: number | null = null,
): ToBuyDto {
  return {
    projectName,
    stepName: null,
    supply: {
      id,
      projectId,
      stepId: null,
      name: id,
      quantity: null,
      store,
      notes: null,
      costCents,
      position: 0,
      have: false,
      haveAt: null,
    },
  };
}

const ITEMS = [
  item('tape', 'hall', 'Paint the hall', 'Home Depot', 600),
  item('paint', 'hall', 'Paint the hall', 'https://www.homedepot.com/p/1', 4500),
  item('brushes', 'hall', 'Paint the hall', null),
  item('screws', 'deck', 'Build a deck', 'home depot ', 1200),
];

describe('to buy', () => {
  it('groups by project in the order given', () => {
    expect(groupToBuy(ITEMS, 'project').map((g) => [g.title, g.items.length])).toEqual([
      ['Paint the hall', 3],
      ['Build a deck', 1],
    ]);
  });

  it('groups by where: names whatever their case, links by site, Anywhere last', () => {
    expect(
      groupToBuy(ITEMS, 'where').map((g) => [g.title, g.items.map((i) => i.supply.id)]),
    ).toEqual([
      ['Home Depot', ['tape', 'screws']],
      ['homedepot.com', ['paint']],
      ['Anywhere', ['brushes']],
    ]);
  });

  it('names a store as someone capitalised it, whoever wrote it first', () => {
    const groups = groupToBuy(
      [item('a', 'x', 'X', 'home depot'), item('b', 'y', 'Y', 'Home Depot')],
      'where',
    );
    expect(groups.map((g) => g.title)).toEqual(['Home Depot']);
  });

  it('adds up the known costs and counts the rest', () => {
    expect(toBuyTotal(ITEMS)).toEqual({ cents: 6300, uncosted: 1 });
  });
});
