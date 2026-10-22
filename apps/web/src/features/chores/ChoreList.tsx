import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  AlarmClock,
  AlarmClockOff,
  History,
  ListChecks,
  Pencil,
  SkipForward,
  Users,
} from 'lucide-react';
import type { ChoreDto, ISODate } from '@chores/shared';
import { cn } from '@/lib/cn';
import { useHouseholdLists, useSession, type HouseholdLists } from '@/lib/data';
import { agoPhrase, dueLabel, formatDate } from '@/lib/dates';
import { awayNote, formatMinutes, joinList } from '@/lib/describe';
import { useOnline } from '@/lib/useOnline';
import type { Range } from '@/lib/fuzzy';
import { MemberName } from '@/components/Avatar';
import { Highlighted } from '@/components/Highlighted';
import { CheckButton } from '@/components/Dish';
import { Menu, type MenuItem } from '@/components/Menu';
import { useChoreActions } from './ChoreActions';

/** What stands at the right of a chore row: when it is due, in a few words. */
export function dueText(
  chore: Pick<ChoreDto, 'state'>,
  today: ISODate,
): { text: string; tone: 'plain' | 'due' | 'late' | 'wait' } {
  const { state } = chore;
  switch (state.status) {
    case 'FINISHED':
      return { text: 'Finished', tone: 'plain' };
    case 'NO_DATE':
      return {
        text: state.lastDoneOn ? `Done ${agoPhrase(state.lastDoneOn, today)}` : 'Not done yet',
        tone: 'plain',
      };
    case 'PAUSED':
      return {
        text: state.effectiveDueOn
          ? `Paused until ${formatDate(state.effectiveDueOn, 'short')}`
          : 'Paused',
        tone: 'wait',
      };
    case 'OVERDUE':
      return { text: dueLabel(state.effectiveDueOn ?? today, today), tone: 'late' };
    case 'DUE_TODAY':
      return { text: 'Today', tone: 'due' };
    case 'UPCOMING':
      if (state.snoozedUntil)
        return { text: `Snoozed to ${dueLabel(state.snoozedUntil, today)}`, tone: 'wait' };
      return {
        text: state.effectiveDueOn ? dueLabel(state.effectiveDueOn, today) : '',
        tone: 'plain',
      };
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
  /** The parts of the name a search matched, to mark. */
  highlight?: Range[];
  /** Says who did it last, and when. */
  showLastDone?: boolean;
}

/** Who did a chore last and when: "You, yesterday". Null when nobody has. */
export function lastDoneText(
  chore: Pick<ChoreDto, 'state'>,
  lists: Pick<HouseholdLists, 'members'>,
  meId: string,
  today: ISODate,
): string | null {
  const { lastDoneOn, lastDoneBy, status } = chore.state;
  if (!lastDoneOn || lastDoneBy.length === 0) return null;
  const who = joinList(
    lastDoneBy.map((id) =>
      id === meId ? 'You' : (lists.members.find((m) => m.id === id)?.displayName ?? 'Someone'),
    ),
  );
  // An as-needed chore already says when it was done, at the right.
  return status === 'NO_DATE' ? who : `${who}, ${agoPhrase(lastDoneOn, today)}`;
}

export function ChoreRow({
  chore,
  today,
  lists,
  meId,
  onCheck,
  checking,
  menuItems,
  canAct,
  hideArea,
  highlight,
  showLastDone,
}: ChoreRowProps) {
  const due = dueText(chore, today);
  const area = hideArea ? null : lists.areaName(chore.areaId);
  const turn = chore.state.turnMemberId
    ? lists.members.find((m) => m.id === chore.state.turnMemberId)
    : null;
  // Said after whose turn it is, when someone's away dates change it.
  const skipped = awayNote(
    chore,
    (id) => lists.members.find((m) => m.id === id)?.displayName ?? 'Someone',
    meId,
    today,
  );
  const archived = Boolean(chore.archivedAt);
  const lastDone = showLastDone ? lastDoneText(chore, lists, meId, today) : null;

  return (
    <li
      className={cn(
        'flex items-center gap-1 border-b border-line py-1.5',
        archived && 'opacity-60',
      )}
    >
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
            <Highlighted text={chore.name} ranges={highlight} />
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
          {turn && skipped ? (
            <span>{skipped.charAt(0).toUpperCase() + skipped.slice(1)}</span>
          ) : null}
          {area ? <span>{area}</span> : null}
          {chore.estimatedMinutes ? (
            <span className="tabular">{formatMinutes(chore.estimatedMinutes)}</span>
          ) : null}
          {chore.subtaskCount > 0 ? (
            <span className="tabular inline-flex items-center gap-1">
              <ListChecks aria-hidden size={14} />
              {chore.subtasksTicked} of {chore.subtaskCount}
            </span>
          ) : null}
          {lastDone ? (
            <span className="inline-flex items-center gap-1">
              <History aria-hidden size={14} />
              <span className="sr-only">Last done by </span>
              <span aria-hidden>Last: </span>
              {lastDone}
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
  highlights,
  showLastDone,
}: {
  chores: ChoreDto[];
  today: ISODate;
  hideArea?: boolean;
  /** Names the list for screen readers. */
  label?: string;
  footer?: ReactNode;
  /** For each chore a search found by name, the parts that matched. */
  highlights?: ReadonlyMap<string, Range[]>;
  /** Says on each row who did it last, and when. */
  showLastDone?: boolean;
}) {
  const { member } = useSession();
  const lists = useHouseholdLists();
  const online = useOnline();
  const navigate = useNavigate();
  const actions = useChoreActions();

  const menuFor = (chore: ChoreDto): MenuItem[] => {
    const hasDate = Boolean(chore.state.dueOn);
    const live = !chore.archivedAt && chore.state.status !== 'FINISHED';
    return [
      {
        label: 'Check off another way',
        icon: <Users aria-hidden size={16} />,
        disabled: !online || !live,
        onSelect: () => actions.openCheckOff(chore),
      },
      {
        label: chore.state.snoozedUntil ? 'Snooze again' : 'Snooze',
        icon: <AlarmClock aria-hidden size={16} />,
        disabled: !online || !live || !hasDate,
        onSelect: () => actions.openSnooze(chore),
      },
      ...(chore.state.snoozedUntil
        ? [
            {
              label: 'Stop snoozing',
              icon: <AlarmClockOff aria-hidden size={16} />,
              disabled: !online,
              onSelect: () => actions.stopSnoozing(chore),
            },
          ]
        : []),
      {
        label: 'Skip this time',
        icon: <SkipForward aria-hidden size={16} />,
        disabled: !online || !live || !hasDate || chore.repeatKind === 'ONE_TIME',
        onSelect: () => actions.skip(chore),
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
            highlight={highlights?.get(chore.id)}
            showLastDone={showLastDone}
            canAct={online}
            checking={actions.isBusy(chore.id)}
            onCheck={() => actions.checkOff(chore)}
            menuItems={menuFor(chore)}
          />
        ))}
      </ul>
      {footer}
    </>
  );
}
