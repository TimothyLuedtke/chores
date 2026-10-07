import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { ChoreDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { ButtonLink } from '@/components/Button';
import { EmptyState, Loaded, Page, PageHeader } from '@/components/Page';
import { ChoreList } from '@/features/chores/ChoreList';

/** Chores with no schedule. They wait here until someone does one. */
export function AsNeededPage() {
  const { today } = useSession();
  const chores = useQuery({
    queryKey: qk.views.asNeeded,
    queryFn: () => api.get<ChoreDto[]>('/views/as-needed'),
  });

  return (
    <Page>
      <PageHeader
        title="As needed"
        lead="Chores with no schedule. Check one off whenever it gets done, and it still counts in the reports."
        actions={
          <ButtonLink to="/chores/new" icon={<Plus aria-hidden size={18} />}>
            New chore
          </ButtonLink>
        }
      />
      <Loaded query={chores}>
        {(data) =>
          data.length === 0 ? (
            <EmptyState title="No as-needed chores.">
              When you add a chore, choose “As needed” under Repeats and it lands here.
            </EmptyState>
          ) : (
            <div className="border-t-2 border-ink">
              <ChoreList chores={data} today={today} label="As-needed chores" />
            </div>
          )
        }
      </Loaded>
    </Page>
  );
}
