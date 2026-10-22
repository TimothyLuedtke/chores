import { closest, editDistance, fuzzyMatch, fuzzyMatchFields } from './fuzzy';

const names = [
  'Vacuum the living room',
  'Vacuum the bedroom',
  'Do the dishes',
  'Do a load of laundry',
  'Clean the bathroom sink and mirror',
  'Take out the recycling',
  'Wash the windows',
];

/** The names that match, best first. */
const search = (query: string) =>
  names
    .map((name) => ({ name, match: fuzzyMatch(query, name) }))
    .filter((r) => r.match)
    .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
    .map((r) => r.name);

describe('fuzzy search', () => {
  it('finds words, parts of words, and every word typed, in any order', () => {
    expect(search('vac')).toEqual(['Vacuum the bedroom', 'Vacuum the living room']);
    expect(search('living vac')).toEqual(['Vacuum the living room']);
    expect(search('DISHES')).toEqual(['Do the dishes']);
    expect(search('sink mirror')).toEqual(['Clean the bathroom sink and mirror']);
    expect(search('vacuum garage')).toEqual([]);
  });

  it('forgives slips of the finger', () => {
    expect(search('vaccum')).toContain('Vacuum the living room');
    expect(search('laundy')).toEqual(['Do a load of laundry']);
    expect(search('recyling')).toEqual(['Take out the recycling']);
    expect(search('widnows')).toEqual(['Wash the windows']);
    // Short words must be typed as they are: too many things are one letter off.
    expect(search('dsh')).toEqual(['Do the dishes']);
    expect(search('xyz')).toEqual([]);
  });

  it('ranks a match at the start of a word above one inside a word', () => {
    // "room" is a word of its own in "living room", but inside "bedroom".
    expect(search('room')[0]).toBe('Vacuum the living room');
    expect(fuzzyMatch('room', 'Vacuum the living room')?.ranges).toEqual([[18, 22]]);
  });

  it('ignores accents and marks what matched, for highlighting', () => {
    expect(fuzzyMatch('cafe', 'Clean the Café table')?.ranges).toEqual([[10, 14]]);
    expect(fuzzyMatch('vac liv', 'Vacuum the living room')?.ranges).toEqual([
      [0, 3],
      [11, 14],
    ]);
  });

  it('weighs fields, and lets each word come from a different one', () => {
    const fields = (name: string, area: string) => [
      { text: name, weight: 1 },
      { text: area, weight: 0.6 },
    ];
    const byName = fuzzyMatchFields('mop', fields('Mop the floor', 'Kitchen'));
    const byArea = fuzzyMatchFields('kitchen', fields('Mop the floor', 'Kitchen'));
    expect(byName?.field).toBe(0);
    expect(byArea?.field).toBe(1);
    expect((byName?.score ?? 0) > (byArea?.score ?? 0)).toBe(true);
    expect(fuzzyMatchFields('kitchen floor', fields('Mop the floor', 'Kitchen'))).toMatchObject({
      field: -1,
    });
    expect(fuzzyMatchFields('garage', fields('Mop the floor', 'Kitchen'))).toBeNull();
  });

  it('suggests the closest name when nothing matches', () => {
    expect(closest('vaccum livng', names)).toBe('Vacuum the living room');
    expect(closest('zzzz', names)).toBeNull();
  });

  it('counts a swap of neighbouring letters as one edit', () => {
    expect(editDistance('widnows', 'windows')).toBe(1);
    expect(editDistance('laundy', 'laundry')).toBe(1);
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});
