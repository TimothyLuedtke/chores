import { useQuery } from '@tanstack/react-query';
import { Check, Plus, Undo2 } from 'lucide-react';
import { Link } from 'react-router';
import type { CalendarFeedDto, ChoreDto, TodayViewDto } from '@chores/shared';
import { api, errorMessage } from '@/lib/apiClient';
import { useHouseholdLists, useSession } from '@/lib/data';
import { formatDate } from '@/lib/dates';
import { formatMinutes, namesOf, plural } from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { ButtonLink, IconButton } from '@/components/Button';
import { Dish } from '@/components/Dish';
import { EmptyState, Loaded, LoadingRows, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { ChoreList } from '@/features/chores/ChoreList';
import { StarterChores } from '@/features/chores/StarterChores';
import { AssistantButton } from '@/features/assistant/AssistantButton';
import { useUndoCompletion } from '@/features/chores/mutations';
import { TodaySteps } from '@/features/projects/ComingUp';
import { useApp } from '@/app/appHead';

function totalMinutes(chores: ChoreDto[]): number {
  return chores.reduce((sum, chore) => sum + (chore.estimatedMinutes ?? 0), 0);
}

function Tally({ chores }: { chores: ChoreDto[] }) {
  const minutes = totalMinutes(chores);
  return (
    <span className="tabular">
      {plural(chores.length, 'chore')}
      {minutes > 0 ? <span className="ml-3">about {formatMinutes(minutes)}</span> : null}
    </span>
  );
}

/** What was checked off today, by anyone, with a way to take one back. */
function DoneToday({ today }: { today: string }) {
  const { members } = useHouseholdLists();
  const toast = useToast();
  const undo = useUndoCompletion();
  const params = { from: today, to: today, whose: 'everyone', showCompleted: true };
  const feed = useQuery({
    queryKey: qk.calendar.feed(params),
    queryFn: () => api.get<CalendarFeedDto>('/calendar', params),
  });
  const done = (feed.data?.entries ?? []).filter((entry) => entry.kind === 'COMPLETED');
  if (done.length === 0) return null;

  return (
    <Section title="Done today" aside={<span className="tabular">{done.length}</span>}>
      <ul>
        {done.map((entry) => (
          <li
            key={entry.completionId}
            className="flex items-center gap-1 border-b border-line py-1.5"
          >
            <span className="relative -ml-1.5 inline-flex size-11 shrink-0 items-center justify-center">
              <Dish status="FINISHED" urgency={null} />
              <Check aria-hidden size={16} strokeWidth={3} className="absolute text-celadon" />
            </span>
            <Link to={`/chores/${entry.choreId}`} className="min-w-0 flex-1 py-1.5 pl-1">
              <span className="block truncate font-medium text-ink-soft line-through decoration-line-strong">
                {entry.choreName}
              </span>
              <span className="block text-sm text-ink-faint">
                {namesOf(entry.memberIds, members)}
              </span>
            </Link>
            {entry.completionId ? (
              <IconButton
                label={`Undo ${entry.choreName}`}
                className="-mr-2"
                disabled={undo.isPending}
                onClick={() =>
                  undo.mutate(entry.completionId as string, {
                    onSuccess: () => toast({ message: `Back on the list: ${entry.choreName}` }),
                    onError: (error) => toast({ message: errorMessage(error), tone: 'error' }),
                  })
                }
              >
                <Undo2 aria-hidden size={18} />
              </IconButton>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * Today, in Chores and Projects alike: the chores due and the project steps
 * planned. Projects puts its steps first; Chores, its chores.
 */
export function TodayPage() {
  const app = useApp();
  const { today, member } = useSession();
  const lists = useHouseholdLists();
  const view = useQuery({
    queryKey: qk.views.today,
    queryFn: () => api.get<TodayViewDto>('/views/today'),
  });
  // Only asked to learn whether the household has any chores at all.
  const all = useQuery({
    queryKey: qk.chores.list({}),
    queryFn: () => api.get<ChoreDto[]>('/chores'),
    enabled:
      view.data !== undefined &&
      view.data.mine.length + view.data.anyone.length + view.data.forOthers.length === 0,
  });

  return (
    <Page>
      <PageHeader
        title={formatDate(view.data?.today ?? today, 'full')}
        actions={
          <>
            <AssistantButton />
            <span className="sm:hidden">
              <ButtonLink
                to="/chores/new"
                aria-label="New chore"
                title="New chore"
                className="w-11 px-0!"
              >
                <Plus aria-hidden size={20} />
              </ButtonLink>
            </span>
            <span className="hidden sm:block">
              <ButtonLink to="/chores/new" icon={<Plus aria-hidden size={18} />}>
                New chore
              </ButtonLink>
            </span>
          </>
        }
      />
      {app === 'Projects' ? <TodaySteps /> : null}
      <Loaded query={view}>
        {(data) => {
          // Chores that fall to someone who does not sign in, one group per person.
          const others = lists.members
            .map((person) => ({
              person,
              chores: data.forOthers.filter((chore) => chore.state.turnMemberId === person.id),
            }))
            .filter((group) => group.chores.length > 0);
          const nothingDue = data.mine.length + data.anyone.length + data.forOthers.length === 0;
          // With nothing due, wait to learn whether the household has any chores at all.
          if (nothingDue && all.isPending) return <LoadingRows rows={3} />;
          // Projects does not offer to start a household's chores.
          if (nothingDue && all.data?.length === 0) {
            return app === 'Projects' ? null : <StarterChores />;
          }
          return (
            <>
              <Section title={`Yours, ${member.displayName}`} aside={<Tally chores={data.mine} />}>
                {data.mine.length > 0 ? (
                  <ChoreList chores={data.mine} today={data.today} label="Your chores for today" />
                ) : (
                  <EmptyState title="Nothing of yours is due today.">
                    {data.anyone.length + data.forOthers.length > 0
                      ? 'There are chores below that you could pick up or help with.'
                      : 'The chore list shows what is coming next.'}
                  </EmptyState>
                )}
              </Section>
              {data.anyone.length > 0 ? (
                <Section title="For anyone" aside={<Tally chores={data.anyone} />}>
                  <ChoreList
                    chores={data.anyone}
                    today={data.today}
                    label="Chores anyone can do today"
                  />
                </Section>
              ) : null}
              {others.map(({ person, chores }) => (
                <Section
                  key={person.id}
                  title={`${person.displayName}’s`}
                  aside={<Tally chores={chores} />}
                >
                  <ChoreList
                    chores={chores}
                    today={data.today}
                    label={`${person.displayName}’s chores for today`}
                  />
                </Section>
              ))}
              {app === 'Chores' ? <TodaySteps /> : null}
              <DoneToday today={data.today} />
              {nothingDue ? (
                <p className="mt-6 text-ink-soft">
                  <Link
                    to="/chores"
                    className="font-semibold text-cobalt underline underline-offset-4"
                  >
                    See all {all.data ? plural(all.data.length, 'chore') : 'chores'}
                  </Link>
                </p>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
