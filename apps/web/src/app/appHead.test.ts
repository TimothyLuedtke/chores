import { appForHost, applyAppHead } from './appHead';

describe('app head', () => {
  it('an address starting with projects. is Projects', () => {
    expect(appForHost('projects.lab.technica.systems')).toBe('Projects');
    expect(appForHost('projects.localhost')).toBe('Projects');
    expect(appForHost('chores.lab.technica.systems')).toBe('Chores');
    expect(appForHost('localhost')).toBe('Chores');
    expect(appForHost('myprojects.example.com')).toBe('Chores');
  });

  it('points the manifest, icons, and app title at the app shown', () => {
    document.head.innerHTML =
      '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png">';
    applyAppHead('Projects');
    const href = (rel: string) =>
      document.head.querySelector(`link[rel="${rel}"]`)?.getAttribute('href');
    expect(href('manifest')).toBe('/projects.webmanifest');
    expect(href('apple-touch-icon')).toBe('/projects-apple-touch-icon.png');
    expect(href('icon')).toBe('/projects-icon.svg');
    expect(
      document.head
        .querySelector('meta[name="apple-mobile-web-app-title"]')
        ?.getAttribute('content'),
    ).toBe('Projects');

    applyAppHead('Chores');
    expect(href('manifest')).toBe('/manifest.webmanifest');
    expect(href('apple-touch-icon')).toBe('/apple-touch-icon.png');
  });
});
