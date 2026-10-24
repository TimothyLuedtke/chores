import { elapsedMs, formatClock, zonedInstant, zonedParts } from './time';

describe('project time helpers', () => {
  it('reads like a stopwatch', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(4 * 60_000 + 7_000)).toBe('4:07');
    expect(formatClock(3_600_000 + 4 * 60_000 + 7_999)).toBe('1:04:07');
    expect(formatClock(13 * 3_600_000)).toBe('13:00:00');
  });

  it('counts on the server clock, not this device’s', () => {
    const started = '2026-10-24T15:00:00.000Z';
    const deviceNow = Date.parse('2026-10-24T15:09:00.000Z');
    // The device is a minute behind the server.
    expect(elapsedMs(started, 60_000, deviceNow)).toBe(10 * 60_000);
    // A device far ahead never shows less than nothing.
    expect(elapsedMs(started, -3_600_000, deviceNow)).toBe(0);
  });

  it('turns household-local dates and times into moments and back', () => {
    expect(zonedInstant('2026-10-24', '13:30', 'America/Chicago')).toBe('2026-10-24T18:30:00.000Z');
    expect(zonedInstant('2026-12-01', '09:00', 'America/Chicago')).toBe('2026-12-01T15:00:00.000Z');
    expect(zonedParts('2026-10-25T03:15:00Z', 'America/Chicago')).toEqual({
      date: '2026-10-24',
      time: '22:15',
    });
    expect(zonedParts('2026-10-24T23:30:00Z', 'Europe/London')).toEqual({
      date: '2026-10-25',
      time: '00:30',
    });
  });

  it('handles the night the clocks go back', () => {
    // US clocks go back at 2 a.m. on November 1, 2026; 1:30 happens twice and either is fine.
    const instant = zonedInstant('2026-11-01', '01:30', 'America/Chicago');
    expect(zonedParts(instant, 'America/Chicago')).toEqual({ date: '2026-11-01', time: '01:30' });
    expect(zonedInstant('2026-11-01', '03:00', 'America/Chicago')).toBe('2026-11-01T09:00:00.000Z');
  });
});
