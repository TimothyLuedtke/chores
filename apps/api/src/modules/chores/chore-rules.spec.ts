import { normaliseChoreShape, type ChoreShapeInput } from './chore-rules.js';

function shape(overrides: Partial<ChoreShapeInput>): ChoreShapeInput {
  return {
    startDate: '2026-10-05',
    repeatKind: 'AS_NEEDED',
    assignmentKind: 'ANYONE',
    ...overrides,
  };
}

function fieldOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return (error as { details?: { field: string }[] }).details?.[0]?.field;
  }
  return undefined;
}

describe('chore shape rules', () => {
  it('an interval chore needs a count and a unit, and defaults to counting from completion', () => {
    expect(fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'INTERVAL' })))).toBe(
      'intervalCount',
    );
    expect(
      fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'INTERVAL', intervalCount: 2 }))),
    ).toBe('intervalUnit');
    const ok = normaliseChoreShape(
      shape({ repeatKind: 'INTERVAL', intervalCount: 2, intervalUnit: 'WEEK' }),
    );
    expect(ok.recurrenceBasis).toBe('COMPLETION_DATE');
  });

  it('clears the fields a repeat kind does not use', () => {
    const result = normaliseChoreShape(
      shape({
        repeatKind: 'WEEKDAYS',
        weekdays: [4, 1, 4],
        intervalCount: 3,
        intervalUnit: 'DAY',
        recurrenceBasis: 'DUE_DATE',
        dayOfMonth: 12,
        nthWeek: 2,
        nthWeekday: 3,
      }),
    );
    expect(result).toMatchObject({
      weekdays: [1, 4],
      intervalCount: null,
      intervalUnit: null,
      recurrenceBasis: null,
      dayOfMonth: null,
      nthWeek: null,
      nthWeekday: null,
    });
  });

  it('each fixed pattern needs its own fields', () => {
    expect(
      fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'WEEKDAYS', weekdays: [] }))),
    ).toBe('weekdays');
    expect(fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'DAY_OF_MONTH' })))).toBe(
      'dayOfMonth',
    );
    expect(fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'NTH_WEEKDAY' })))).toBe(
      'nthWeek',
    );
    expect(
      fieldOf(() => normaliseChoreShape(shape({ repeatKind: 'NTH_WEEKDAY', nthWeek: -1 }))),
    ).toBe('nthWeekday');
  });

  it('sorts months, and treats all twelve as every month', () => {
    const some = normaliseChoreShape(
      shape({ repeatKind: 'DAY_OF_MONTH', dayOfMonth: 1, months: [10, 4, 10] }),
    );
    expect(some.months).toEqual([4, 10]);
    const all = normaliseChoreShape(
      shape({
        repeatKind: 'DAY_OF_MONTH',
        dayOfMonth: 1,
        months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      }),
    );
    expect(all.months).toEqual([]);
  });

  it('drops months from chores that do not repeat', () => {
    expect(normaliseChoreShape(shape({ repeatKind: 'ONE_TIME', months: [4] })).months).toEqual([]);
    expect(normaliseChoreShape(shape({ repeatKind: 'AS_NEEDED', months: [4] })).months).toEqual([]);
  });

  it('a fixed chore needs an owner', () => {
    expect(fieldOf(() => normaliseChoreShape(shape({ assignmentKind: 'FIXED' })))).toBe(
      'ownerMemberId',
    );
    const ok = normaliseChoreShape(shape({ assignmentKind: 'FIXED', ownerMemberId: 'a' }));
    expect(ok).toMatchObject({ ownerMemberId: 'a', rotationRule: null, rotationMemberIds: [] });
  });

  it('a rotating chore needs members, and the first one goes first', () => {
    expect(
      fieldOf(() =>
        normaliseChoreShape(shape({ assignmentKind: 'ROTATING', rotationMemberIds: [] })),
      ),
    ).toBe('rotationMemberIds');
    const ok = normaliseChoreShape(
      shape({ assignmentKind: 'ROTATING', rotationMemberIds: ['b', 'a', 'b'], ownerMemberId: 'a' }),
    );
    expect(ok).toMatchObject({
      rotationMemberIds: ['b', 'a'],
      ownerMemberId: 'b',
      rotationRule: 'IN_TURN',
    });
  });

  it('a rotating chore with no member list keeps its stored rotation', () => {
    const ok = normaliseChoreShape(
      shape({ assignmentKind: 'ROTATING', rotationRule: 'FEWEST_DONE', ownerMemberId: 'a' }),
    );
    expect(ok.rotationMemberIds).toBeNull();
    expect(ok.rotationRule).toBe('FEWEST_DONE');
  });

  it('an "anyone" chore has no owner and no rotation', () => {
    const ok = normaliseChoreShape(
      shape({ assignmentKind: 'ANYONE', ownerMemberId: 'a', rotationMemberIds: ['a'] }),
    );
    expect(ok).toMatchObject({ ownerMemberId: null, rotationRule: null, rotationMemberIds: [] });
  });
});
