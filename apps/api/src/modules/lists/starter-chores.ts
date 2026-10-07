import type { StarterChoreDto } from '@chores/shared';

/**
 * The ready-made chores offered to a household with an empty list. Picking
 * one copies it into the household as a normal chore that can then be edited.
 * Areas and tags are matched by name and created when missing.
 */
export const STARTER_CHORES: readonly StarterChoreDto[] = [
  // Kitchen
  { key: 'dishes', name: 'Do the dishes', area: 'Kitchen', tags: [], estimatedMinutes: 15, intervalCount: 1, intervalUnit: 'DAY' },
  { key: 'wipe-counters', name: 'Wipe kitchen counters', area: 'Kitchen', tags: [], estimatedMinutes: 5, intervalCount: 1, intervalUnit: 'DAY' },
  { key: 'take-out-trash', name: 'Take out the trash', area: 'Kitchen', tags: [], estimatedMinutes: 5, intervalCount: 3, intervalUnit: 'DAY' },
  { key: 'take-out-recycling', name: 'Take out the recycling', area: 'Kitchen', tags: [], estimatedMinutes: 5, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'mop-kitchen', name: 'Mop the kitchen floor', area: 'Kitchen', tags: [], estimatedMinutes: 20, intervalCount: 2, intervalUnit: 'WEEK' },
  { key: 'clean-stovetop', name: 'Clean the stovetop', area: 'Kitchen', tags: [], estimatedMinutes: 10, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'clean-fridge', name: 'Clean out the fridge', area: 'Kitchen', tags: [], estimatedMinutes: 30, intervalCount: 1, intervalUnit: 'MONTH' },
  { key: 'clean-oven', name: 'Clean the oven', area: 'Kitchen', tags: [], estimatedMinutes: 45, intervalCount: 3, intervalUnit: 'MONTH' },
  // Bathroom
  { key: 'clean-toilet', name: 'Clean the toilet', area: 'Bathroom', tags: [], estimatedMinutes: 10, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'clean-bathroom-sink', name: 'Clean the bathroom sink and mirror', area: 'Bathroom', tags: [], estimatedMinutes: 10, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'clean-shower', name: 'Clean the shower', area: 'Bathroom', tags: [], estimatedMinutes: 20, intervalCount: 2, intervalUnit: 'WEEK' },
  { key: 'wash-towels', name: 'Wash towels', area: 'Bathroom', tags: ['machine wash'], estimatedMinutes: 10, intervalCount: 1, intervalUnit: 'WEEK' },
  // Bedroom
  { key: 'change-sheets', name: 'Change the sheets', area: 'Bedroom', tags: ['machine wash'], estimatedMinutes: 15, intervalCount: 2, intervalUnit: 'WEEK' },
  { key: 'vacuum-bedroom', name: 'Vacuum the bedroom', area: 'Bedroom', tags: ['vacuum'], estimatedMinutes: 15, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'dust-bedroom', name: 'Dust the bedroom', area: 'Bedroom', tags: ['dust'], estimatedMinutes: 10, intervalCount: 2, intervalUnit: 'WEEK' },
  { key: 'wash-bedding', name: 'Wash duvet and pillows', area: 'Bedroom', tags: ['machine wash'], estimatedMinutes: 15, intervalCount: 6, intervalUnit: 'MONTH' },
  // Living room
  { key: 'vacuum-living-room', name: 'Vacuum the living room', area: 'Living room', tags: ['vacuum'], estimatedMinutes: 20, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'dust-living-room', name: 'Dust the living room', area: 'Living room', tags: ['dust'], estimatedMinutes: 15, intervalCount: 2, intervalUnit: 'WEEK' },
  { key: 'tidy-living-room', name: 'Tidy the living room', area: 'Living room', tags: [], estimatedMinutes: 10, intervalCount: 2, intervalUnit: 'DAY' },
  // Laundry
  { key: 'laundry', name: 'Do a load of laundry', area: 'Laundry', tags: ['machine wash'], estimatedMinutes: 15, intervalCount: 3, intervalUnit: 'DAY' },
  { key: 'fold-laundry', name: 'Fold and put away laundry', area: 'Laundry', tags: [], estimatedMinutes: 20, intervalCount: 3, intervalUnit: 'DAY' },
  { key: 'clean-lint-trap', name: 'Clean the dryer vent and lint trap', area: 'Laundry', tags: ['vacuum'], estimatedMinutes: 15, intervalCount: 3, intervalUnit: 'MONTH' },
  // Whole home
  { key: 'water-plants', name: 'Water the plants', area: 'Whole home', tags: [], estimatedMinutes: 10, intervalCount: 1, intervalUnit: 'WEEK' },
  { key: 'change-air-filter', name: 'Change the furnace filter', area: 'Whole home', tags: [], estimatedMinutes: 10, intervalCount: 3, intervalUnit: 'MONTH' },
  { key: 'test-smoke-alarms', name: 'Test the smoke alarms', area: 'Whole home', tags: [], estimatedMinutes: 10, intervalCount: 6, intervalUnit: 'MONTH' },
  { key: 'wash-windows', name: 'Wash the windows', area: 'Whole home', tags: [], estimatedMinutes: 60, intervalCount: 6, intervalUnit: 'MONTH' },
  { key: 'clean-gutters', name: 'Clean the gutters', area: 'Whole home', tags: [], estimatedMinutes: 90, intervalCount: 1, intervalUnit: 'YEAR' },
];
