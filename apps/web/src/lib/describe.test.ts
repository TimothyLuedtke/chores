import type { ChoreSchedule } from '@chores/shared';
import {
  awayNote,
  describeAwaySkips,
  describeAssignment,
  describeInterval,
  describeSchedule,
  formatMinutes,
  namesOf,
  ordinal,
  plural,
  shortSchedule,
} from './describe';

const base: ChoreSchedule = {
  startDate: '2026-10-07',
  repeatKind: 'INTERVAL',
  intervalCount: 1,
  intervalUnit: 'WEEK',
  recurrenceBasis: 'COMPLETION_DATE',
  weekdays: [],
  dayOfMonth: null,
  nthWeek: null,
  nthWeekday: null,
  months: [],
};

describe('describeSchedule', () => {
  it('describes intervals and what they count from', () => {
    expect(describeSchedule(base)).toBe('Every week, after it was last done');
    expect(describeSchedule({ ...base, intervalCount: 2, intervalUnit: 'DAY' })).toBe(
      'Every other day, after it was last done',
    );
    expect(
      describeSchedule({
        ...base,
        intervalCount: 3,
        intervalUnit: 'MONTH',
        recurrenceBasis: 'DUE_DATE',
      }),
    ).toBe('Every 3 months, on a fixed schedule');
    expect(describeSchedule({ ...base, intervalCount: 1, intervalUnit: 'DAY' })).toBe(
      'Every day, after it was last done',
    );
  });

  it('describes days of the week', () => {
    const weekdays = (days: number[]) =>
      describeSchedule({ ...base, repeatKind: 'WEEKDAYS', weekdays: days });
    expect(weekdays([4, 1])).toBe('Every Monday and Thursday');
    expect(weekdays([1, 3, 5])).toBe('Every Monday, Wednesday, and Friday');
    expect(weekdays([1, 2, 3, 4, 5])).toBe('Every weekday');
    expect(weekdays([1, 2, 3, 4, 5, 6, 7])).toBe('Every day');
    expect(weekdays([7])).toBe('Every Sunday');
  });

  it('describes monthly patterns', () => {
    expect(describeSchedule({ ...base, repeatKind: 'DAY_OF_MONTH', dayOfMonth: 15 })).toBe(
      'The 15th of the month',
    );
    expect(describeSchedule({ ...base, repeatKind: 'DAY_OF_MONTH', dayOfMonth: 31 })).toBe(
      'The 31st of the month',
    );
    expect(
      describeSchedule({ ...base, repeatKind: 'NTH_WEEKDAY', nthWeek: 2, nthWeekday: 2 }),
    ).toBe('The 2nd Tuesday of the month');
    expect(
      describeSchedule({ ...base, repeatKind: 'NTH_WEEKDAY', nthWeek: -1, nthWeekday: 5 }),
    ).toBe('The last Friday of the month');
  });

  it('names the months a seasonal chore runs in', () => {
    expect(
      describeSchedule({
        ...base,
        repeatKind: 'NTH_WEEKDAY',
        nthWeek: 1,
        nthWeekday: 6,
        months: [11, 4, 10],
      }),
    ).toBe('The 1st Saturday of the month, in Apr, Oct, and Nov only');
    // All twelve months is the same as no limit.
    expect(describeSchedule({ ...base, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] })).toBe(
      'Every week, after it was last done',
    );
  });

  it('describes chores with no repeat', () => {
    expect(describeSchedule({ ...base, repeatKind: 'AS_NEEDED' })).toBe('As needed');
    expect(describeSchedule({ ...base, repeatKind: 'ONE_TIME', startDate: '2026-10-16' })).toBe(
      'Once, on Oct 16, 2026',
    );
  });
});

describe('shortSchedule', () => {
  it('gives a few words for a list row', () => {
    expect(shortSchedule(base)).toBe('Every week');
    expect(shortSchedule({ ...base, repeatKind: 'DAY_OF_MONTH', dayOfMonth: 1 })).toBe(
      'Monthly on the 1st',
    );
    expect(shortSchedule({ ...base, repeatKind: 'NTH_WEEKDAY', nthWeek: -1, nthWeekday: 7 })).toBe(
      'Last Sunday',
    );
    expect(shortSchedule({ ...base, repeatKind: 'ONE_TIME' })).toBe('One time');
  });
});

describe('small formatters', () => {
  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '31st',
    ]);
  });

  it('writes intervals', () => {
    expect(describeInterval(1, 'YEAR')).toBe('Every year');
    expect(describeInterval(6, 'MONTH')).toBe('Every 6 months');
  });

  it('writes minutes as minutes and hours', () => {
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 hr');
    expect(formatMinutes(95)).toBe('1 hr 35 min');
    expect(formatMinutes(22.5)).toBe('23 min');
  });

  it('counts things', () => {
    expect(plural(1, 'chore')).toBe('1 chore');
    expect(plural(0, 'chore')).toBe('0 chores');
    expect(plural(2, 'entry', 'entries')).toBe('2 entries');
  });

  it('names the people who did something', () => {
    const members = [
      { id: 'a', displayName: 'Tim' },
      { id: 'b', displayName: 'Timberly' },
      { id: 'c', displayName: 'Robin' },
    ];
    expect(namesOf(['a'], members)).toBe('Tim');
    expect(namesOf(['a', 'b'], members)).toBe('Tim and Timberly');
    expect(namesOf(['a', 'b', 'c'], members)).toBe('Tim, Timberly, and Robin');
    expect(namesOf(['gone'], members)).toBe('Someone');
  });
});

describe('describeAssignment', () => {
  const nameOf = (id: string) => ({ a: 'Tim', b: 'Timberly' })[id] ?? 'Someone';

  it('says who does a chore', () => {
    expect(
      describeAssignment(
        { assignmentKind: 'ANYONE', ownerMemberId: null, rotation: [], rotationRule: null },
        nameOf,
      ),
    ).toBe('Anyone');
    expect(
      describeAssignment(
        { assignmentKind: 'FIXED', ownerMemberId: 'b', rotation: [], rotationRule: null },
        nameOf,
      ),
    ).toBe('Timberly');
  });

  it('lists a rotation in turn order with its rule', () => {
    const rotation = [
      { memberId: 'b', position: 1 },
      { memberId: 'a', position: 0 },
    ];
    expect(
      describeAssignment(
        { assignmentKind: 'ROTATING', ownerMemberId: 'a', rotation, rotationRule: 'IN_TURN' },
        nameOf,
      ),
    ).toBe('Tim and Timberly, taking turns in order');
    expect(
      describeAssignment(
        { assignmentKind: 'ROTATING', ownerMemberId: 'a', rotation, rotationRule: 'FEWEST_DONE' },
        nameOf,
      ),
    ).toBe('Tim and Timberly, whoever has done it least goes next');
  });
});

describe('describeAwaySkips', () => {
  const names: Record<string, string> = { t: 'Tim', s: 'Sam', m: 'Timberly' };
  const say = (skips: { memberId: string; awayUntil: string }[]) =>
    describeAwaySkips(skips, (id) => names[id] ?? 'Someone', 'm', '2026-10-15');

  it('says who is away, and until when', () => {
    expect(say([])).toBe('');
    expect(say([{ memberId: 't', awayUntil: '2026-10-18' }])).toBe('Tim is away until Oct 18');
    expect(say([{ memberId: 'm', awayUntil: '2026-10-18' }])).toBe('you’re away until Oct 18');
  });

  it('puts several people together, with their own dates when they differ', () => {
    expect(
      say([
        { memberId: 't', awayUntil: '2026-10-18' },
        { memberId: 's', awayUntil: '2026-10-18' },
      ]),
    ).toBe('Tim and Sam are away until Oct 18');
    expect(
      say([
        { memberId: 't', awayUntil: '2026-10-18' },
        { memberId: 's', awayUntil: '2027-01-02' },
      ]),
    ).toBe('Tim is away until Oct 18 and Sam until Jan 2, 2027');
  });
});

describe('awayNote', () => {
  const nameOf = (id: string) => ({ t: 'Tim', m: 'Timberly' })[id] ?? 'Someone';
  const state = (changes: object) =>
    ({ turnMemberId: 't', awaySkipped: [], ownerAwayUntil: null, ...changes }) as never;

  it('says a one-person chore’s owner is away, and who a rotation passed over', () => {
    const fixed = {
      assignmentKind: 'FIXED' as const,
      state: state({ ownerAwayUntil: '2026-10-18' }),
    };
    expect(awayNote(fixed, nameOf, 'm', '2026-10-15')).toBe('away until Oct 18');
    expect(awayNote(fixed, nameOf, 't', '2026-10-15')).toBe('you’re away until Oct 18');
    const rotating = {
      assignmentKind: 'ROTATING' as const,
      state: state({
        turnMemberId: 'm',
        awaySkipped: [{ memberId: 't', awayUntil: '2026-10-18' }],
      }),
    };
    expect(awayNote(rotating, nameOf, 'm', '2026-10-15')).toBe('Tim is away until Oct 18');
    expect(awayNote({ assignmentKind: 'FIXED', state: state({}) }, nameOf, 'm', '2026-10-15')).toBe(
      '',
    );
  });
});
