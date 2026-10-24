import { minutesBetween, overlaps, rollUp, spanProblem, stopAt } from './time-rules.js';

const at = (time: string) => new Date(`2026-10-24T${time}Z`);

describe('time rules', () => {
  it('counts minutes to a tenth', () => {
    expect(minutesBetween(at('10:00:00'), at('11:30:00'))).toBe(90);
    expect(minutesBetween(at('10:00:00'), at('10:00:20'))).toBe(0.3);
  });

  it('a forgotten timer stops at 12 hours and is marked for review', () => {
    expect(stopAt(at('08:00:00'), at('10:00:00'))).toEqual({
      endedAt: at('10:00:00'),
      needsReview: false,
    });
    expect(stopAt(at('08:00:00'), at('20:00:00'))).toEqual({
      endedAt: at('20:00:00'),
      needsReview: false,
    });
    expect(stopAt(at('08:00:00'), at('23:30:00'))).toEqual({
      endedAt: at('20:00:00'),
      needsReview: true,
    });
  });

  it('checks a span someone entered', () => {
    const now = at('12:00:00');
    expect(spanProblem(at('09:00:00'), at('10:00:00'), now)).toBeNull();
    expect(spanProblem(at('09:00:00'), null, now)).toBeNull();
    expect(spanProblem(at('10:00:00'), at('10:00:00'), now)?.field).toBe('endedAt');
    expect(spanProblem(at('10:00:00'), at('09:00:00'), now)?.field).toBe('endedAt');
    expect(spanProblem(at('13:00:00'), null, now)?.field).toBe('startedAt');
    expect(spanProblem(at('11:00:00'), at('12:30:00'), now)?.field).toBe('endedAt');
    // A device a minute ahead of the server is not refused.
    expect(spanProblem(at('11:00:00'), at('12:01:00'), now)).toBeNull();
    expect(spanProblem(new Date('2026-10-22T11:00:00Z'), at('11:30:00'), now)?.message).toMatch(
      /24 hours/,
    );
  });

  it('spans that only touch do not overlap; a running one runs until now', () => {
    const now = at('12:00:00');
    const morning = { startedAt: at('09:00:00'), endedAt: at('10:00:00') };
    expect(overlaps(morning, { startedAt: at('10:00:00'), endedAt: at('11:00:00') }, now)).toBe(
      false,
    );
    expect(overlaps(morning, { startedAt: at('09:30:00'), endedAt: at('09:45:00') }, now)).toBe(
      true,
    );
    const running = { startedAt: at('11:00:00'), endedAt: null };
    expect(overlaps(running, { startedAt: at('11:30:00'), endedAt: at('11:40:00') }, now)).toBe(
      true,
    );
    expect(overlaps(running, morning, now)).toBe(false);
  });

  it("adds each project's time to every project it is inside, once", () => {
    const tree = [
      { id: 'homelab', parentProjectId: null },
      { id: 'chores', parentProjectId: 'homelab' },
      { id: 'projects', parentProjectId: 'chores' },
      { id: 'garden', parentProjectId: null },
    ];
    const total = rollUp(
      tree,
      new Map([
        ['homelab', 10],
        ['chores', 20],
        ['projects', 30.04],
        ['garden', 5],
      ]),
    );
    expect(Object.fromEntries(total)).toEqual({
      homelab: 60,
      chores: 50,
      projects: 30,
      garden: 5,
    });
  });
});
