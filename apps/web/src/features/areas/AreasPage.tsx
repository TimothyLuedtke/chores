import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { AreaViewDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { ButtonLink } from '@/components/Button';
import { Dish } from '@/components/Dish';
import { EmptyState, Loaded, Page, PageHeader } from '@/components/Page';
import { ChoreList } from '@/features/chores/ChoreList';

/** How an area is doing, in a word, from the average urgency of its chores. */
export function areaCondition(view: Pick<AreaViewDto, 'urgency' | 'overdueCount'>): string {
  if (view.overdueCount > 0) return `${plural(view.overdueCount, 'chore')} late`;
  if (view.urgency === null) return 'Nothing scheduled';
  if (view.urgency < 0.34) return 'In good shape';
  if (view.urgency < 0.67) return 'Getting there';
  return 'Due soon';
}

export function AreasPage() {
  const { today } = useSession();
  const areas = useQuery({
    queryKey: qk.views.areas,
    queryFn: () => api.get<AreaViewDto[]>('/views/areas'),
  });

  return (
    <Page>
      <PageHeader
        title="By area"
        lead="Each dish fills as the chores in that part of the home come due."
      />
      <Loaded query={areas}>
        {(data) => {
          const withChores = data.filter((view) => view.chores.length > 0);
          if (withChores.length === 0) {
            return (
              <EmptyState
                title="No chores yet."
                action={
                  <ButtonLink
                    to="/chores/new"
                    variant="primary"
                    icon={<Plus aria-hidden size={18} />}
                  >
                    New chore
                  </ButtonLink>
                }
              >
                Give a chore an area and it shows up here.
              </EmptyState>
            );
          }
          return (
            <div className="flex flex-col gap-9">
              {withChores.map((view) => {
                const late = view.overdueCount > 0;
                return (
                  <section key={view.area?.id ?? 'none'} aria-label={view.area?.name ?? 'No area'}>
                    <div className="flex items-center gap-3 border-b-2 border-ink pb-2">
                      <Dish
                        status={late ? 'OVERDUE' : 'UPCOMING'}
                        // Averaged with each chore capped at "due", so one very late chore cannot hide the rest.
                        urgency={view.urgency}
                        size={36}
                      />
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-lg">{view.area?.name ?? 'No area'}</h2>
                      </div>
                      <p
                        className={
                          late ? 'text-sm font-semibold text-iron' : 'text-sm text-ink-soft'
                        }
                      >
                        {areaCondition(view)}
                      </p>
                    </div>
                    <ChoreList
                      chores={view.chores}
                      today={today}
                      hideArea
                      label={`Chores in ${view.area?.name ?? 'no area'}`}
                    />
                    {view.area ? (
                      <ButtonLink
                        to={`/chores/new?area=${view.area.id}`}
                        variant="quiet"
                        size="sm"
                        className="mt-1.5 -ml-3"
                        icon={<Plus aria-hidden size={16} />}
                      >
                        Add a chore to {view.area.name}
                      </ButtonLink>
                    ) : null}
                  </section>
                );
              })}
            </div>
          );
        }}
      </Loaded>
    </Page>
  );
}
