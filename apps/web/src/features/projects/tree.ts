import type { ProjectDto, ProjectStatus } from '@chores/shared';
import { formatMinutes } from '@/lib/describe';

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  PLANNED: 'Planned',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
};

export interface Branch {
  project: ProjectDto;
  /** 0 for a project shown at the top, 1 for one inside it, and so on. */
  depth: number;
}

const byName = (a: ProjectDto, b: ProjectDto) =>
  a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/**
 * Projects in tree order, each followed by the projects inside it. A project
 * whose parent is not in the list is shown at the top.
 */
export function projectTree(projects: readonly ProjectDto[]): Branch[] {
  const ids = new Set(projects.map((p) => p.id));
  const children = new Map<string, ProjectDto[]>();
  const tops: ProjectDto[] = [];
  for (const project of projects) {
    if (project.parentProjectId && ids.has(project.parentProjectId)) {
      children.set(project.parentProjectId, [
        ...(children.get(project.parentProjectId) ?? []),
        project,
      ]);
    } else {
      tops.push(project);
    }
  }
  const out: Branch[] = [];
  const seen = new Set<string>();
  const walk = (project: ProjectDto, depth: number) => {
    if (seen.has(project.id)) return;
    seen.add(project.id);
    out.push({ project, depth });
    for (const child of [...(children.get(project.id) ?? [])].sort(byName)) walk(child, depth + 1);
  };
  for (const top of [...tops].sort(byName)) walk(top, 0);
  return out;
}

/** The projects a project is inside, from the top down. */
export function ancestorsOf(projects: readonly ProjectDto[], id: string): ProjectDto[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const out: ProjectDto[] = [];
  const seen = new Set<string>([id]);
  let parentId = byId.get(id)?.parentProjectId ?? null;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    out.unshift(parent);
    parentId = parent.parentProjectId;
  }
  return out;
}

/** A project and everything inside it, which cannot be chosen as its parent. */
export function selfAndParts(projects: readonly ProjectDto[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const project of projects) {
      if (project.parentProjectId && out.has(project.parentProjectId) && !out.has(project.id)) {
        out.add(project.id);
        grew = true;
      }
    }
  }
  return out;
}

/** "2 hr 10 min of 6 hr planned", "45 min", "6 hr planned", or null when there is neither. */
export function timeSummary(tracked: number, planned: number | null): string | null {
  if (tracked > 0 && planned)
    return `${formatMinutes(tracked)} of ${formatMinutes(planned)} planned`;
  if (tracked > 0) return formatMinutes(tracked);
  if (planned) return `${formatMinutes(planned)} planned`;
  return null;
}
