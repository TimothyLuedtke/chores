import {
  addDays,
  addMonths,
  agoLabel,
  diffDays,
  dueLabel,
  eachDay,
  endOfMonth,
  isoWeekday,
  startOfMonth,
  startOfWeek,
} from './dates';

describe('date arithmetic', () => {
  it('adds days across a month, a year, and a daylight-saving change', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    // US clocks go back on November 1, 2026. A calendar date must not notice.
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-07', -7)).toBe('2026-09-30');
  });

  it('adds months, using the last day when the month is shorter', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-10-15', 3)).toBe('2027-01-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('counts whole days between two dates', () => {
    expect(diffDays('2026-10-07', '2026-10-07')).toBe(0);
    expect(diffDays('2026-10-07', '2026-10-14')).toBe(7);
    expect(diffDays('2026-10-07', '2026-10-01')).toBe(-6);
    expect(diffDays('2026-10-25', '2026-11-08')).toBe(14);
  });

  it('knows the day of the week, Monday first', () => {
    expect(isoWeekday('2026-10-05')).toBe(1);
    expect(isoWeekday('2026-10-07')).toBe(3);
    expect(isoWeekday('2026-10-11')).toBe(7);
  });

  it('finds the start of a week for either convention', () => {
    // October 7, 2026 is a Wednesday.
    expect(startOfWeek('2026-10-07', 1)).toBe('2026-10-05');
    expect(startOfWeek('2026-10-07', 7)).toBe('2026-10-04');
    expect(startOfWeek('2026-10-04', 7)).toBe('2026-10-04');
    expect(startOfWeek('2026-10-04', 1)).toBe('2026-09-28');
  });

  it('finds the ends of a month', () => {
    expect(startOfMonth('2026-10-07')).toBe('2026-10-01');
    expect(endOfMonth('2026-10-07')).toBe('2026-10-31');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
  });

  it('lists every day in a range, both ends included', () => {
    expect(eachDay('2026-10-30', '2026-11-02')).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
    expect(eachDay('2026-10-07', '2026-10-07')).toEqual(['2026-10-07']);
  });
});

describe('labels', () => {
  const today = '2026-10-07';

  it('describes a due date relative to today', () => {
    expect(dueLabel('2026-10-07', today)).toBe('Today');
    expect(dueLabel('2026-10-08', today)).toBe('Tomorrow');
    expect(dueLabel('2026-10-06', today)).toBe('1 day late');
    expect(dueLabel('2026-10-01', today)).toBe('6 days late');
    expect(dueLabel('2026-10-10', today)).toBe('Saturday');
    expect(dueLabel('2026-10-21', today)).toBe('Oct 21');
    expect(dueLabel('2027-01-05', today)).toBe('Jan 5, 2027');
  });

  it('describes a past date relative to today', () => {
    expect(agoLabel('2026-10-07', today)).toBe('Today');
    expect(agoLabel('2026-10-06', today)).toBe('Yesterday');
    expect(agoLabel('2026-10-04', today)).toBe('3 days ago');
    expect(agoLabel('2026-09-20', today)).toBe('Sep 20');
  });
});
