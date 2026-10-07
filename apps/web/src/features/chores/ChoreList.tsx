import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlarmClock, ListChecks, Pencil, SkipForward, Users } from 'lucide-react';
import type { ChoreDto, ISODate } from '@chores/shared';
import { errorMessage } from '@/lib/apiClient';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession, type HouseholdLists } from '@/lib/data';
import { agoLabel, dueLabel, formatDate } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import { MemberName } from '@/components/Avatar';
import { CheckButton } from '@/components/Dish';
import { Menu, type MenuItem } from '@/components/Menu';
import { useToast } from '@/components/Toast';
import { CheckOffSheet } from './CheckOffSheet';
import { SnoozeSheet } from './SnoozeSheet';
import { useCheckOff, useSkipMutation, useSnoozeMutation, useUndoSkip, useUnsnooze } from './mutations';

/** What stands at the right of a chore row: when it is due, in a few words. */
export function dueText(chore: Pick<ChoreDto, 'state'>, today: ISODate): { text: string; tone: 'plain' | 'due' | 'late' | 'wait' } {
  const { state } = chore;
  switch (state.status) {
    case 'FINISHED':
      return { text: 'Finished', tone: 'plain' };
    case 'NO_DATE':
      return { text: state.lastDoneOn ? `Done ${agoLabel(state.lastDoneOn, today).toLowerCase()}` : 'Not done yet', tone: 'plain' };
    case 'PAUSED':
      return {
        text: state.effectiveDueOn ? `Paused until ${formatDate(state.effectiveDueOn, 'short')}` : 'Paused',
        tone: 'wait',
      };
    case 'OVERDUE':
      return { text: dueLabel(state.effectiveDueOn ?? today, today), tone: 'late' };
    case 'DUE_TODAY':
      return { text: 'Today', tone: 'due' };
    case 'UPCOMING':
      if (state.snoozedUntil) return { text: `Snoozed to ${dueLabel(state.snoozedUntil, today)}`, tone: 'wait' };
      return { text: state.effectiveDueOn ? dueLabel(state.effectiveDueOn, today) : '', tone: 'plain' };
  }
}

const DUE_TONE = {
  plain: 'text-ink-soft',
  due: 'font-semibold text-cobalt',
  late: 'font-semibold text-iron',
  wait: 'text-ochre',
} as const;

export interface ChoreRowProps {
  chore: ChoreDto;
  today: ISODate;
  lists: HouseholdLists;
  meId: string;
  onCheck: () => void;
  checking: boolean;
  menuItems: MenuItem[];
  canAct: boolean;
  /** Leave the area out when the list is already grouped by area. */
  hideArea?: boolean;
}

export function ChoreRow({ chore, today, lists, meId, onCheck, checking, menuItems, canAct, hideArea }: ChoreRowProps) {
  const due = dueText(chore, today);
  const area = hideArea ? null : lists.areaName(chore.areaId);
  const turn = chore.state.turnMemberId ? lists.members.find((m) => m.id === chore.state.turnMemberId) : null;
  const archived = Boolean(chore.archivedAt);

  return (
    <li className={cn('flex items-center gap-1 border-b border-line py-1.5', archived && 'opacity-60')}>
      <CheckButton
        status={chore.state.status}
        urgency={chore.state.urgency}
        name={chore.name}
        pending={checking}
        disabled={!canAct || archived || chore.state.status === 'FINISHED'}
        onClick={onCheck}
        className="-ml-1.5"
      />
      <Link to={`/chores/${chore.id}`} className="group min-w-0 flex-1 rounded-md py-1.5 pl-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
            {chore.name}
          </span>
          <span className={cn('tabular shrink-0 text-sm', DUE_TONE[due.tone])}>{due.text}</span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-sm text-ink-faint">
          {archived ? <span className="font-medium text-ink-soft">Archived</span> : null}
          {chore.assignmentKind === 'ANYONE' ? (
            <span className="inline-flex items-center gap-1">
              <Users aria-hidden size={14} />
              Anyone
            </span>
          ) : turn ? (
            <MemberName
              member={turn}
              label={turn.id === meId ? 'You' : undefined}
              members={lists.members}
              className={turn.id === meId ? 'font-medium text-ink-soft' : undefined}
            />
          ) : null}
          {area ? <span>{area}</span> : null}
          {chore.estimatedMinutes ? <span className="tabular">{formatMinutes(chore.estimatedMinutes)}</span> : null}
          {chore.subtaskCount > 0 ? (
            <span className="tabular inline-flex items-center gap-1">
              <ListChecks aria-hidden size={14} />
              {chore.subtasksTicked} of {chore.subtaskCount}
            </span>
          ) : null}
        </span>
      </Link>
      <Menu label={`More for ${chore.name}`} items={menuItems} className="-mr-2" />
    </li>
  );
}

/**
 * A list of chores with everything you can do to one from a list: check it
 * off with one press, check it off another way, snooze it, or skip it.
 */
export function ChoreList({
  chores,
  today,
  hideArea,
  label,
  footer,
}: {
  chores: ChoreDto[];
  today: ISODate;
  hideArea?: boolean;
  /** Names the list for screen readers. */
  label?: string;
  footer?: ReactNode;
}) {
  const { member } = useSession();
  const lists = useHouseholdLists();
  const online = useOnline();
  const navigate = useNavigate();
  const toast = useToast();

  const checkOff = useCheckOff();
  const skip = useSkipMutation();
  const undoSkip = useUndoSkip();
  const snooze = useSnoozeMutation();
  const unsnooze = useUnsnooze();

  const [sheet, setSheet] = useState<{ kind: 'check' | 'snooze'; chore: ChoreDto } | null>(null);
  const fail = (error: unknown) => toast({ message: errorMessage(error), tone: 'error' });

  const menuFor = (chore: ChoreDto): MenuItem[] => {
    const { status } = chore.state;
    const hasDate = Boolean(chore.state.dueOn);
    const live = !chore.archivedAt && status !== 'FINISHED';
    return [
      {
        label: 'Check off another way',
        icon: <Users aria-hidden size={16} />,
        disabled: !online || !live,
        onSelect: () => {
          checkOff.reset();
          setSheet({ kind: 'check', chore });
        },
      },
      ...(chore.state.snoozedUntil
        ? [
            {
              label: 'Stop snoozing',
              icon: <AlarmClock aria-hidden size={16} />,
              disabled: !online,
              onSelect: () => unsnooze.mutate(chore.id, { onError: fail }),
            },
          ]
        : [
            {
              label: 'Snooze',
              icon: <AlarmClock aria-hidden size={16} />,
              disabled: !online || !live || !hasDate,
              onSelect: () => {
                snooze.reset();
                setSheet({ kind: 'snooze', chore });
              },
            },
          ]),
      {
        label: 'Skip this time',
        icon: <SkipForward aria-hidden size={16} />,
        disabled: !online || !live || !hasDate || chore.repeatKind === 'ONE_TIME',
        onSelect: () =>
          skip.mutate(chore.id, {
            onSuccess: () =>
              toast({
                message: `Skipped: ${chore.name}`,
                action: { label: 'Undo', onClick: () => undoSkip.mutate(chore.id, { onError: fail }) },
              }),
            onError: fail,
          }),
      },
      {
        label: 'Edit',
        icon: <Pencil aria-hidden size={16} />,
        onSelect: () => void navigate(`/chores/${chore.id}/edit`),
      },
    ];
  };

  return (
    <>
      <ul aria-label={label}>
        {chores.map((chore) => (
          <ChoreRow
            key={chore.id}
            chore={chore}
            today={today}
            lists={lists}
            meId={member.id}
            hideArea={hideArea}
            canAct={online}
            checking={checkOff.pendingId === chore.id}
            onCheck={() => checkOff.run(chore)}
            menuItems={menuFor(chore)}
          />
        ))}
      </ul>
      {footer}
      {sheet?.kind === 'check' ? (
        <CheckOffSheet
          key={sheet.chore.id}
          open
          onOpenChange={(open) => !open && setSheet(null)}
          chore={sheet.chore}
          members={lists.activeMembers}
          meId={member.id}
          today={today}
          pending={checkOff.isPending}
          error={checkOff.error}
          onSubmit={(body) =>
            checkOff.run(sheet.chore, { body, onDone: () => setSheet(null), toastError: false })
          }
        />
      ) : null}
      {sheet?.kind === 'snooze' ? (
        <SnoozeSheet
          key={sheet.chore.id}
          open
          onOpenChange={(open) => !open && setSheet(null)}
          chore={sheet.chore}
          today={today}
          pending={snooze.isPending}
          error={snooze.error}
          onSubmit={(until) =>
            snooze.mutate(
              { choreId: sheet.chore.id, until },
              {
                onSuccess: () => {
                  setSheet(null);
                  toast({
                    message: `Snoozed until ${formatDate(until, 'long')}`,
                    action: { label: 'Undo', onClick: () => unsnooze.mutate(sheet.chore.id, { onError: fail }) },
                  });
                },
              },
            )
          }
        />
      ) : null}
    </>
  );
}
