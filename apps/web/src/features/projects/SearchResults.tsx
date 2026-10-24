import { Link } from 'react-router';
import type { ProjectSearchHitDto } from '@chores/shared';
import { useSession } from '@/lib/data';
import { formatDay } from '@/lib/dates';
import { Highlighted } from '@/components/Highlighted';
import { Section } from '@/components/Page';
import { useProjectSearch } from './api';
import { hitLink, searchWords, wordRanges } from './search';

const KIND_LABELS: Record<ProjectSearchHitDto['kind'], string> = {
  project: 'Notes',
  step: 'Step',
  supply: 'Supply',
  note: 'Log',
};

function HitRow({ hit, words }: { hit: ProjectSearchHitDto; words: string[] }) {
  const { today } = useSession();
  const heading =
    hit.kind === 'note' && hit.createdAt
      ? `Log, ${formatDay(hit.createdAt.slice(0, 10), today)}`
      : hit.title
        ? `${KIND_LABELS[hit.kind]}: ${hit.title}`
        : KIND_LABELS[hit.kind];
  // A name that matched is the heading itself; anything else shows its text.
  const showSnippet = !(hit.field === 'name' && hit.kind !== 'project');
  return (
    <li className="border-b border-line">
      <Link to={hitLink(hit)} className="block rounded-md px-2 py-2.5 hover:bg-sunken">
        <span className="block text-sm font-semibold text-ink-soft">
          {hit.field === 'name' && hit.title ? (
            <>
              {KIND_LABELS[hit.kind]}:{' '}
              <Highlighted text={hit.title} ranges={wordRanges(hit.title, words)} />
            </>
          ) : (
            heading
          )}
          {hit.field === 'store' ? ' · where to get it' : ''}
        </span>
        {showSnippet ? (
          <span className="block">
            <Highlighted text={hit.snippet} ranges={wordRanges(hit.snippet, words)} />
          </span>
        ) : null}
        <span className="block text-sm text-ink-faint">
          {hit.projectName}
          {hit.projectTemplate ? ' · Template' : ''}
          {hit.projectArchived ? ' · Archived' : ''}
        </span>
      </Link>
    </li>
  );
}

/**
 * What a search found inside projects: steps, supplies, notes, and the log.
 * A project's name is left to the list of matching projects above it.
 */
export function SearchResults({ q, nameMatches }: { q: string; nameMatches: number }) {
  const search = useProjectSearch(q);
  const words = searchWords(q);
  const hits = (search.data ?? []).filter(
    (hit) => !(hit.kind === 'project' && hit.field === 'name'),
  );

  if (q.trim().length < 2) {
    return nameMatches === 0 && q.trim() ? (
      <p className="py-4 text-ink-soft">No project matches “{q}”.</p>
    ) : null;
  }
  if (search.isPending) {
    return (
      <p role="status" className="py-4 text-sm text-ink-soft">
        Looking inside projects…
      </p>
    );
  }
  if (search.isError) {
    return <p className="py-4 text-ink-soft">Could not search inside projects just now.</p>;
  }
  if (hits.length === 0) {
    return nameMatches === 0 ? <p className="py-4 text-ink-soft">Nothing matches “{q}”.</p> : null;
  }
  return (
    <Section
      title="Found inside"
      className="mt-6"
      aside={<span className="tabular">{hits.length}</span>}
    >
      <ul aria-label="Found inside projects">
        {hits.map((hit) => (
          <HitRow key={`${hit.kind}-${hit.id}`} hit={hit} words={words} />
        ))}
      </ul>
    </Section>
  );
}
