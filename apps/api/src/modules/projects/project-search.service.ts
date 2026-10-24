import { Injectable } from '@nestjs/common';
import type { ProjectSearchHitDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { matchesAll, searchWords, snippet } from './search-rules.js';

/** Each kind of record returns at most this many hits. */
const PER_KIND = 50;

const PROJECT_FACTS = { id: true, name: true, archivedAt: true, isTemplate: true } as const;
type ProjectFacts = { id: string; name: string; archivedAt: Date | null; isTemplate: boolean };

/**
 * Search inside projects: their names and notes, their steps' names and
 * notes, their supplies' names, where to get them, and notes, and their log.
 * Every word must appear in the same field, in any case. Archived projects
 * and templates are included and marked. The database narrows the rows; the
 * exact check, and which field matched, are worked out here.
 */
@Injectable()
export class ProjectSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(auth: AuthContext, q: string): Promise<ProjectSearchHitDto[]> {
    const words = searchWords(q);
    if (words.length === 0) return [];
    const has = (word: string) => ({ contains: word, mode: 'insensitive' as const });
    const every = <F extends string>(field: F) => ({
      AND: words.map((word) => ({ [field]: has(word) }) as Record<F, ReturnType<typeof has>>),
    });
    const inHousehold = { householdId: auth.householdId };

    const [projects, steps, supplies, notes] = await Promise.all([
      this.prisma.project.findMany({
        where: { ...inHousehold, OR: [every('name'), every('notes')] },
        select: { ...PROJECT_FACTS, notes: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: PER_KIND,
      }),
      this.prisma.projectStep.findMany({
        where: { project: inHousehold, OR: [every('name'), every('notes')] },
        include: { project: { select: PROJECT_FACTS } },
        orderBy: [{ project: { name: 'asc' } }, { position: 'asc' }],
        take: PER_KIND,
      }),
      this.prisma.projectSupply.findMany({
        where: { project: inHousehold, OR: [every('name'), every('store'), every('notes')] },
        include: { project: { select: PROJECT_FACTS } },
        orderBy: [{ project: { name: 'asc' } }, { position: 'asc' }],
        take: PER_KIND,
      }),
      this.prisma.projectNote.findMany({
        where: { project: inHousehold, ...every('text') },
        include: { project: { select: PROJECT_FACTS } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PER_KIND,
      }),
    ]);

    const hits: ProjectSearchHitDto[] = [];
    const add = (
      kind: ProjectSearchHitDto['kind'],
      id: string,
      project: ProjectFacts,
      fields: [ProjectSearchHitDto['field'], string | null][],
      title: string | null,
      createdAt: Date | null = null,
    ) => {
      // One hit per record, for the first field that has every word.
      const found = fields.find(([, text]) => matchesAll(text, words));
      if (!found) return;
      const [field, text] = found;
      hits.push({
        kind,
        id,
        projectId: project.id,
        projectName: project.name,
        projectArchived: project.archivedAt !== null,
        projectTemplate: project.isTemplate,
        field,
        title,
        createdAt: createdAt?.toISOString() ?? null,
        snippet: snippet(text ?? '', words),
      });
    };
    for (const p of projects) {
      add(
        'project',
        p.id,
        p,
        [
          ['name', p.name],
          ['notes', p.notes],
        ],
        null,
      );
    }
    for (const s of steps) {
      add(
        'step',
        s.id,
        s.project,
        [
          ['name', s.name],
          ['notes', s.notes],
        ],
        s.name,
      );
    }
    for (const s of supplies) {
      add(
        'supply',
        s.id,
        s.project,
        [
          ['name', s.name],
          ['store', s.store],
          ['notes', s.notes],
        ],
        s.name,
      );
    }
    for (const n of notes) {
      add('note', n.id, n.project, [['text', n.text]], null, n.createdAt);
    }
    return hits;
  }
}
