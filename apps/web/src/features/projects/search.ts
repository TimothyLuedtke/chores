import type { ProjectSearchHitDto } from '@chores/shared';
import type { Range } from '@/lib/fuzzy';

/** The words of a search, as the server splits them: lower case, once each. */
export function searchWords(q: string): string[] {
  return [...new Set(q.trim().toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 6);
}

/** Where each word appears in the text, merged where they touch, for marking. */
export function wordRanges(text: string, words: string[]): Range[] {
  const lower = text.toLowerCase();
  const found: Range[] = [];
  for (const word of words) {
    let at = lower.indexOf(word);
    while (at !== -1) {
      found.push([at, at + word.length]);
      at = lower.indexOf(word, at + word.length);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const range of found) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

/** Where a hit opens: its project, at the step, supply, log entry, or notes. */
export function hitLink(hit: ProjectSearchHitDto): string {
  const anchor =
    hit.kind === 'project' ? (hit.field === 'notes' ? '#notes' : '') : `#${hit.kind}-${hit.id}`;
  return `/${hit.projectId}${anchor}`;
}
