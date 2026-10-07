import { todayInZone } from './zone';

describe('todayInZone', () => {
  it('gives the date where the household is, which need not be the date here', () => {
    // 03:30 UTC on October 8 is still the evening of October 7 in Chicago.
    const moment = new Date('2026-10-08T03:30:00Z');
    expect(todayInZone('America/Chicago', moment)).toBe('2026-10-07');
    expect(todayInZone('UTC', moment)).toBe('2026-10-08');
    expect(todayInZone('Asia/Tokyo', moment)).toBe('2026-10-08');
    expect(todayInZone('Pacific/Kiritimati', new Date('2026-10-07T11:00:00Z'))).toBe('2026-10-08');
  });

  it('gives nothing for a zone it does not know, so nothing is assumed', () => {
    expect(todayInZone('Mars/Olympus_Mons')).toBeNull();
  });
});
