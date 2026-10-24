import { matchesAll, searchWords, snippet } from './search-rules.js';

describe('project search rules', () => {
  it('splits a search into its words, once each, in lower case', () => {
    expect(searchWords('  Blue  TAPE blue ')).toEqual(['blue', 'tape']);
    expect(searchWords('a b c d e f g h')).toHaveLength(6);
  });

  it('matches when every word appears, in any order and case', () => {
    expect(matchesAll('Tape the edges with blue tape', ['blue', 'tape'])).toBe(true);
    expect(matchesAll('Tape the edges', ['blue', 'tape'])).toBe(false);
    expect(matchesAll(null, ['tape'])).toBe(false);
  });

  it('keeps short text whole, on one line', () => {
    expect(snippet('Blue tape,\n  not the green', ['green'])).toBe('Blue tape, not the green');
  });

  it('cuts long text around the first match, with ellipses', () => {
    const text = `${'Lorem ipsum dolor sit amet. '.repeat(10)}Use the blue painters tape on the trim. ${'More words follow here. '.repeat(10)}`;
    const cut = snippet(text, ['painters'], 60);
    expect(cut.startsWith('…')).toBe(true);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).toContain('painters');
    expect(cut.length).toBeLessThanOrEqual(62);
  });
});
