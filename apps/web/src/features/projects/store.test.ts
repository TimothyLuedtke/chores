import { storeLabel, storeLink } from './store';

describe("a supply's where", () => {
  it('turns web addresses into links named by their site', () => {
    expect(storeLink('https://www.homedepot.com/p/paint/123')).toEqual({
      href: 'https://www.homedepot.com/p/paint/123',
      label: 'homedepot.com',
    });
    expect(storeLabel(' http://example.com ')).toBe('example.com');
  });

  it('leaves names and anything but http and https as text', () => {
    expect(storeLink('Home Depot')).toBeNull();
    expect(storeLabel('Home Depot ')).toBe('Home Depot');
    expect(storeLink('javascript:alert(1)')).toBeNull();
    expect(storeLink('data:text/html,hi')).toBeNull();
    expect(storeLabel('javascript:alert(1)')).toBe('javascript:alert(1)');
  });
});
