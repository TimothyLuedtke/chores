import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  AlarmClockOff,
  Archive,
  ArchiveRestore,
  Check,
  Pencil,
  SkipForward,
  Users,
} from 'lucide-react';
import type { ChoreDetailDto, ISODate } from '@chores/shared';
import { ApiError, api, errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession } from '@/lib/data';
import { agoLabel, formatDate } from '@/lib/dates';
import {
  awayNote,
  describeAssignment,
  describeInterval,
  describeSchedule,
  formatMinutes,
  namesOf,
} from '@/lib/describe';
import { qk } from '@/lib/queryKeys';
import { useOnline } from '@/lib/useOnline';
import { Button, ButtonLink, buttonClass } from '@/components/Button';
import { useApp } from '@/app/appHead';
import { Dish } from '@/components/Dish';
import { Menu } from '@/components/Menu';
import { Loaded, Page, PageHeader, Section } from '@/components/Page';
import { useToast } from '@/components/Toast';
import { useChoreActions } from './ChoreActions';
import { dueText } from './ChoreList';
import { HistorySection } from './HistorySection';
import { SubtaskSection } from './SubtaskSection';
import { useSuggestionMutation, useUpdateChore } from './mutations';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 border-b border-line py-2.5">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

const HEADLINE_TONE = {
  plain: 'text-ink',
  due: 'text-cobalt',
  late: 'text-iron',
  wait: 'text-ochre',
} as const;

function ChoreDetail({ chore, today }: { chore: ChoreDetailDto; today: ISODate }) {
  const app = useApp();
  const { member, apps } = useSession();
  const lists = useHouseholdLists();
  const online = useOnline();
  const toast = useToast();
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });

  const actions = useChoreActions();
  const busy = actions.isBusy(chore.id);
  const suggestion = useSuggestionMutation();
  const update = useUpdateChore();

  const { state } = chore;
  const archived = Boolean(chore.archivedAt);
  const live = !archived && state.status !== 'FINISHED';
  const hasDate = Boolean(state.dueOn);
  // Done today and not due again yet. A chore still due was done for an earlier day.
  const doneToday =
    state.lastDoneOn === today && state.status !== 'DUE_TODAY' && state.status !== 'OVERDUE';
  const due = dueText(chore, today);
  const turn = state.turnMemberId ? lists.members.find((m) => m.id === state.turnMemberId) : null;
  const tags = chore.tagIds
    .map((id) => lists.tagName(id))
    .filter((name): name is string => Boolean(name));

  const headline =
    state.status === 'DUE_TODAY'
      ? 'Due today'
      : state.status === 'UPCOMING' && state.effectiveDueOn && !state.snoozedUntil
        ? `Due ${due.text === 'Tomorrow' ? 'tomorrow' : due.text}`
        : due.text;

  // Why the turn is not what you might expect: someone's away dates change it.
  const skipped = awayNote(
    chore,
    (id) => lists.members.find((m) => m.id === id)?.displayName ?? 'Someone',
    member.id,
    today,
  );
  const whose =
    chore.assignmentKind === 'ANYONE'
      ? 'Anyone can do it'
      : turn
        ? `${turn.id === member.id ? 'Your turn' : `${turn.displayName}’s turn`}${skipped ? ` — ${skipped}` : ''}`
        : null;

  const setArchived = (value: boolean) =>
    update.mutate(
      { id: chore.id, body: { archived: value } },
      {
        onSuccess: () =>
          toast({
            message: value ? `Archived: ${chore.name}` : `Restored: ${chore.name}`,
            action: value ? { label: 'Undo', onClick: () => setArchived(false) } : undefined,
          }),
        onError: fail,
      },
    );

  return (
    <>
      <PageHeader
        title={chore.name}
        back={
          app === 'Projects' ? { to: '/today', label: 'Today' } : { to: '/chores', label: 'Chores' }
        }
        actions={
          app === 'Projects' ? (
            // Projects shows a chore and checks it off; changing it is Chores' job.
            <a
              href={`${apps.chores.replace(/\/$/, '')}/chores/${chore.id}/edit`}
              className={buttonClass('secondary', 'md', 'gap-2')}
            >
              <Pencil aria-hidden size={16} />
              Edit in Chores
            </a>
          ) : (
            <>
              <ButtonLink to={`/chores/${chore.id}/edit`} icon={<Pencil aria-hidden size={16} />}>
                Edit
              </ButtonLink>
              <Menu
                label={`More for ${chore.name}`}
                className="border border-line-strong bg-surface"
                items={[
                  archived
                    ? {
                        label: 'Restore chore',
                        icon: <ArchiveRestore aria-hidden size={16} />,
                        disabled: !online,
                        onSelect: () => setArchived(false),
                      }
                    : {
                        label: 'Archive chore',
                        icon: <Archive aria-hidden size={16} />,
                        disabled: !online,
                        onSelect: () => setArchived(true),
                      },
                ]}
              />
            </>
          )
        }
      />

      {archived ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-sunken px-4 py-3">
          <p className="text-ink-soft">
            This chore is archived. Its history is kept, and it is off every list.
          </p>
          {app === 'Projects' ? null : (
            <Button
              size="sm"
              disabled={!online}
              pending={update.isPending}
              onClick={() => setArchived(false)}
            >
              Restore chore
            </Button>
          )}
        </div>
      ) : null}

      <div className="flex items-center gap-4">
        <Dish status={state.status} urgency={state.urgency} size={64} />
        <div className="min-w-0">
          <p className={cn('text-xl [font-stretch:88%] font-[650]', HEADLINE_TONE[due.tone])}>
            {headline}
          </p>
          <p className="text-ink-soft">
            {whose}
            {whose && state.effectiveDueOn && state.status !== 'DUE_TODAY' ? (
              <span className="tabular ml-3 text-ink-faint">
                {formatDate(state.effectiveDueOn, 'long')}
              </span>
            ) : null}
          </p>
        </div>
      </div>

      {live && doneToday ? (
        <p className="mt-5 inline-flex items-center gap-1.5 font-semibold text-celadon">
          <Check aria-hidden size={18} strokeWidth={3} />
          Done today
          {state.lastDoneBy.length > 0 ? ` by ${namesOf(state.lastDoneBy, lists.members)}` : ''}
        </p>
      ) : null}

      {live ? (
        <div className={cn('flex flex-wrap gap-2', doneToday ? 'mt-3' : 'mt-5')}>
          {/* Worded as an action, and quieter once done, so it never reads as a status. */}
          <Button
            variant={doneToday ? 'secondary' : 'primary'}
            disabled={!online}
            pending={busy}
            onClick={() => actions.checkOff(chore)}
          >
            {doneToday ? 'Mark as done again' : 'Mark as done'}
          </Button>
          <Button
            icon={<Users aria-hidden size={18} />}
            disabled={!online || busy}
            onClick={() => actions.openCheckOff(chore)}
          >
            Check off another way
          </Button>
          {hasDate ? (
            <Button
              icon={<AlarmClock aria-hidden size={18} />}
              disabled={!online || busy}
              onClick={() => actions.openSnooze(chore)}
            >
              {state.snoozedUntil ? 'Snooze again' : 'Snooze'}
            </Button>
          ) : null}
          {state.snoozedUntil ? (
            <Button
              icon={<AlarmClockOff aria-hidden size={18} />}
              disabled={!online || busy}
              onClick={() => actions.stopSnoozing(chore)}
            >
              Stop snoozing
            </Button>
          ) : null}
          {hasDate && chore.repeatKind !== 'ONE_TIME' ? (
            <Button
              icon={<SkipForward aria-hidden size={18} />}
              disabled={!online || busy}
              onClick={() => actions.skip(chore)}
            >
              Skip this time
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.suggestion && live ? (
        <div className="mt-6 rounded-lg border border-cobalt/30 bg-cobalt-wash p-4">
          <p className="font-semibold text-cobalt">
            This usually gets done about every {state.suggestion.medianDays} days.
          </p>
          <p className="mt-1 text-ink-soft">
            Its schedule says “{describeSchedule(chore).toLowerCase()}”. Change it to{' '}
            {describeInterval(
              state.suggestion.intervalCount,
              state.suggestion.intervalUnit,
            ).toLowerCase()}{' '}
            to match?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={!online}
              pending={suggestion.isPending && suggestion.variables?.accept === true}
              onClick={() =>
                suggestion.mutate(
                  { choreId: chore.id, accept: true },
                  { onSuccess: () => toast({ message: 'Schedule changed' }), onError: fail },
                )
              }
            >
              Change the schedule
            </Button>
            <Button
              size="sm"
              disabled={!online}
              pending={suggestion.isPending && suggestion.variables?.accept === false}
              onClick={() =>
                suggestion.mutate({ choreId: chore.id, accept: false }, { onError: fail })
              }
            >
              Keep it as it is
            </Button>
          </div>
        </div>
      ) : null}

      <Section title="Details" className="mt-8">
        <dl>
          <Fact label="Repeats">{describeSchedule(chore)}</Fact>
          <Fact label="Who">{describeAssignment(chore, lists.nameOf)}</Fact>
          {lists.areaName(chore.areaId) ? (
            <Fact label="Area">{lists.areaName(chore.areaId)}</Fact>
          ) : null}
          {tags.length > 0 ? <Fact label="Tags">{tags.join(', ')}</Fact> : null}
          {lists.projectName(chore.projectId) ? (
            <Fact label="Project">{lists.projectName(chore.projectId)}</Fact>
          ) : null}
          {chore.estimatedMinutes !== null ? (
            <Fact label="Time">
              <span className="tabular">{formatMinutes(chore.estimatedMinutes)}</span>
              {chore.subtasks.some((s) => s.estimatedMinutes !== null) ? (
                <span className="text-ink-soft">, the total of its parts</span>
              ) : null}
            </Fact>
          ) : null}
          <Fact label="Last done">
            {state.lastDoneOn ? (
              <>
                {agoLabel(state.lastDoneOn, today)}
                {state.lastDoneBy.length > 0 ? (
                  <span className="text-ink-soft">
                    {' '}
                    by {namesOf(state.lastDoneBy, lists.members)}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-ink-soft">Not yet</span>
            )}
          </Fact>
          <Fact label="Google Calendar">
            {chore.onCalendar ? (
              'Its own event'
            ) : (
              <span className="text-ink-soft">In the daily summary only</span>
            )}
          </Fact>
        </dl>
        {chore.notes ? <p className="mt-4 max-w-prose whitespace-pre-line">{chore.notes}</p> : null}
      </Section>

      <SubtaskSection chore={chore} />
      <HistorySection chore={chore} today={today} />
    </>
  );
}

export function ChoreDetailPage() {
  const { id = '' } = useParams();
  const { today } = useSession();
  const chore = useQuery({
    queryKey: qk.chores.detail(id),
    queryFn: () => api.get<ChoreDetailDto>(`/chores/${id}`),
  });

  // A chore that was deleted, or that belongs to another household, looks the same: not here.
  if (chore.error instanceof ApiError && chore.error.status === 404) {
    return (
      <Page>
        <PageHeader title="This chore is not here" back={{ to: '/chores', label: 'Chores' }} />
        <p className="max-w-prose text-ink-soft">
          It may have been removed, or the link may be wrong.
        </p>
        <div className="mt-4">
          <ButtonLink to="/chores">See all chores</ButtonLink>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <Loaded query={chore} rows={5}>
        {(data) => <ChoreDetail chore={data} today={today} />}
      </Loaded>
    </Page>
  );
}
