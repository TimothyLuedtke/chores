/**
 * A supply's "where": a store's name, or a link. Only http and https become
 * links, so a pasted `javascript:` or `data:` address stays plain text.
 */
export function storeLink(store: string): { href: string; label: string } | null {
  let url: URL;
  try {
    url = new URL(store.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return { href: url.href, label: url.hostname.replace(/^www\./, '') };
}

/** How a "where" reads, and groups: a link by its site, a name as written. */
export function storeLabel(store: string): string {
  return storeLink(store)?.label ?? store.trim();
}
