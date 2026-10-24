import type { ProjectSearchHitDto } from '@chores/shared';
import { hitLink, searchWords, wordRanges } from './search';

function hit(overrides: Partial<ProjectSearchHitDto>): ProjectSearchHitDto {
  return {
    kind: 'step',
    id: 's1',
    projectId: 'p1',
    projectName: 'Paint the hall',
    projectArchived: false,
    projectTemplate: false,
    field: 'notes',
    title: 'Tape',
    createdAt: null,
    snippet: 'Blue tape',
    ...overrides,
  };
}

describe('searching inside projects', () => {
  it('splits a search as the server does', () => {
    expect(searchWords(' Blue TAPE blue ')).toEqual(['blue', 'tape']);
  });

  it('marks every place each word appears, joining overlaps', () => {
    expect(wordRanges('Blue tape, blue painters tape', ['blue', 'tape'])).toEqual([
      [0, 4],
      [5, 9],
      [11, 15],
      [25, 29],
    ]);
    expect(wordRanges('painters', ['paint', 'inter'])).toEqual([[0, 7]]);
    expect(wordRanges('nothing here', ['tape'])).toEqual([]);
  });

  it('opens the project at what matched', () => {
    expect(hitLink(hit({}))).toBe('/p1#step-s1');
    expect(hitLink(hit({ kind: 'supply', id: 'u1' }))).toBe('/p1#supply-u1');
    expect(hitLink(hit({ kind: 'note', id: 'n1' }))).toBe('/p1#note-n1');
    expect(hitLink(hit({ kind: 'project', id: 'p1', field: 'notes' }))).toBe('/p1#notes');
    expect(hitLink(hit({ kind: 'project', id: 'p1', field: 'name' }))).toBe('/p1');
  });
});
