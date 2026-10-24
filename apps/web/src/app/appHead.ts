import { useEffect } from 'react';
import { useLocation } from 'react-router';

/**
 * Chores and Projects are one web app at one address, installable as two:
 * everything under /projects/ is Projects. The page's manifest, icons, and
 * title follow the address, so adding a Projects screen to a home screen
 * installs Projects, with its own icon, opening at /projects/.
 */
export type AppName = 'Chores' | 'Projects';

export function appFor(pathname: string): AppName {
  return pathname === '/projects' || pathname.startsWith('/projects/') ? 'Projects' : 'Chores';
}

export function useApp(): AppName {
  return appFor(useLocation().pathname);
}

const HEADS: Record<
  AppName,
  { manifest: string; icon: string; appleIcon: string; description: string }
> = {
  Chores: {
    manifest: '/manifest.webmanifest',
    icon: '/icon.svg',
    appleIcon: '/apple-touch-icon.png',
    description: 'Household chores, shared fairly.',
  },
  Projects: {
    manifest: '/projects.webmanifest',
    icon: '/projects-icon.svg',
    appleIcon: '/projects-apple-touch-icon.png',
    description: 'One-off projects: their steps, supplies, notes, and the time they take.',
  },
};

function setLink(rel: string, href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.append(link);
  }
  if (link.getAttribute('href') !== href) link.href = href;
}

function setMeta(name: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.append(meta);
  }
  meta.content = content;
}

/** Points the page's manifest, icons, and app title at the app being shown. */
export function applyAppHead(app: AppName): void {
  const head = HEADS[app];
  // In development the plugin adds no manifest; only Projects needs one there.
  if (app === 'Projects' || document.head.querySelector('link[rel="manifest"]')) {
    setLink('manifest', head.manifest);
  }
  setLink('icon', head.icon);
  setLink('apple-touch-icon', head.appleIcon);
  setMeta('apple-mobile-web-app-title', app);
  setMeta('description', head.description);
}

/** Keeps the page's head in step with the app the address belongs to. */
export function useAppHead(): AppName {
  const app = useApp();
  useEffect(() => applyAppHead(app), [app]);
  return app;
}
