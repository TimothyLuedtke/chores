import type { ProjectDto } from '@chores/shared';
import { ancestorsOf, projectTree, selfAndParts, timeSummary } from './tree';

function project(id: string, name: string, parentProjectId: string | null = null): ProjectDto {
  return {
    id,
    name,
    status: 'IN_PROGRESS',
    areaId: null,
    tagIds: [],
    memberIds: [],
    parentProjectId,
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
  };
}

const PROJECTS = [
  project('chores', 'Build the Chores app', 'homelab'),
  project('garden', 'Garden'),
  project('homelab', 'Set up the homelab'),
  project('projects', 'Add Projects', 'chores'),
  project('backups', 'Backups', 'homelab'),
];

describe('project tree', () => {
  it('lists each project after the one it is inside, by name', () => {
    expect(projectTree(PROJECTS).map((b) => `${b.depth}:${b.project.id}`)).toEqual([
      '0:garden',
      '0:homelab',
      '1:backups',
      '1:chores',
      '2:projects',
    ]);
  });

  it('shows a project at the top when its parent is not in the list', () => {
    const without = PROJECTS.filter((p) => p.id !== 'homelab');
    expect(projectTree(without).map((b) => `${b.depth}:${b.project.id}`)).toEqual([
      '0:backups',
      '0:chores',
      '1:projects',
      '0:garden',
    ]);
  });

  it('knows what a project is inside, and what cannot be its parent', () => {
    expect(ancestorsOf(PROJECTS, 'projects').map((p) => p.id)).toEqual(['homelab', 'chores']);
    expect(ancestorsOf(PROJECTS, 'garden')).toEqual([]);
    expect([...selfAndParts(PROJECTS, 'homelab')].sort()).toEqual([
      'backups',
      'chores',
      'homelab',
      'projects',
    ]);
  });

  it('sums up time in a few words', () => {
    expect(timeSummary(0, null)).toBeNull();
    expect(timeSummary(45, null)).toBe('45 min');
    expect(timeSummary(0, 360)).toBe('6 hr planned');
    expect(timeSummary(130, 360)).toBe('2 hr 10 min of 6 hr planned');
  });
});
