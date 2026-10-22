import type { AreaDto, NewListNames, TagDto } from '@chores/shared';
import { api, ApiError } from '@/lib/apiClient';

type List = '/areas' | '/tags';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The id of the area or tag with this name, made first when there is none.
 * Names match whatever their case, so a card's "Dining room" reuses one that
 * an earlier card in the same Save all just made.
 */
async function idFor(list: List, name: string): Promise<string> {
  const find = async () =>
    (await api.get<(AreaDto | TagDto)[]>(list)).find((item) => same(item.name, name));
  const existing = await find();
  if (existing) return existing.id;
  try {
    return (await api.post<AreaDto | TagDto>(list, { name: name.trim() })).id;
  } catch (error) {
    // Someone else made it a moment ago.
    if (error instanceof ApiError && error.status === 409) {
      const made = await find();
      if (made) return made.id;
    }
    throw error;
  }
}

/** Makes the new area and tags a card proposes, and returns their ids. */
export async function makeNewNames(
  names: NewListNames,
): Promise<{ areaId: string | null; tagIds: string[] }> {
  const areaId = names.newAreaName ? await idFor('/areas', names.newAreaName) : null;
  const tagIds: string[] = [];
  for (const name of names.newTagNames ?? []) tagIds.push(await idFor('/tags', name));
  return { areaId, tagIds };
}

export const hasNewNames = (names: NewListNames) =>
  Boolean(names.newAreaName) || (names.newTagNames ?? []).length > 0;

/** Tag ids with the new ones added, each once. */
export const withTags = (ids: string[] | undefined, added: string[]) => [
  ...new Set([...(ids ?? []), ...added]),
];
