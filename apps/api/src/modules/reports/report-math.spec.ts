import { buildHistory, buildSplit, shareOf, type CompletionFigures } from './report-math.js';

function completion(overrides: Partial<CompletionFigures>): CompletionFigures {
  return {
    choreId: 'c1',
    choreName: 'Vacuum',
    areaId: 'kitchen',
    tagIds: ['vacuum'],
    estimatedMinutes: 20,
    actualMinutes: null,
    participantIds: ['tim'],
    ...overrides,
  };
}

const labels = {
  areas: new Map([
    ['kitchen', 'Kitchen'],
    ['bath', 'Bathroom'],
  ]),
  tags: new Map([
    ['vacuum', 'vacuum'],
    ['dust', 'dust'],
  ]),
};

describe('report maths', () => {
  it('uses the estimate where no actual time was entered, and says so', () => {
    expect(shareOf(completion({}))).toEqual({ estimated: 20, actual: 20, usesEstimate: true });
    expect(shareOf(completion({ actualMinutes: 35 }))).toEqual({
      estimated: 20,
      actual: 35,
      usesEstimate: false,
    });
    expect(shareOf(completion({ estimatedMinutes: null }))).toEqual({
      estimated: 0,
      actual: 0,
      usesEstimate: true,
    });
  });

  it('splits both figures evenly among those who did it together', () => {
    const share = shareOf(
      completion({
        estimatedMinutes: 30,
        actualMinutes: 45,
        participantIds: ['tim', 'timberly', 'sam'],
      }),
    );
    expect(share).toEqual({ estimated: 10, actual: 15, usesEstimate: false });
  });

  it('adds up each member, including members who did nothing', () => {
    const history = buildHistory(
      [
        completion({}),
        completion({ actualMinutes: 30 }),
        completion({ estimatedMinutes: 15, participantIds: ['tim', 'timberly'] }),
      ],
      ['tim', 'timberly', 'sam'],
      'chore',
      labels,
    );
    const byId = Object.fromEntries(history.map((m) => [m.memberId, m]));
    expect(byId.tim).toMatchObject({
      choresDone: 3,
      estimatedMinutes: 47.5,
      actualMinutes: 57.5,
      usesEstimate: true,
    });
    expect(byId.timberly).toMatchObject({ choresDone: 1, estimatedMinutes: 7.5, actualMinutes: 7.5 });
    expect(byId.sam).toMatchObject({
      choresDone: 0,
      estimatedMinutes: 0,
      actualMinutes: 0,
      groups: [],
    });
  });

  it('marks a group as fully measured only when every completion has an actual time', () => {
    const history = buildHistory(
      [
        completion({ choreId: 'a', choreName: 'A', actualMinutes: 10 }),
        completion({ choreId: 'b', choreName: 'B' }),
      ],
      ['tim'],
      'chore',
      labels,
    );
    const groups = Object.fromEntries((history[0]?.groups ?? []).map((g) => [g.label, g]));
    expect(groups.A?.usesEstimate).toBe(false);
    expect(groups.B?.usesEstimate).toBe(true);
    expect(history[0]?.usesEstimate).toBe(true);
  });

  it('groups by area, with a "No area" group', () => {
    const history = buildHistory(
      [
        completion({}),
        completion({ areaId: 'bath' }),
        completion({ areaId: null }),
        completion({ areaId: 'gone' }),
      ],
      ['tim'],
      'area',
      labels,
    );
    const groups = history[0]?.groups ?? [];
    expect(groups.map((g) => [g.label, g.choresDone])).toEqual([
      ['No area', 2],
      ['Bathroom', 1],
      ['Kitchen', 1],
    ]);
    expect(groups.find((g) => g.label === 'No area')?.key).toBeNull();
  });

  it('groups by tag, counting a chore under each of its tags', () => {
    const history = buildHistory(
      [completion({ tagIds: ['vacuum', 'dust'] }), completion({ tagIds: [] })],
      ['tim'],
      'tag',
      labels,
    );
    const groups = history[0]?.groups ?? [];
    expect(groups.map((g) => g.label).sort()).toEqual(['No tag', 'dust', 'vacuum']);
    // The member's own total counts the chore once.
    expect(history[0]?.choresDone).toBe(2);
    expect(history[0]?.estimatedMinutes).toBe(40);
  });

  it('works out each share of the total beside its target', () => {
    const split = buildSplit(
      [
        completion({ estimatedMinutes: 60 }),
        completion({ estimatedMinutes: 30, participantIds: ['timberly'] }),
        completion({ estimatedMinutes: 30, participantIds: ['tim', 'timberly'] }),
      ],
      [
        { id: 'tim', targetSharePct: 50 },
        { id: 'timberly', targetSharePct: 50 },
      ],
    );
    expect(split.totalMinutes).toBe(120);
    expect(split.members).toEqual([
      { memberId: 'tim', minutes: 75, sharePct: 62.5, targetSharePct: 50 },
      { memberId: 'timberly', minutes: 45, sharePct: 37.5, targetSharePct: 50 },
    ]);
  });

  it('reports zero shares when nothing was done', () => {
    const split = buildSplit([], [{ id: 'tim', targetSharePct: null }]);
    expect(split).toEqual({
      totalMinutes: 0,
      members: [{ memberId: 'tim', minutes: 0, sharePct: 0, targetSharePct: null }],
    });
  });
});
