import type { ChoreDto } from '@chores/shared';
import { fuzzyMatchFields, type Range } from '@/lib/fuzzy';
import type { HouseholdLists } from '@/lib/data';

export interface ChoreHit {
  chore: ChoreDto;
  score: number;
  /** The parts of the name that matched, when the name did. */
  ranges: Range[];
}

/**
 * The chores that match a search, best first. A chore is found by its name
 * above all, then its area and tags, then its notes.
 */
export function searchChores(chores: ChoreDto[], query: string, lists: HouseholdLists): ChoreHit[] {
  const hits: ChoreHit[] = [];
  for (const chore of chores) {
    const match = fuzzyMatchFields(query, [
      { text: chore.name, weight: 1 },
      { text: lists.areaName(chore.areaId) ?? '', weight: 0.6 },
      { text: chore.tagIds.map((id) => lists.tagName(id) ?? '').join(' '), weight: 0.6 },
      { text: chore.notes ?? '', weight: 0.4 },
    ]);
    if (match)
      hits.push({ chore, score: match.score, ranges: match.field === 0 ? match.ranges : [] });
  }
  return hits.sort((a, b) => b.score - a.score || a.chore.name.localeCompare(b.chore.name));
}

const RECENT_KEY = 'chores.recent-searches';
const MAX_RECENT = 5;

/** Searches this person made on this device, newest first. A convenience only. */
export function recentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberSearch(query: string): void {
  const text = query.trim();
  if (!text) return;
  try {
    const rest = recentSearches().filter((s) => s.toLowerCase() !== text.toLowerCase());
    localStorage.setItem(RECENT_KEY, JSON.stringify([text, ...rest].slice(0, MAX_RECENT)));
  } catch {
    // Storage can be blocked; the search still works, it is just not remembered.
  }
}
