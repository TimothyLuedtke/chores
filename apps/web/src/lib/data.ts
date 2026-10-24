import { createContext, useCallback, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  AreaDto,
  AwayPeriodDto,
  CadencePresetDto,
  MeDto,
  MemberDto,
  ProjectDto,
  TagDto,
} from '@chores/shared';
import { ApiError, api } from './apiClient';
import { qk } from './queryKeys';

/** Who is signed in. Null when nobody is. */
export function useMeQuery() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async (): Promise<MeDto | null> => {
      try {
        return await api.get<MeDto>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

export const SessionContext = createContext<MeDto | null>(null);

/** The signed-in person, their household, and today's date there. */
export function useSession(): MeDto {
  const me = useContext(SessionContext);
  if (!me) throw new Error('useSession must be used on a signed-in screen');
  return me;
}

export function useIsAdmin(): boolean {
  return useSession().member.role === 'ADMIN';
}

/** Lists that change rarely are kept for a while. A live event still refreshes them at once. */
const SLOW = 5 * 60_000;

export function useMembers() {
  return useQuery({
    queryKey: qk.members,
    queryFn: () => api.get<MemberDto[]>('/members'),
    staleTime: SLOW,
  });
}

export function useAreas() {
  return useQuery({
    queryKey: qk.areas,
    queryFn: () => api.get<AreaDto[]>('/areas'),
    staleTime: SLOW,
  });
}

export function useTags() {
  return useQuery({
    queryKey: qk.tags,
    queryFn: () => api.get<TagDto[]>('/tags'),
    staleTime: SLOW,
  });
}

export function usePresets() {
  return useQuery({
    queryKey: qk.presets,
    queryFn: () => api.get<CadencePresetDto[]>('/cadence-presets'),
    staleTime: SLOW,
  });
}

export function useProjects() {
  return useQuery({
    queryKey: qk.projects,
    queryFn: () => api.get<ProjectDto[]>('/projects'),
    staleTime: SLOW,
  });
}

export function useAwayPeriods() {
  return useQuery({
    queryKey: qk.away,
    queryFn: () => api.get<AwayPeriodDto[]>('/away-periods'),
    staleTime: SLOW,
  });
}

const NO_MEMBERS: MemberDto[] = [];
const NO_AREAS: AreaDto[] = [];
const NO_TAGS: TagDto[] = [];
const NO_PROJECTS: ProjectDto[] = [];

/**
 * The household's people and lists, for screens that show chores. Each is an
 * empty list until it loads, so a row can render at once and fill in.
 */
export function useHouseholdLists() {
  const members = useMembers().data ?? NO_MEMBERS;
  const areas = useAreas().data ?? NO_AREAS;
  const tags = useTags().data ?? NO_TAGS;
  const projects = useProjects().data ?? NO_PROJECTS;

  const nameOf = useCallback(
    (memberId: string) => members.find((m) => m.id === memberId)?.displayName ?? 'Someone',
    [members],
  );
  const areaName = useCallback(
    (areaId: string | null) => (areaId ? (areas.find((a) => a.id === areaId)?.name ?? null) : null),
    [areas],
  );
  const tagName = useCallback(
    (tagId: string) => tags.find((t) => t.id === tagId)?.name ?? null,
    [tags],
  );
  const projectName = useCallback(
    (projectId: string | null) =>
      projectId ? (projects.find((p) => p.id === projectId)?.name ?? null) : null,
    [projects],
  );

  return {
    members,
    /** Members who can be given chores. */
    activeMembers: members.filter((m) => m.isActive),
    areas,
    tags,
    /** Every project, templates included: for looking up names and trees. */
    projects,
    /** Projects that are work, not templates: what time, chores, and reports pick from. */
    workProjects: projects.filter((p) => !p.isTemplate),
    activeProjects: projects.filter((p) => !p.archivedAt && !p.isTemplate),
    nameOf,
    areaName,
    tagName,
    projectName,
  };
}

export type HouseholdLists = ReturnType<typeof useHouseholdLists>;
