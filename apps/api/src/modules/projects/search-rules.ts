/** Searches are kept short: a few words, each matched on its own. */
export const SEARCH_MAX_WORDS = 6;

/** The words of a search: split on spaces, duplicates dropped, at most a few. */
export function searchWords(q: string): string[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, SEARCH_MAX_WORDS);
}

/** True when every word appears in the text, in any case. */
export function matchesAll(text: string | null | undefined, words: string[]): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/**
 * The text around its first match, on one line: up to `width` characters,
 * with an ellipsis where it was cut, so a long note reads as a short line.
 */
export function snippet(text: string, words: string[], width = 140): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= width) return line;
  const lower = line.toLowerCase();
  const first = Math.min(
    ...words.map((word) => {
      const at = lower.indexOf(word);
      return at === -1 ? Number.POSITIVE_INFINITY : at;
    }),
  );
  const at = Number.isFinite(first) ? first : 0;
  // Start a little before the match, at a word boundary when there is one.
  let start = Math.max(0, at - Math.floor(width / 3));
  if (start > 0) {
    const space = line.indexOf(' ', start);
    if (space !== -1 && space < at) start = space + 1;
  }
  const end = Math.min(line.length, start + width);
  return `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${end < line.length ? '…' : ''}`;
}
