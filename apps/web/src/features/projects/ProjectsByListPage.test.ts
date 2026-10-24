import type { ProjectDto } from '@chores/shared';
import { groupProjects } from './ProjectsByListPage';

function project(id: string, overrides: Partial<ProjectDto> = {}): ProjectDto {
  return {
    id,
    name: id,
    status: 'IN_PROGRESS',
    areaId: null,
    tagIds: [],
    memberIds: [],
    parentProjectId: null,
    parentStepId: null,
    startedOn: null,
    finishedOn: null,
    targetOn: null,
    archivedAt: null,
    isTemplate: false,
    createdAt: '2026-10-01T00:00:00.000Z',
    stepCount: 0,
    stepsDone: 0,
    plannedMinutes: null,
    trackedMinutes: 0,
    totalTrackedMinutes: 0,
    ...overrides,
  };
}

const AREAS = [
  { id: 'garage', name: 'Garage' },
  { id: 'hall', name: 'Hall' },
  { id: 'attic', name: 'Attic' },
];
const TAGS = [
  { id: 'paint', name: 'paint' },
  { id: 'wood', name: 'wood' },
];

const PROJECTS = [
  project('Shelves', { areaId: 'garage', tagIds: ['wood'], status: 'PLANNED' }),
  project('Workbench', { areaId: 'garage', tagIds: ['wood', 'paint'] }),
  project('Paint the hall', { areaId: 'hall', tagIds: ['paint'], status: 'DONE' }),
  project('Tidy up'),
  project('Old', { areaId: 'garage', archivedAt: '2026-10-02T00:00:00.000Z' }),
  project('Template', { areaId: 'garage', isTemplate: true }),
];

const shape = (groups: ReturnType<typeof groupProjects>) =>
  groups.map((g) => [g.name, g.projects.map((p) => p.name), g.done]);

describe('projects by area and by tag', () => {
  it('lists every area in order, under way first, then those with none', () => {
    expect(shape(groupProjects(PROJECTS, AREAS, 'area', 'No area'))).toEqual([
      ['Garage', ['Workbench', 'Shelves'], 0],
      ['Hall', [], 1],
      ['Attic', [], 0],
      ['No area', ['Tidy up'], 0],
    ]);
  });

  it('puts a project under each of its tags', () => {
    expect(shape(groupProjects(PROJECTS, TAGS, 'tag', 'No tag'))).toEqual([
      ['paint', ['Workbench'], 1],
      ['wood', ['Workbench', 'Shelves'], 0],
      ['No tag', ['Tidy up'], 0],
    ]);
  });

  it('leaves out the none group when every project has one', () => {
    const tagged = PROJECTS.filter((p) => p.tagIds.length > 0);
    expect(groupProjects(tagged, TAGS, 'tag', 'No tag').map((g) => g.name)).toEqual([
      'paint',
      'wood',
    ]);
  });
});
