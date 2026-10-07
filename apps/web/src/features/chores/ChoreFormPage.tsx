import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ChoreDetailDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { Loaded, Page, PageHeader } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { ChoreForm } from './ChoreForm';
import { choreToForm, emptyChoreForm, formToBody } from './choreForm';
import { useCreateChore, useUpdateChore } from './mutations';

export function NewChorePage() {
  const { today } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const create = useCreateChore();

  // A link such as "Add a chore to Kitchen" can carry the area along.
  const initial = { ...emptyChoreForm(today), areaId: searchParams.get('area') ?? '' };

  return (
    <Page>
      <PageHeader title="New chore" back={{ to: '/chores', label: 'Chores' }} />
      <ChoreForm
        mode="create"
        initial={initial}
        today={today}
        cancelTo="/chores"
        pending={create.isPending}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(formToBody(values, today, true), {
            onSuccess: (chore) => {
              toast({ message: `Added: ${chore.name}` });
              void navigate(`/chores/${chore.id}`, { replace: true });
            },
          })
        }
      />
    </Page>
  );
}

export function EditChorePage() {
  const { id = '' } = useParams();
  const { today } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const update = useUpdateChore();
  const chore = useQuery({
    queryKey: qk.chores.detail(id),
    queryFn: () => api.get<ChoreDetailDto>(`/chores/${id}`),
  });

  return (
    <Page>
      <PageHeader
        title={chore.data ? `Edit ${chore.data.name}` : 'Edit chore'}
        back={{ to: `/chores/${id}`, label: chore.data?.name ?? 'Chore' }}
      />
      <Loaded query={chore}>
        {(data) => (
          <ChoreForm
            // A fresh form if the chore changes under us, as when someone else edits it.
            key={data.id}
            mode="edit"
            initial={choreToForm(data)}
            today={today}
            cancelTo={`/chores/${id}`}
            pending={update.isPending}
            error={update.error}
            onSubmit={(values) =>
              update.mutate(
                { id, body: formToBody(values, today, false) },
                {
                  onSuccess: () => {
                    toast({ message: 'Changes saved' });
                    void navigate(`/chores/${id}`, { replace: true });
                  },
                },
              )
            }
          />
        )}
      </Loaded>
    </Page>
  );
}
