import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ChoreDetailDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { Loaded, Page, PageHeader } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { AssistantButton } from '@/features/assistant/AssistantButton';
import { useAssistant } from '@/features/assistant/AssistantProvider';
import { ChoreForm } from './ChoreForm';
import { changedFields, choreToForm, emptyChoreForm, formToBody } from './choreFormValues';
import { useCreateChore, useUpdateChore } from './mutations';

export function NewChorePage() {
  const { today } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const create = useCreateChore();

  // A link such as "Add a chore to Kitchen" can carry the area, or a project, along.
  const initial = {
    ...emptyChoreForm(today),
    areaId: searchParams.get('area') ?? '',
    projectId: searchParams.get('project') ?? '',
  };

  return (
    <Page>
      <PageHeader
        title="New chore"
        back={{ to: '/chores', label: 'Chores' }}
        actions={<AssistantButton />}
      />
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

function EditChoreForm({ chore, today }: { chore: ChoreDetailDto; today: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const update = useUpdateChore();
  // The chore as it was when the form opened. Only what differs from this is saved.
  const [opened] = useState(() => choreToForm(chore));
  const back = `/chores/${chore.id}`;

  return (
    <ChoreForm
      mode="edit"
      initial={opened}
      today={today}
      cancelTo={back}
      pending={update.isPending}
      error={update.error}
      onSubmit={(values) => {
        const body = changedFields(
          formToBody(opened, today, false),
          formToBody(values, today, false),
        );
        if (Object.keys(body).length === 0) {
          void navigate(back, { replace: true });
          return;
        }
        update.mutate(
          { id: chore.id, body },
          {
            onSuccess: () => {
              toast({ message: 'Changes saved' });
              void navigate(back, { replace: true });
            },
          },
        );
      }}
    />
  );
}

export function EditChorePage() {
  const { id = '' } = useParams();
  const { today } = useSession();
  const chore = useQuery({
    queryKey: qk.chores.detail(id),
    queryFn: () => api.get<ChoreDetailDto>(`/chores/${id}`),
  });
  // A change saved from the assistant starts the form again from the saved chore.
  const saves = useAssistant()?.savesTo(id) ?? 0;

  return (
    <Page>
      <PageHeader
        title={chore.data ? `Edit ${chore.data.name}` : 'Edit chore'}
        back={{ to: `/chores/${id}`, label: chore.data?.name ?? 'Chore' }}
        actions={<AssistantButton focusChoreId={id} />}
      />
      <Loaded query={chore}>
        {(data) => <EditChoreForm key={`${data.id}:${saves}`} chore={data} today={today} />}
      </Loaded>
    </Page>
  );
}
