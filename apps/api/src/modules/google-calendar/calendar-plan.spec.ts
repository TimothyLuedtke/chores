import {
  buildWantedEvents,
  type PlanChore,
  type PlanInput,
  type PlanOccurrence,
} from './calendar-plan.js';

const TODAY = '2026-10-07';

function chore(overrides: Partial<PlanChore> = {}): PlanChore {
  return {
    id: 'c1',
    name: 'Vacuum',
    notes: null,
    estimatedMinutes: 20,
    onCalendar: false,
    ...overrides,
  };
}

function occ(overrides: Partial<PlanOccurrence> = {}): PlanOccurrence {
  return { chore: chore(), date: TODAY, turnMemberId: 'tim', current: true, ...overrides };
}

function plan(occurrences: PlanOccurrence[], overrides: Partial<PlanInput> = {}) {
  return buildWantedEvents({
    memberId: 'tim',
    today: TODAY,
    occurrences,
    summaryEnabled: true,
    eventsEnabled: true,
    appUrl: 'https://chores.example',
    ...overrides,
  });
}

describe('calendar plan', () => {
  it('writes one summary per day that has chores, with the count and total minutes', () => {
    const events = plan([
      occ(),
      occ({ chore: chore({ id: 'c2', name: 'Dishes', estimatedMinutes: 15 }) }),
      occ({ chore: chore({ id: 'c3', name: 'Bins', estimatedMinutes: 5 }), date: '2026-10-09' }),
    ]);
    expect(events.map((e) => e.key)).toEqual(['SUMMARY:2026-10-07', 'SUMMARY:2026-10-09']);
    expect(events[0]?.event).toEqual({
      date: '2026-10-07',
      title: 'Chores: 2, 35 min',
      description: '• Dishes (15 min)\n• Vacuum (20 min)\n\nhttps://chores.example',
    });
    expect(events[1]?.event.title).toBe('Chores: 1, 5 min');
  });

  it('rolls overdue chores into today and says how long they have waited', () => {
    const events = plan([occ({ date: '2026-10-05' })]);
    expect(events).toHaveLength(1);
    expect(events[0]?.event.date).toBe('2026-10-07');
    expect(events[0]?.event.description).toContain('• Vacuum (20 min), overdue since Oct 5');
  });

  it("leaves out another member's chores and lists chores open to anyone under their own heading", () => {
    const events = plan([
      occ(),
      occ({ chore: chore({ id: 'c2', name: 'Hers' }), turnMemberId: 'timberly' }),
      occ({ chore: chore({ id: 'c3', name: 'Trash', estimatedMinutes: 5 }), turnMemberId: null }),
    ]);
    expect(events[0]?.event.title).toBe('Chores: 1, 20 min');
    expect(events[0]?.event.description).toBe(
      '• Vacuum (20 min)\n\nOpen to anyone:\n• Trash (5 min)\n\nhttps://chores.example',
    );
  });

  it('still writes a summary when the only chores are open to anyone', () => {
    const events = plan([
      occ({ turnMemberId: null }),
      occ({ chore: chore({ id: 'c2', name: 'B' }), turnMemberId: null }),
    ]);
    expect(events[0]?.event.title).toBe('Chores: 2 open to anyone');
  });

  it('covers today and the next seven days, and no further', () => {
    const events = plan([
      occ({ date: '2026-10-14' }),
      occ({ chore: chore({ id: 'c2' }), date: '2026-10-15' }),
    ]);
    expect(events.map((e) => e.key)).toEqual(['SUMMARY:2026-10-14']);
  });

  it('includes projected repeats in the summaries', () => {
    const events = plan([
      occ(),
      occ({ date: '2026-10-08', current: false }),
      occ({ date: '2026-10-09', current: false }),
    ]);
    expect(events.map((e) => e.key)).toEqual([
      'SUMMARY:2026-10-07',
      'SUMMARY:2026-10-08',
      'SUMMARY:2026-10-09',
    ]);
  });

  it('leaves minutes out of the title when no chore has an estimate', () => {
    const events = plan([occ({ chore: chore({ estimatedMinutes: null }) })]);
    expect(events[0]?.event.title).toBe('Chores: 1');
    expect(events[0]?.event.description).toContain('• Vacuum\n');
  });

  it('writes an individual event for the next occurrence of an "on calendar" chore', () => {
    const gutters = chore({
      id: 'g',
      name: 'Clean gutters',
      notes: 'Ladder is in the garage',
      estimatedMinutes: 90,
      onCalendar: true,
    });
    const events = plan(
      [
        occ({ chore: gutters, date: '2027-04-03' }),
        occ({ chore: gutters, date: '2028-04-01', current: false }),
      ],
      { summaryEnabled: false },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ key: 'CHORE:g', kind: 'CHORE', choreId: 'g' });
    expect(events[0]?.event).toEqual({
      date: '2027-04-03',
      title: 'Clean gutters',
      description: 'Ladder is in the garage\n\nAbout 90 min\n\nhttps://chores.example/chores/g',
    });
  });

  it('moves an overdue individual event to today and marks it', () => {
    const events = plan([occ({ chore: chore({ onCalendar: true }), date: '2026-10-01' })], {
      summaryEnabled: false,
    });
    expect(events[0]?.event).toMatchObject({ date: '2026-10-07', title: 'Overdue: Vacuum' });
    expect(events[0]?.event.description).toContain('Overdue since Oct 1');
  });

  it('writes individual events for the member whose turn it is, and for chores open to anyone', () => {
    const flagged = (id: string, turnMemberId: string | null) =>
      occ({ chore: chore({ id, name: id, onCalendar: true }), turnMemberId });
    const events = plan(
      [flagged('mine', 'tim'), flagged('hers', 'timberly'), flagged('open', null)],
      {
        summaryEnabled: false,
      },
    );
    expect(events.map((e) => e.key)).toEqual(['CHORE:mine', 'CHORE:open']);
  });

  it('respects each switch', () => {
    const occurrences = [occ({ chore: chore({ onCalendar: true }) })];
    expect(plan(occurrences, { summaryEnabled: false, eventsEnabled: false })).toEqual([]);
    expect(plan(occurrences, { eventsEnabled: false }).map((e) => e.kind)).toEqual(['SUMMARY']);
    expect(plan(occurrences, { summaryEnabled: false }).map((e) => e.kind)).toEqual(['CHORE']);
    expect(plan(occurrences).map((e) => e.kind)).toEqual(['SUMMARY', 'CHORE']);
  });

  it('gives an event a new hash only when its content changes', () => {
    const [a] = plan([occ()]);
    const [same] = plan([occ()]);
    const [renamed] = plan([occ({ chore: chore({ name: 'Hoover' }) })]);
    const [moved] = plan([occ({ date: '2026-10-08' })]);
    expect(same?.hash).toBe(a?.hash);
    expect(renamed?.hash).not.toBe(a?.hash);
    expect(moved?.hash).not.toBe(a?.hash);
  });
});
