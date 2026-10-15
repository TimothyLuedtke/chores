import type { ISODate } from '@chores/shared';
import { currentOccurrence, firstOccurrence, nextOccurrence } from './occurrences.js';
import { computeState, computeSuggestion, projectOccurrences } from './state.js';
import type { AwayFact, CompletionFact, EngineChore, EngineInput, SettledEvent } from './types.js';

// All dates are in 2026. October 5 is a Monday.
// A, B, and C are members in that rotation order.

function chore(overrides: Partial<EngineChore> = {}): EngineChore {
  return {
    startDate: '2026-10-05',
    repeatKind: 'INTERVAL',
    intervalCount: 1,
    intervalUnit: 'WEEK',
    recurrenceBasis: 'COMPLETION_DATE',
    weekdays: [],
    dayOfMonth: null,
    nthWeek: null,
    nthWeekday: null,
    months: [],
    assignmentKind: 'ANYONE',
    ownerMemberId: null,
    rotationRule: null,
    rotation: [],
    createdOn: '2026-10-01',
    ...overrides,
  };
}

function rotating(members: string[], overrides: Partial<EngineChore> = {}): EngineChore {
  return chore({
    assignmentKind: 'ROTATING',
    rotationRule: 'IN_TURN',
    ownerMemberId: members[0] ?? null,
    rotation: members.map((memberId, position) => ({ memberId, position })),
    ...overrides,
  });
}

function done(dueOn: ISODate, settledOn: ISODate): SettledEvent {
  return { kind: 'COMPLETION', occurrenceDueOn: dueOn, settledOn };
}

function skipped(dueOn: ISODate, settledOn: ISODate): SettledEvent {
  return { kind: 'SKIP', occurrenceDueOn: dueOn, settledOn };
}

function by(
  doneOn: ISODate,
  participantIds: string[],
  turnMemberId: string | null,
): CompletionFact {
  return { doneOn, participantIds, turnMemberId };
}

function input(overrides: Partial<EngineInput> & { chore: EngineChore }): EngineInput {
  return {
    lastSettled: null,
    lastCompletion: null,
    snoozes: [],
    away: [],
    today: '2026-10-05',
    ...overrides,
  };
}

/** The due date that follows a settled occurrence. */
function nextDue(c: EngineChore, settled: SettledEvent): ISODate | null {
  return currentOccurrence(c, settled).dueOn;
}

describe('worked examples: due dates', () => {
  it('interval, completion basis: counts from the day it was done', () => {
    expect(nextDue(chore(), done('2026-10-05', '2026-10-08'))).toBe('2026-10-15');
  });

  it('interval, due-date basis: keeps the series from the start date', () => {
    const c = chore({ recurrenceBasis: 'DUE_DATE' });
    expect(nextDue(c, done('2026-10-05', '2026-10-08'))).toBe('2026-10-12');
  });

  it('due-date basis, done very late: missed dates do not pile up', () => {
    const c = chore({ recurrenceBasis: 'DUE_DATE' });
    expect(nextDue(c, done('2026-10-05', '2026-10-14'))).toBe('2026-10-19');
  });

  it('weekdays: the next chosen weekday', () => {
    const c = chore({ repeatKind: 'WEEKDAYS', weekdays: [1, 4] });
    expect(nextDue(c, done('2026-10-05', '2026-10-06'))).toBe('2026-10-08');
  });

  it('weekdays, missed one: skips straight to the next one ahead', () => {
    const c = chore({ repeatKind: 'WEEKDAYS', weekdays: [1, 4] });
    expect(nextDue(c, done('2026-10-05', '2026-10-09'))).toBe('2026-10-12');
  });

  it('day of month in a short month: uses the last day, then returns to the 31st', () => {
    const c = chore({ repeatKind: 'DAY_OF_MONTH', dayOfMonth: 31, startDate: '2026-01-31' });
    expect(firstOccurrence(c)).toBe('2026-01-31');
    expect(nextDue(c, done('2026-01-31', '2026-01-31'))).toBe('2026-02-28');
    expect(nextDue(c, done('2026-02-28', '2026-02-28'))).toBe('2026-03-31');
  });

  it('Nth weekday: the first Saturday of the next month', () => {
    const c = chore({
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: 1,
      nthWeekday: 6,
      startDate: '2026-11-01',
    });
    expect(firstOccurrence(c)).toBe('2026-11-07');
    expect(nextDue(c, done('2026-11-07', '2026-11-07'))).toBe('2026-12-05');
  });

  it('specific months: an interval chore waits for the first day of the next listed month', () => {
    const c = chore({ months: [4, 5, 6, 7, 8, 9, 10] });
    expect(nextDue(c, done('2026-10-26', '2026-10-28'))).toBe('2027-04-01');
  });

  it('snooze: moves the effective date only, and the series is unchanged', () => {
    const c = chore({ recurrenceBasis: 'DUE_DATE' });
    const state = computeState(
      input({
        chore: c,
        snoozes: [{ occurrenceDueOn: '2026-10-05', snoozedUntil: '2026-10-09' }],
        today: '2026-10-06',
      }),
    );
    expect(state.dueOn).toBe('2026-10-05');
    expect(state.effectiveDueOn).toBe('2026-10-09');
    expect(state.snoozedUntil).toBe('2026-10-09');
    expect(state.status).toBe('UPCOMING');
    expect(nextDue(c, done('2026-10-05', '2026-10-09'))).toBe('2026-10-12');
  });

  it('skip: settles the occurrence and counts from the skipped due date', () => {
    expect(nextDue(chore(), skipped('2026-10-05', '2026-10-07'))).toBe('2026-10-12');
  });

  it('one-time: finished once done, with no next date', () => {
    const c = chore({
      repeatKind: 'ONE_TIME',
      startDate: '2026-10-17',
      intervalCount: null,
      intervalUnit: null,
      recurrenceBasis: null,
    });
    const before = computeState(input({ chore: c, today: '2026-10-10' }));
    expect(before.dueOn).toBe('2026-10-17');
    expect(before.status).toBe('UPCOMING');

    const after = computeState(
      input({
        chore: c,
        lastSettled: done('2026-10-17', '2026-10-17'),
        lastCompletion: by('2026-10-17', ['A'], null),
        today: '2026-10-18',
      }),
    );
    expect(after.status).toBe('FINISHED');
    expect(after.dueOn).toBeNull();
    expect(after.urgency).toBeNull();
  });
});

describe('worked examples: whose turn', () => {
  it('in turn, two people: whoever did not do it last', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['B'], 'A'),
      }),
    );
    expect(state.turnMemberId).toBe('A');
  });

  it('in turn, done together: passes on as if the turn-holder did it alone', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['A', 'C'], 'A'),
      }),
    );
    expect(state.turnMemberId).toBe('B');
  });

  it('in turn, member away: the away member is passed over', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['A'], 'A'),
        away: [{ memberId: 'B', startsOn: '2026-10-10', endsOn: '2026-10-20' }],
        today: '2026-10-06',
      }),
    );
    expect(state.dueOn).toBe('2026-10-12');
    expect(state.effectiveDueOn).toBe('2026-10-12');
    expect(state.turnMemberId).toBe('C');
    expect(state.status).toBe('UPCOMING');
    expect(state.awaySkipped).toEqual([{ memberId: 'B', awayUntil: '2026-10-20' }]);
  });

  it('says who was passed over, through back-to-back away periods, and nobody otherwise', () => {
    const threeWay = rotating(['A', 'B', 'C']);
    const away: AwayFact[] = [
      { memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-06' },
      { memberId: 'A', startsOn: '2026-10-07', endsOn: '2026-10-09' },
      { memberId: 'B', startsOn: '2026-10-05', endsOn: '2026-10-05' },
    ];
    expect(computeState(input({ chore: threeWay, away })).awaySkipped).toEqual([
      { memberId: 'A', awayUntil: '2026-10-09' },
      { memberId: 'B', awayUntil: '2026-10-05' },
    ]);
    expect(computeState(input({ chore: threeWay })).awaySkipped).toEqual([]);
    // As needed: the turn is for today, so today's away periods count.
    const asNeeded = rotating(['A', 'B'], { repeatKind: 'AS_NEEDED' });
    expect(computeState(input({ chore: asNeeded, away: away.slice(0, 2) })).awaySkipped).toEqual([
      { memberId: 'A', awayUntil: '2026-10-09' },
    ]);
  });

  it('fewest done, tie: the earlier person in the set order', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B'], { rotationRule: 'FEWEST_DONE' }),
        fewestDoneCounts: { A: 3, B: 3 },
      }),
    );
    expect(state.turnMemberId).toBe('A');
  });

  it('fewest done: the member with fewer completions', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B'], { rotationRule: 'FEWEST_DONE' }),
        fewestDoneCounts: { A: 4, B: 3 },
      }),
    );
    expect(state.turnMemberId).toBe('B');
  });

  it('fixed, owner away: waits until the day after they return', () => {
    const c = chore({
      assignmentKind: 'FIXED',
      ownerMemberId: 'A',
      recurrenceBasis: 'DUE_DATE',
    });
    const state = computeState(
      input({
        chore: c,
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['A'], 'A'),
        away: [{ memberId: 'A', startsOn: '2026-10-10', endsOn: '2026-10-20' }],
        today: '2026-10-12',
      }),
    );
    expect(state.dueOn).toBe('2026-10-12');
    expect(state.effectiveDueOn).toBe('2026-10-21');
    expect(state.status).toBe('PAUSED');
    expect(state.turnMemberId).toBe('A');
  });
});

describe('worked examples: urgency', () => {
  it('is the share of the period that has passed', () => {
    const state = computeState(
      input({
        chore: chore(),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['A'], null),
        today: '2026-10-10',
      }),
    );
    expect(state.dueOn).toBe('2026-10-12');
    expect(state.urgency).toBeCloseTo(5 / 7, 3);
  });
});

describe('first occurrence', () => {
  it('is the start date for an interval chore', () => {
    expect(firstOccurrence(chore({ startDate: '2026-10-07' }))).toBe('2026-10-07');
  });

  it('is the first matching date on or after the start date for a fixed schedule', () => {
    const weekdays = chore({ repeatKind: 'WEEKDAYS', weekdays: [4], startDate: '2026-10-05' });
    expect(firstOccurrence(weekdays)).toBe('2026-10-08');
    const onTheDay = chore({ repeatKind: 'WEEKDAYS', weekdays: [1], startDate: '2026-10-05' });
    expect(firstOccurrence(onTheDay)).toBe('2026-10-05');
    const dom = chore({ repeatKind: 'DAY_OF_MONTH', dayOfMonth: 1, startDate: '2026-10-05' });
    expect(firstOccurrence(dom)).toBe('2026-11-01');
    const lastFriday = chore({
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: -1,
      nthWeekday: 5,
      startDate: '2026-10-05',
    });
    expect(firstOccurrence(lastFriday)).toBe('2026-10-30');
  });

  it('moves into a listed month', () => {
    const interval = chore({ startDate: '2026-11-10', months: [4, 5] });
    expect(firstOccurrence(interval)).toBe('2027-04-01');
    const fixed = chore({
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: 1,
      nthWeekday: 6,
      months: [4, 10],
      startDate: '2026-10-05',
    });
    // The first Saturday of October has passed, so April is next.
    expect(firstOccurrence(fixed)).toBe('2027-04-03');
  });

  it('is nothing for an as-needed chore', () => {
    expect(firstOccurrence(chore({ repeatKind: 'AS_NEEDED' }))).toBeNull();
  });
});

describe('interval arithmetic', () => {
  it('monthly on the due-date basis never drifts off the start day', () => {
    const c = chore({
      startDate: '2026-01-31',
      intervalUnit: 'MONTH',
      recurrenceBasis: 'DUE_DATE',
    });
    expect(nextDue(c, done('2026-01-31', '2026-01-31'))).toBe('2026-02-28');
    expect(nextDue(c, done('2026-02-28', '2026-02-28'))).toBe('2026-03-31');
    expect(nextDue(c, done('2026-03-31', '2026-04-02'))).toBe('2026-04-30');
  });

  it('monthly on the completion basis counts a month from the done date', () => {
    const c = chore({ intervalUnit: 'MONTH', startDate: '2026-01-31' });
    expect(nextDue(c, done('2026-01-31', '2026-01-31'))).toBe('2026-02-28');
    expect(nextDue(c, done('2026-02-28', '2026-03-03'))).toBe('2026-04-03');
  });

  it('handles yearly chores across a leap day', () => {
    const c = chore({
      startDate: '2028-02-29',
      intervalUnit: 'YEAR',
      recurrenceBasis: 'DUE_DATE',
    });
    expect(nextDue(c, done('2028-02-29', '2028-02-29'))).toBe('2029-02-28');
    expect(nextDue(c, done('2029-02-28', '2029-02-28'))).toBe('2030-02-28');
    // The series is anchored on the start date, so 2032 lands on the 29th again.
    expect(nextDue(c, done('2031-02-28', '2031-02-28'))).toBe('2032-02-29');
  });

  it('crosses a year boundary', () => {
    const c = chore({ intervalCount: 2, intervalUnit: 'WEEK' });
    expect(nextDue(c, done('2026-12-21', '2026-12-24'))).toBe('2027-01-07');
  });

  it('done early on the due-date basis does not pull the next one forward', () => {
    const c = chore({ recurrenceBasis: 'DUE_DATE' });
    // Due the 12th, done on the 9th: the next one is the 19th, not the 12th again.
    expect(nextDue(c, done('2026-10-12', '2026-10-09'))).toBe('2026-10-19');
  });

  it('done early on a fixed schedule does not repeat the same date', () => {
    const c = chore({ repeatKind: 'WEEKDAYS', weekdays: [1] });
    expect(nextDue(c, done('2026-10-12', '2026-10-10'))).toBe('2026-10-19');
  });

  it('a late skip on the completion basis lands on a future date', () => {
    // Due the 5th, skipped on the 30th: 12, 19, 26 have passed, so November 2.
    expect(nextDue(chore(), skipped('2026-10-05', '2026-10-30'))).toBe('2026-11-02');
  });

  it('a skip on the due-date basis moves to the next date in the series', () => {
    const c = chore({ recurrenceBasis: 'DUE_DATE' });
    expect(nextDue(c, skipped('2026-10-05', '2026-10-06'))).toBe('2026-10-12');
  });

  it('daily chores', () => {
    const c = chore({ intervalUnit: 'DAY' });
    expect(nextDue(c, done('2026-10-05', '2026-10-05'))).toBe('2026-10-06');
    const dueDate = chore({ intervalUnit: 'DAY', recurrenceBasis: 'DUE_DATE' });
    // Done three days late: the next is tomorrow, not three catch-up days.
    expect(nextDue(dueDate, done('2026-10-05', '2026-10-08'))).toBe('2026-10-09');
  });
});

describe('specific months', () => {
  it('a fixed schedule moves to its first matching date in the next listed month', () => {
    const c = chore({ repeatKind: 'WEEKDAYS', weekdays: [1], months: [4, 5, 6, 7, 8, 9, 10] });
    // The last Monday of October is the 26th. The next listed month is April.
    expect(nextDue(c, done('2026-10-26', '2026-10-26'))).toBe('2027-04-05');
  });

  it('first Saturday of April and October', () => {
    const c = chore({
      repeatKind: 'NTH_WEEKDAY',
      nthWeek: 1,
      nthWeekday: 6,
      months: [4, 10],
      startDate: '2026-04-01',
    });
    expect(firstOccurrence(c)).toBe('2026-04-04');
    expect(nextDue(c, done('2026-04-04', '2026-04-04'))).toBe('2026-10-03');
    expect(nextDue(c, done('2026-10-03', '2026-10-03'))).toBe('2027-04-03');
  });

  it('stays inside a listed month when it can', () => {
    const c = chore({ months: [10] });
    expect(nextDue(c, done('2026-10-05', '2026-10-05'))).toBe('2026-10-12');
    expect(nextDue(c, done('2026-10-26', '2026-10-26'))).toBe('2027-10-01');
  });
});

describe('editing the start date', () => {
  it('restarts the schedule when the start date is later than the history', () => {
    const c = chore({ startDate: '2026-12-01' });
    expect(nextDue(c, done('2026-10-05', '2026-10-05'))).toBe('2026-12-01');
  });

  it('leaves the schedule alone when the start date is in the past', () => {
    const c = chore({ startDate: '2026-09-01' });
    expect(nextDue(c, done('2026-10-05', '2026-10-05'))).toBe('2026-10-12');
  });

  it('a first occurrence done early still counts as history', () => {
    const c = chore({ startDate: '2026-10-20' });
    expect(nextDue(c, done('2026-10-20', '2026-10-07'))).toBe('2026-10-14');
  });
});

describe('status', () => {
  const settled = done('2026-10-05', '2026-10-05');
  const last = by('2026-10-05', ['A'], null);

  it('is upcoming before the due date', () => {
    const state = computeState(
      input({ chore: chore(), lastSettled: settled, lastCompletion: last, today: '2026-10-08' }),
    );
    expect(state.status).toBe('UPCOMING');
  });

  it('is due today on the due date', () => {
    const state = computeState(
      input({ chore: chore(), lastSettled: settled, lastCompletion: last, today: '2026-10-12' }),
    );
    expect(state.status).toBe('DUE_TODAY');
    expect(state.urgency).toBe(1);
  });

  it('is overdue after it, and stays on its own date', () => {
    const state = computeState(
      input({ chore: chore(), lastSettled: settled, lastCompletion: last, today: '2026-10-30' }),
    );
    expect(state.status).toBe('OVERDUE');
    expect(state.dueOn).toBe('2026-10-12');
    expect(state.urgency).toBeGreaterThan(1);
  });

  it('has no date for an as-needed chore', () => {
    const state = computeState(input({ chore: chore({ repeatKind: 'AS_NEEDED' }) }));
    expect(state.status).toBe('NO_DATE');
    expect(state.dueOn).toBeNull();
    expect(state.urgency).toBeNull();
  });

  it('reports who did it last', () => {
    const state = computeState(
      input({
        chore: chore(),
        lastSettled: settled,
        lastCompletion: by('2026-10-05', ['A', 'B'], null),
      }),
    );
    expect(state.lastDoneOn).toBe('2026-10-05');
    expect(state.lastDoneBy).toEqual(['A', 'B']);
  });

  it('a new chore starts with urgency measured from one interval before its first date', () => {
    const state = computeState(
      input({ chore: chore({ startDate: '2026-10-12' }), today: '2026-10-05' }),
    );
    expect(state.urgency).toBe(0);
    const later = computeState(
      input({ chore: chore({ startDate: '2026-10-12' }), today: '2026-10-09' }),
    );
    expect(later.urgency).toBeCloseTo(4 / 7, 3);
  });

  it('never reports negative urgency', () => {
    const state = computeState(
      input({ chore: chore({ startDate: '2026-12-01' }), today: '2026-10-05' }),
    );
    expect(state.urgency).toBe(0);
  });
});

describe('snooze', () => {
  it('applies only to the occurrence it was set on', () => {
    const snoozes = [{ occurrenceDueOn: '2026-10-05', snoozedUntil: '2026-10-09' }];
    const state = computeState(
      input({
        chore: chore(),
        lastSettled: done('2026-10-05', '2026-10-09'),
        lastCompletion: by('2026-10-09', ['A'], null),
        snoozes,
        today: '2026-10-10',
      }),
    );
    expect(state.dueOn).toBe('2026-10-16');
    expect(state.effectiveDueOn).toBe('2026-10-16');
    expect(state.snoozedUntil).toBeNull();
  });

  it('does not change whose turn it is', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B']),
        snoozes: [{ occurrenceDueOn: '2026-10-05', snoozedUntil: '2026-10-08' }],
        today: '2026-10-06',
      }),
    );
    expect(state.turnMemberId).toBe('A');
    expect(state.effectiveDueOn).toBe('2026-10-08');
  });
});

describe('rotation', () => {
  it('starts with the owner', () => {
    expect(computeState(input({ chore: rotating(['A', 'B', 'C']) })).turnMemberId).toBe('A');
    const ownerSecond = rotating(['A', 'B', 'C'], { ownerMemberId: 'B' });
    expect(computeState(input({ chore: ownerSecond })).turnMemberId).toBe('B');
  });

  it('wraps round after the last member', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['C'], 'C'),
      }),
    );
    expect(state.turnMemberId).toBe('A');
  });

  it('a skip leaves the turn where it was', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B']),
        lastSettled: skipped('2026-10-12', '2026-10-12'),
        lastCompletion: by('2026-10-05', ['A'], 'A'),
        today: '2026-10-13',
      }),
    );
    expect(state.dueOn).toBe('2026-10-19');
    expect(state.turnMemberId).toBe('B');
  });

  it('done by someone outside the rotation passes on from the turn-holder', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['Z'], 'B'),
      }),
    );
    expect(state.turnMemberId).toBe('C');
  });

  it('falls back to the owner when the turn-holder has left the rotation', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B']),
        lastSettled: done('2026-10-05', '2026-10-05'),
        lastCompletion: by('2026-10-05', ['Z', 'Y'], 'Gone'),
      }),
    );
    expect(state.turnMemberId).toBe('A');
  });

  it('pauses when everyone is away, and resumes with the first one back', () => {
    const away: AwayFact[] = [
      { memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-20' },
      { memberId: 'B', startsOn: '2026-10-03', endsOn: '2026-10-09' },
    ];
    const state = computeState(input({ chore: rotating(['A', 'B']), away, today: '2026-10-05' }));
    expect(state.dueOn).toBe('2026-10-05');
    expect(state.effectiveDueOn).toBe('2026-10-10');
    expect(state.turnMemberId).toBe('B');
    expect(state.status).toBe('PAUSED');
  });

  it('fewest done leaves out members who are away', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C'], { rotationRule: 'FEWEST_DONE' }),
        fewestDoneCounts: { A: 5, B: 0, C: 2 },
        away: [{ memberId: 'B', startsOn: '2026-10-01', endsOn: '2026-10-31' }],
      }),
    );
    expect(state.turnMemberId).toBe('C');
  });

  it('fewest done treats a member with no completions as zero', () => {
    const state = computeState(
      input({
        chore: rotating(['A', 'B', 'C'], { rotationRule: 'FEWEST_DONE' }),
        fewestDoneCounts: { A: 1, B: 1 },
      }),
    );
    expect(state.turnMemberId).toBe('C');
  });

  it('an "anyone" chore has no turn and ignores away periods', () => {
    const state = computeState(
      input({
        chore: chore({ assignmentKind: 'ANYONE' }),
        away: [{ memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-31' }],
      }),
    );
    expect(state.turnMemberId).toBeNull();
    expect(state.effectiveDueOn).toBe('2026-10-05');
  });
});

describe('away mode on a fixed chore', () => {
  const fixed = chore({ assignmentKind: 'FIXED', ownerMemberId: 'A' });

  it('gives the owner’s last day away, as needed or on a date, and nothing when they are home', () => {
    const away: AwayFact[] = [{ memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-08' }];
    const owned = chore({ assignmentKind: 'FIXED', ownerMemberId: 'A' });
    expect(computeState(input({ chore: owned, away })).ownerAwayUntil).toBe('2026-10-08');
    const asNeeded = chore({
      assignmentKind: 'FIXED',
      ownerMemberId: 'A',
      repeatKind: 'AS_NEEDED',
    });
    const state = computeState(input({ chore: asNeeded, away }));
    expect(state).toMatchObject({
      status: 'NO_DATE',
      turnMemberId: 'A',
      ownerAwayUntil: '2026-10-08',
    });
    expect(
      computeState(input({ chore: asNeeded, away, today: '2026-10-09' })).ownerAwayUntil,
    ).toBeNull();
    expect(computeState(input({ chore: rotating(['A', 'B']), away })).ownerAwayUntil).toBeNull();
  });

  it('walks through back-to-back away periods', () => {
    const away: AwayFact[] = [
      { memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-06' },
      { memberId: 'A', startsOn: '2026-10-07', endsOn: '2026-10-09' },
    ];
    const state = computeState(input({ chore: fixed, away }));
    expect(state.effectiveDueOn).toBe('2026-10-10');
    expect(state.status).toBe('PAUSED');
  });

  it('is due as normal on the day after they return', () => {
    const away: AwayFact[] = [{ memberId: 'A', startsOn: '2026-10-01', endsOn: '2026-10-06' }];
    const state = computeState(input({ chore: fixed, away, today: '2026-10-07' }));
    expect(state.effectiveDueOn).toBe('2026-10-07');
    expect(state.status).toBe('DUE_TODAY');
  });

  it('is not paused when the owner leaves after the due date', () => {
    const away: AwayFact[] = [{ memberId: 'A', startsOn: '2026-10-08', endsOn: '2026-10-20' }];
    const state = computeState(input({ chore: fixed, away, today: '2026-10-10' }));
    expect(state.effectiveDueOn).toBe('2026-10-05');
    expect(state.status).toBe('OVERDUE');
  });

  it('ignores another member being away', () => {
    const away: AwayFact[] = [{ memberId: 'B', startsOn: '2026-10-01', endsOn: '2026-10-20' }];
    const state = computeState(input({ chore: fixed, away }));
    expect(state.effectiveDueOn).toBe('2026-10-05');
  });

  it('applies after a snooze', () => {
    const away: AwayFact[] = [{ memberId: 'A', startsOn: '2026-10-08', endsOn: '2026-10-10' }];
    const state = computeState(
      input({
        chore: fixed,
        away,
        snoozes: [{ occurrenceDueOn: '2026-10-05', snoozedUntil: '2026-10-09' }],
      }),
    );
    expect(state.effectiveDueOn).toBe('2026-10-11');
  });
});

describe('schedule suggestions', () => {
  const weekly = chore();
  const every10 = [
    '2026-08-01',
    '2026-08-11',
    '2026-08-21',
    '2026-08-31',
    '2026-09-10',
    '2026-09-20',
  ];

  it('suggests the median gap when it differs by a quarter or more', () => {
    const suggestion = computeSuggestion(weekly, {
      recentDoneOn: every10,
      totalCompletions: 6,
      completionsSinceDismissal: null,
    });
    expect(suggestion).toEqual({ intervalCount: 10, intervalUnit: 'DAY', medianDays: 10 });
  });

  it('suggests whole weeks when the gap divides by seven', () => {
    const fortnightly = ['2026-07-06', '2026-07-20', '2026-08-03', '2026-08-17', '2026-08-31'];
    const suggestion = computeSuggestion(weekly, {
      recentDoneOn: fortnightly,
      totalCompletions: 5,
      completionsSinceDismissal: null,
    });
    expect(suggestion).toEqual({ intervalCount: 2, intervalUnit: 'WEEK', medianDays: 14 });
  });

  it('says nothing when the history matches the setting', () => {
    const onTime = ['2026-08-03', '2026-08-10', '2026-08-18', '2026-08-24', '2026-08-31'];
    expect(
      computeSuggestion(weekly, {
        recentDoneOn: onTime,
        totalCompletions: 5,
        completionsSinceDismissal: null,
      }),
    ).toBeNull();
  });

  it('needs at least five completions', () => {
    expect(
      computeSuggestion(weekly, {
        recentDoneOn: every10.slice(0, 4),
        totalCompletions: 4,
        completionsSinceDismissal: null,
      }),
    ).toBeNull();
  });

  it('stays quiet after a dismissal until five more completions exist', () => {
    const facts = { recentDoneOn: every10, totalCompletions: 9 };
    expect(computeSuggestion(weekly, { ...facts, completionsSinceDismissal: 4 })).toBeNull();
    expect(computeSuggestion(weekly, { ...facts, completionsSinceDismissal: 5 })).not.toBeNull();
  });

  it('applies only to interval chores counted from completion', () => {
    const facts = { recentDoneOn: every10, totalCompletions: 6, completionsSinceDismissal: null };
    expect(computeSuggestion(chore({ recurrenceBasis: 'DUE_DATE' }), facts)).toBeNull();
    expect(computeSuggestion(chore({ repeatKind: 'WEEKDAYS', weekdays: [1] }), facts)).toBeNull();
  });

  it('is included in the state when the facts are supplied', () => {
    const state = computeState(
      input({
        chore: weekly,
        suggestion: { recentDoneOn: every10, totalCompletions: 6, completionsSinceDismissal: null },
      }),
    );
    expect(state.suggestion?.medianDays).toBe(10);
  });
});

describe('projection', () => {
  it('lists future occurrences up to a date', () => {
    const base = input({ chore: chore({ recurrenceBasis: 'DUE_DATE' }), today: '2026-10-05' });
    const state = computeState(base);
    const projected = projectOccurrences(base, state, '2026-11-02');
    expect(projected.map((p) => p.dueOn)).toEqual([
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
      '2026-11-02',
    ]);
  });

  it('assumes an overdue occurrence is done today', () => {
    const base = input({ chore: chore(), today: '2026-10-08' });
    const state = computeState(base);
    expect(state.status).toBe('OVERDUE');
    const projected = projectOccurrences(base, state, '2026-10-25');
    expect(projected.map((p) => p.dueOn)).toEqual(['2026-10-15', '2026-10-22']);
  });

  it('rotates the turn through the members', () => {
    const base = input({ chore: rotating(['A', 'B', 'C']), today: '2026-10-05' });
    const state = computeState(base);
    expect(state.turnMemberId).toBe('A');
    const projected = projectOccurrences(base, state, '2026-11-05');
    expect(projected.map((p) => p.turnMemberId)).toEqual(['B', 'C', 'A', 'B']);
  });

  it('balances a fewest-done rotation as it goes', () => {
    const base = input({
      chore: rotating(['A', 'B'], { rotationRule: 'FEWEST_DONE' }),
      fewestDoneCounts: { A: 2, B: 0 },
      today: '2026-10-05',
    });
    const state = computeState(base);
    expect(state.turnMemberId).toBe('B');
    const projected = projectOccurrences(base, state, '2026-11-05');
    // B catches up to two, then the tie goes to A, and they alternate.
    expect(projected.map((p) => p.turnMemberId)).toEqual(['B', 'A', 'B', 'A']);
  });

  it('passes over an away member on the dates they are away', () => {
    const base = input({
      chore: rotating(['A', 'B']),
      away: [{ memberId: 'B', startsOn: '2026-10-10', endsOn: '2026-10-14' }],
      today: '2026-10-05',
    });
    const state = computeState(base);
    const projected = projectOccurrences(base, state, '2026-10-20');
    // The 12th would be B's turn, but B is away, so A takes it and B is next.
    expect(projected).toEqual([
      { dueOn: '2026-10-12', effectiveDueOn: '2026-10-12', turnMemberId: 'A' },
      { dueOn: '2026-10-19', effectiveDueOn: '2026-10-19', turnMemberId: 'B' },
    ]);
  });

  it('projects nothing for one-time and as-needed chores', () => {
    const oneTime = input({ chore: chore({ repeatKind: 'ONE_TIME' }) });
    expect(projectOccurrences(oneTime, computeState(oneTime), '2027-10-05')).toEqual([]);
    const asNeeded = input({ chore: chore({ repeatKind: 'AS_NEEDED' }) });
    expect(projectOccurrences(asNeeded, computeState(asNeeded), '2027-10-05')).toEqual([]);
  });

  it('stops at its limit for a daily chore over a long range', () => {
    const base = input({ chore: chore({ intervalUnit: 'DAY' }) });
    const projected = projectOccurrences(base, computeState(base), '2030-01-01', 50);
    expect(projected).toHaveLength(50);
  });
});

describe('nextOccurrence', () => {
  it('returns nothing for chores that do not repeat', () => {
    const settled = { kind: 'COMPLETION' as const, dueOn: '2026-10-05', settledOn: '2026-10-05' };
    expect(nextOccurrence(chore({ repeatKind: 'ONE_TIME' }), settled)).toBeNull();
    expect(nextOccurrence(chore({ repeatKind: 'AS_NEEDED' }), settled)).toBeNull();
  });

  it('returns nothing for a malformed chore instead of looping', () => {
    const settled = { kind: 'COMPLETION' as const, dueOn: '2026-10-05', settledOn: '2026-10-05' };
    expect(nextOccurrence(chore({ intervalCount: null }), settled)).toBeNull();
    expect(nextOccurrence(chore({ repeatKind: 'WEEKDAYS', weekdays: [] }), settled)).toBeNull();
  });
});
