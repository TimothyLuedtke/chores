import { readTrail, recordError, recordTitle, recordVisit } from './trail';

describe('the trail kept for problem reports', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('records each screen once, with its title, even when the title comes first', () => {
    recordVisit('/');
    recordTitle('Wednesday, October 7');
    recordVisit('/');
    window.history.replaceState(null, '', '/chores/c1');
    // The new page's heading can show before the visit is recorded.
    recordTitle('Take out the bins');
    recordVisit('/chores/c1');
    expect(readTrail().visits.map(({ path, title }) => ({ path, title }))).toEqual([
      { path: '/', title: 'Wednesday, October 7' },
      { path: '/chores/c1', title: 'Take out the bins' },
    ]);
  });

  it('records each error once on a screen, and keeps the last ten of each', () => {
    recordError('That was already checked off.');
    recordError('That was already checked off.');
    expect(readTrail().errors).toHaveLength(1);
    for (let i = 0; i < 12; i++) {
      recordError(`Error ${i}`);
      recordVisit(`/page-${i}`);
    }
    expect(readTrail().errors).toHaveLength(10);
    expect(readTrail().errors.at(-1)?.message).toBe('Error 11');
    expect(readTrail().visits).toHaveLength(10);
  });

  it('lasts for the tab: it survives a reload, from session storage', () => {
    recordError('Lost connection');
    expect(JSON.parse(sessionStorage.getItem('chores.trail') ?? '{}').errors).toHaveLength(1);
  });
});
