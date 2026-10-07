import { DEFAULT_AREAS, DEFAULT_CADENCE_PRESETS, DEFAULT_TAGS } from '@chores/shared';
import type { Db } from '../../prisma/prisma.service.js';

/**
 * Creates a household with the areas, tags, and interval presets every new
 * household starts with.
 */
export async function createHouseholdWithDefaults(
  db: Db,
  input: { name: string; timezone: string },
): Promise<{ id: string; name: string; timezone: string }> {
  const household = await db.household.create({
    data: { name: input.name, timezone: input.timezone },
  });
  await db.area.createMany({
    data: DEFAULT_AREAS.map((name, sortOrder) => ({ householdId: household.id, name, sortOrder })),
  });
  await db.tag.createMany({
    data: DEFAULT_TAGS.map((name) => ({ householdId: household.id, name })),
  });
  await db.cadencePreset.createMany({
    data: DEFAULT_CADENCE_PRESETS.map((preset) => ({ householdId: household.id, ...preset })),
  });
  return household;
}
