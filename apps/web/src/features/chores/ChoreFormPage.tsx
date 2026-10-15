import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ChoreDetailDto } from '@chores/shared';
import { api } from '@/lib/apiClient';
import { useSession } from '@/lib/data';
import { qk } from '@/lib/queryKeys';
import { Loaded, Page, PageHeader } from '@/components/Page';
import { useToast } from '@/components/Toast';
import {
  bodyToForm,
  findDraft,
  markApplied,
  withChanges,
  type Draft,
} from '@/features/assistant/drafts';
import { ChoreForm } from './ChoreForm';
import { changedFields, choreToForm, emptyChoreForm, formToBody } from './choreFormValues';
import { useCreateChore, useUpdateChore } from './mutations';

export function NewChorePage() {
  const { today } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const create = useCreateChore();
  // Opened from the assistant's review screen to adjust a proposed chore first.
  const [draft] = useState(() => {
    const found = findDraft(searchParams.get('draft') ?? '');
    return found?.kind === 'create' ? found : null;
  });
  const back = draft
    ? { to: '/chores/voice', label: 'Proposed changes' }
    : { to: '/chores', label: 'Chores' };

  // A link such as "Add a chore to Kitchen" can carry the area along.
  const [initial] = useState(() =>
    draft
      ? bodyToForm(draft.body)
      : { ...emptyChoreForm(today), areaId: searchParams.get('area') ?? '' },
  );

  return (
    <Page>
      <PageHeader title="New chore" back={back} />
      <ChoreForm
        mode="create"
        initial={initial}
        today={today}
        cancelTo={back.to}
        pending={create.isPending}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(formToBody(values, today, true), {
            onSuccess: (chore) => {
              toast({ message: `Added: ${chore.name}` });
              if (draft) markApplied(draft.id);
              void navigate(draft ? '/chores/voice' : `/chores/${chore.id}`, { replace: true });
            },
          })
        }
      />
    </Page>
  );
}

function EditChoreForm({
  chore,
  today,
  draft,
}: {
  chore: ChoreDetailDto;
  today: string;
  /** A change proposed by the assistant, shown in the form ready to adjust and save. */
  draft: Extract<Draft, { kind: 'update' }> | null;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const update = useUpdateChore();
  // The chore as it was when the form opened. Only what differs from this is saved.
  const [opened] = useState(() => choreToForm(chore));
  const [start] = useState(() => (draft ? choreToForm(withChanges(chore, draft.changes)) : opened));
  const back = draft ? '/chores/voice' : `/chores/${chore.id}`;

  return (
    <ChoreForm
      mode="edit"
      initial={start}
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
              if (draft) markApplied(draft.id);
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
  const [searchParams] = useSearchParams();
  const chore = useQuery({
    queryKey: qk.chores.detail(id),
    queryFn: () => api.get<ChoreDetailDto>(`/chores/${id}`),
  });
  const [draft] = useState(() => {
    const found = findDraft(searchParams.get('draft') ?? '');
    return found?.kind === 'update' && found.choreId === id ? found : null;
  });

  return (
    <Page>
      <PageHeader
        title={chore.data ? `Edit ${chore.data.name}` : 'Edit chore'}
        back={
          draft
            ? { to: '/chores/voice', label: 'Proposed changes' }
            : { to: `/chores/${id}`, label: chore.data?.name ?? 'Chore' }
        }
      />
      <Loaded query={chore}>
        {(data) => <EditChoreForm key={data.id} chore={data} today={today} draft={draft} />}
      </Loaded>
    </Page>
  );
}
