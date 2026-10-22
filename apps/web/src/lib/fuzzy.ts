/**
 * Forgiving search for short names, such as chores. Every word typed must be
 * found, in any order, and each can be found three ways, best first:
 *
 * - inside a word: "vac" in "Vacuum", best at the start of a word;
 * - as letters in order: "vclr" in "Vacuum living room";
 * - with a slip of the finger: "vaccum" for "vacuum", "laundy" for "laundry".
 *
 * Case and accents do not matter. A higher score is a better match.
 */

/** A part of the text that matched, as [start, end) offsets, for highlighting. */
export type Range = [number, number];

export interface FuzzyMatch {
  score: number;
  ranges: Range[];
}

/** Lower case, accents removed, one character for one character, so offsets still line up. */
function fold(text: string): string {
  return [...text]
    .map((char) => char.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()[0] ?? char)
    .join('');
}

const words = (folded: string) =>
  [...folded.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ text: m[0], start: m.index ?? 0 }));

/** Edits between two words, counting a swap of neighbouring letters as one. */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_row, i) =>
    Array.from({ length: cols }, (_col, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const row = d[i] as number[];
      const above = d[i - 1] as number[];
      row[j] = Math.min(above[j]! + 1, row[j - 1]! + 1, above[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j]!, (d[i - 2] as number[])[j - 2]! + 1);
      }
    }
  }
  return (d[rows - 1] as number[])[cols - 1]!;
}

/** How many slips a word of this length may have and still match. */
const allowedSlips = (length: number) => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/** One typed word against the text: the best way it is found, or null. */
function matchToken(token: string, folded: string): FuzzyMatch | null {
  // Inside a word, best at a word's start.
  const at = folded.indexOf(token);
  if (at >= 0) {
    const wordStart = at === 0 || !/[\p{L}\p{N}]/u.test(folded[at - 1] ?? '');
    let start = at;
    if (!wordStart) {
      // A later occurrence at a word's start beats an earlier one mid-word.
      const later = words(folded).find((w) => w.text.startsWith(token));
      if (later) start = later.start;
    }
    const atStart = start !== at || wordStart;
    return { score: (atStart ? 10 : 6) + token.length, ranges: [[start, start + token.length]] };
  }

  // A slip of the finger, against a whole word or the start of one being typed.
  const slips = allowedSlips(token.length);
  if (slips > 0) {
    let best: { distance: number; start: number; length: number } | null = null;
    for (const word of words(folded)) {
      for (const candidate of [word.text, word.text.slice(0, token.length)]) {
        const distance = editDistance(token, candidate);
        if (distance <= slips && (!best || distance < best.distance)) {
          best = { distance, start: word.start, length: candidate.length };
        }
      }
    }
    if (best) {
      return {
        score: 5 + token.length - 2 * best.distance,
        ranges: [[best.start, best.start + best.length]],
      };
    }
  }

  // Letters in order, at least two, with few gaps.
  if (token.length >= 2) {
    const ranges: Range[] = [];
    let from = 0;
    for (const char of token) {
      const index = folded.indexOf(char, from);
      if (index < 0) return null;
      const last = ranges.at(-1);
      if (last && last[1] === index) last[1] = index + 1;
      else ranges.push([index, index + 1]);
      from = index + 1;
    }
    const spread = (ranges.at(-1)?.[1] ?? 0) - (ranges[0]?.[0] ?? 0);
    if (spread > token.length * 4) return null;
    return { score: 2 + token.length / ranges.length, ranges };
  }
  return null;
}

/** Matches what was typed against one piece of text, or returns null when any word is missing. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const folded = fold(text);
  let score = 0;
  const ranges: Range[] = [];
  for (const token of tokens) {
    const match = matchToken(token, folded);
    if (!match) return null;
    score += match.score;
    ranges.push(...match.ranges);
  }
  // A name that is nearly all query is a closer match than a long one that contains it.
  score += Math.min(3, (3 * tokens.join('').length) / Math.max(1, folded.length));
  return { score, ranges: mergeRanges(ranges) };
}

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/**
 * Matches against several fields of one thing, each weighted: a match in a
 * chore's name counts for more than one in its notes. Every word typed must
 * be found somewhere, though not all in the same field.
 */
export function fuzzyMatchFields(
  query: string,
  fields: { text: string; weight: number }[],
): { score: number; field: number; ranges: Range[] } | null {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  // The best single field, when one holds every word, keeps its highlights.
  let best: { score: number; field: number; ranges: Range[] } | null = null;
  fields.forEach((field, index) => {
    const match = fuzzyMatch(query, field.text);
    if (match && (!best || match.score * field.weight > best.score)) {
      best = { score: match.score * field.weight, field: index, ranges: match.ranges };
    }
  });
  if (best) return best;
  // Otherwise each word may come from a different field, such as "kitchen floor".
  let score = 0;
  for (const token of tokens) {
    let tokenBest = 0;
    for (const field of fields) {
      const match = matchToken(token, fold(field.text));
      if (match) tokenBest = Math.max(tokenBest, match.score * field.weight);
    }
    if (tokenBest === 0) return null;
    score += tokenBest * 0.9;
  }
  return { score, field: -1, ranges: [] };
}

/** The text most like what was typed, for "Did you mean…?", or null when nothing is close. */
export function closest(query: string, texts: string[]): string | null {
  const pairs = (value: string) => {
    const folded = ` ${fold(value)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()} `;
    const set = new Map<string, number>();
    for (let i = 0; i < folded.length - 1; i++) {
      const pair = folded.slice(i, i + 2);
      set.set(pair, (set.get(pair) ?? 0) + 1);
    }
    return set;
  };
  const wanted = pairs(query);
  const wantedSize = [...wanted.values()].reduce((a, b) => a + b, 0);
  let best: { text: string; similarity: number } | null = null;
  for (const text of texts) {
    const have = pairs(text);
    let shared = 0;
    for (const [pair, count] of wanted) shared += Math.min(count, have.get(pair) ?? 0);
    const size = wantedSize + [...have.values()].reduce((a, b) => a + b, 0);
    const similarity = (2 * shared) / size;
    if (!best || similarity > best.similarity) best = { text, similarity };
  }
  return best && best.similarity >= 0.3 ? best.text : null;
}
