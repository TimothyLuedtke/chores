import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { TagViewDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { formatMinutes } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { Segmented } from '@/components/Choice';
import { EmptyState, Loaded, Page, PageHeader, Section } from '@/components/Page';
import { ChoreList } from '@/features/chores/ChoreList';

const WINDOWS = [
  { value: '0', label: 'Due now' },
  { value: '7', label: 'Next 7 days' },
  { value: '30', label: 'Next 30 days' },
] as const;

type WindowValue = (typeof WINDOWS)[number]['value'];

/**
 * Chores grouped by tag, so the ones that go together can be done in one go:
 * everything that needs the vacuum, say, while it is out.
 */
export function TagsPage() {
  const { today } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('days');
  const days: WindowValue = raw === '0' || raw === '30' ? raw : '7';
  const tags = useQuery({
    queryKey: qk.views.tags(Number(days)),
    queryFn: () => api.get<TagViewDto[]>('/views/tags', { days }),
    placeholderData: (previous) => previous,
  });

  return (
    <Page>
      <PageHeader
        title="By tag"
        lead="Chores that share a tag, to do in one go while the supplies are out."
      />
      <Segmented
        label="How far ahead to look"
        options={WINDOWS}
        value={days}
        onChange={(value) =>
          setSearchParams(value === '7' ? {} : { days: value }, {
            replace: true,
            preventScrollReset: true,
          })
        }
        className="mb-6 w-full sm:w-auto"
      />
      <Loaded query={tags}>
        {(data) => {
          const groups = data.filter((group) => group.chores.length > 0);
          if (groups.length === 0) {
            return (
              <EmptyState
                title={days === '0' ? 'Nothing is due right now.' : 'Nothing is due in that time.'}
              >
                Look further ahead, or check the chore list.
              </EmptyState>
            );
          }
          return groups.map((group) => {
            const minutes = group.chores.reduce(
              (sum, chore) => sum + (chore.estimatedMinutes ?? 0),
              0,
            );
            return (
              <Section
                key={group.tag?.id ?? 'none'}
                title={group.tag?.name ?? 'No tag'}
                aside={
                  <span className="tabular">
                    {group.chores.length}
                    {minutes > 0 ? (
                      <span className="ml-3">about {formatMinutes(minutes)}</span>
                    ) : null}
                  </span>
                }
              >
                <ChoreList
                  chores={group.chores}
                  today={today}
                  label={`Chores tagged ${group.tag?.name ?? 'with no tag'}`}
                />
              </Section>
            );
          });
        }}
      </Loaded>
    </Page>
  );
}
