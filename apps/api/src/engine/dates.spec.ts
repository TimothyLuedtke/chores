import {
  addDays,
  addMonths,
  daysInMonth,
  diffDays,
  makeDate,
  nthWeekdayOfMonth,
  weekday,
} from './dates.js';

describe('date arithmetic', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-10-28', 7)).toBe('2026-11-04');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('measures the gap between two dates', () => {
    expect(diffDays('2026-10-12', '2026-10-05')).toBe(7);
    expect(diffDays('2026-10-05', '2026-10-12')).toBe(-7);
    expect(diffDays('2027-01-01', '2026-01-01')).toBe(365);
  });

  it('knows month lengths, including leap years', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('uses the last day of a shorter month', () => {
    expect(makeDate(2026, 2, 31)).toBe('2026-02-28');
    expect(makeDate(2028, 2, 30)).toBe('2028-02-29');
    expect(makeDate(2026, 13, 15)).toBe('2027-01-15');
    expect(makeDate(2026, 0, 15)).toBe('2025-12-15');
  });

  it('adds months without drifting from the anchor day', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28');
    expect(addMonths('2026-03-15', -1)).toBe('2026-02-15');
  });

  it('numbers weekdays from Monday as 1', () => {
    expect(weekday('2026-10-05')).toBe(1); // Monday
    expect(weekday('2026-10-08')).toBe(4); // Thursday
    expect(weekday('2026-10-11')).toBe(7); // Sunday
  });

  it('finds the Nth weekday of a month', () => {
    expect(nthWeekdayOfMonth(2026, 11, 1, 6)).toBe('2026-11-07'); // first Saturday
    expect(nthWeekdayOfMonth(2026, 12, 1, 6)).toBe('2026-12-05');
    expect(nthWeekdayOfMonth(2026, 10, 2, 1)).toBe('2026-10-12'); // second Monday
    expect(nthWeekdayOfMonth(2026, 10, 4, 5)).toBe('2026-10-23'); // fourth Friday
    expect(nthWeekdayOfMonth(2026, 10, -1, 5)).toBe('2026-10-30'); // last Friday
    expect(nthWeekdayOfMonth(2026, 2, -1, 6)).toBe('2026-02-28'); // last Saturday
  });
});
