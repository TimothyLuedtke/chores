import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ChartGantt, Check, TriangleAlert } from 'lucide-react';
import type { CalendarEntryDto, CalendarStepDto, ISODate, MemberDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { formatMinutes, namesOf } from '@/lib/describe';
import { TONE_CLASSES, toneFor } from '@/lib/members';
import { useStepLink } from '@/features/projects/ComingUp';

/**
 * What the calendar shows: a chore's entry, or a project step planned for a
 * day, put in the same shape so every view lays them out alike. A step not
 * yet done is due, or late once its day has passed; a done one is done.
 */
export type CalendarItem = CalendarEntryDto & { step?: CalendarStepDto };

export function stepItem(step: CalendarStepDto, today: ISODate): CalendarItem {
  return {
    kind: step.done ? 'COMPLETED' : 'DUE',
    date: step.date,
    choreId: step.stepId,
    choreName: step.stepName,
    areaId: step.areaId,
    projectId: step.projectId,
    tagIds: step.tagIds,
    estimatedMinutes: step.estimatedMinutes,
    frequency: null,
    assignmentKind: step.memberIds.length > 0 ? 'FIXED' : 'ANYONE',
    memberIds: step.memberIds,
    status: step.done
      ? null
      : step.date < today
        ? 'OVERDUE'
        : step.date === today
          ? 'DUE_TODAY'
          : 'UPCOMING',
    completionId: null,
    step,
  };
}

/** A chore opens its page; a step opens its project, here or in Projects. */
function ItemLink({
  entry,
  className,
  children,
  label,
  title,
}: {
  entry: CalendarItem;
  className?: string;
  children: ReactNode;
  label?: string;
  title?: string;
}) {
  const stepLink = useStepLink();
  const link = entry.step
    ? stepLink({ id: entry.step.stepId, projectId: entry.step.projectId })
    : { to: `/chores/${entry.choreId}` };
  return link.to ? (
    <Link to={link.to} aria-label={label} title={title} className={className}>
      {children}
    </Link>
  ) : (
    <a href={link.href} aria-label={label} title={title} className={className}>
      {children}
    </a>
  );
}

/** A small mark that says "a project step", so steps read apart from chores. */
function StepMark({ entry }: { entry: CalendarItem }) {
  return entry.step ? <ChartGantt aria-hidden size={12} className="shrink-0" /> : null;
}

/** A stable key: one chore can appear several times in a range. */
export const entryKey = (entry: CalendarItem) =>
  `${entry.step ? 'step' : entry.kind}:${entry.choreId}:${entry.date}:${entry.completionId ?? ''}`;

const KIND_WORD: Record<CalendarEntryDto['kind'], string> = {
  DUE: 'Due',
  COMPLETED: 'Done',
  PROJECTED: 'Expected',
};

export function entryClasses(entry: CalendarEntryDto): string {
  if (entry.kind === 'COMPLETED') return 'bg-celadon-wash text-celadon';
  if (entry.kind === 'PROJECTED') return 'border border-dashed border-line-strong text-ink-soft';
  return entry.status === 'OVERDUE' ? 'bg-iron-wash text-iron' : 'bg-cobalt-wash text-cobalt';
}

/** A solid colour for the small marks on a phone's month grid, and for the key. */
export function markClasses(entry: Pick<CalendarEntryDto, 'kind' | 'status'>): string {
  // Shape as well as colour: a late mark is a square, the others are bars.
  if (entry.kind === 'COMPLETED') return 'w-2.5 rounded-full bg-celadon';
  if (entry.kind === 'PROJECTED') return 'w-2.5 rounded-full border border-ink-faint';
  return entry.status === 'OVERDUE'
    ? 'w-1.5 rounded-[1px] bg-iron'
    : 'w-2.5 rounded-full bg-cobalt';
}

/**
 * A dot in each person's colour. Hollow when the chore is open to anyone. A
 * late chore gets a warning mark and a finished one a tick, so neither is
 * told apart by colour alone.
 */
function WhoDots({ entry, members }: { entry: CalendarItem; members: MemberDto[] }) {
  if (entry.kind === 'COMPLETED')
    return <Check aria-hidden size={12} strokeWidth={3.5} className="shrink-0" />;
  if (entry.status === 'OVERDUE')
    return <TriangleAlert aria-hidden size={12} strokeWidth={2.5} className="shrink-0" />;
  if (entry.memberIds.length === 0) {
    return (
      <span aria-hidden className="size-2 shrink-0 rounded-full border-[1.5px] border-current" />
    );
  }
  return (
    <span aria-hidden className="flex shrink-0 -space-x-0.5">
      {entry.memberIds.slice(0, 3).map((id) => (
        <span
          key={id}
          className={cn('size-2 rounded-full', TONE_CLASSES[toneFor(id, members)].solid)}
        />
      ))}
    </span>
  );
}

function spokenLabel(entry: CalendarItem, members: MemberDto[]): string {
  const who = entry.memberIds.length > 0 ? namesOf(entry.memberIds, members) : 'anyone';
  const late = entry.status === 'OVERDUE' ? ', late' : '';
  if (entry.step) {
    return `Step${entry.step.done ? ' done' : ''}: ${entry.choreName}, in ${entry.step.projectName}, ${who}${late}`;
  }
  return `${KIND_WORD[entry.kind]}: ${entry.choreName}, ${who}${late}`;
}

/** One line in a month cell: as small as it can be and still be read. */
export function EntryPill({ entry, members }: { entry: CalendarItem; members: MemberDto[] }) {
  return (
    <ItemLink
      entry={entry}
      label={spokenLabel(entry, members)}
      title={entry.step ? `${entry.choreName}, ${entry.step.projectName}` : entry.choreName}
      className={cn(
        'relative z-10 flex h-[1.375rem] items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium hover:brightness-95',
        entryClasses(entry),
      )}
    >
      <WhoDots entry={entry} members={members} />
      <StepMark entry={entry} />
      <span className="truncate">{entry.choreName}</span>
    </ItemLink>
  );
}

function entryDetail(entry: CalendarItem, members: MemberDto[]): string {
  const who = entry.memberIds.length > 0 ? namesOf(entry.memberIds, members) : 'Anyone';
  if (entry.step) {
    const state = entry.step.done ? ', done' : entry.status === 'OVERDUE' ? ', late' : '';
    return `${entry.step.projectName} · ${who}${state}`;
  }
  if (entry.kind === 'COMPLETED') return `Done by ${who}`;
  if (entry.kind === 'PROJECTED') return `${who}, expected`;
  return entry.status === 'OVERDUE' ? `${who}, late` : who;
}

const ROW_TONE: Record<CalendarEntryDto['kind'], string> = {
  DUE: 'text-ink',
  COMPLETED: 'text-celadon',
  PROJECTED: 'text-ink-soft',
};

/** A full row with a hairline under it, for the day list and the agenda. */
export function EntryRow({
  entry,
  members,
  dueNote,
}: {
  entry: CalendarItem;
  members: MemberDto[];
  /** Shown at the right in place of the minutes: how late, for the list of late chores. */
  dueNote?: string;
}) {
  const late = entry.status === 'OVERDUE';
  return (
    <li className="border-b border-line">
      <ItemLink
        entry={entry}
        className={cn(
          'group flex min-h-13 items-center gap-3 py-1.5',
          late ? 'text-iron' : ROW_TONE[entry.kind],
        )}
      >
        <span className="flex w-4 shrink-0 justify-center">
          <WhoDots entry={entry} members={members} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 truncate font-medium group-hover:underline group-hover:underline-offset-4">
            <StepMark entry={entry} />
            <span className="truncate">{entry.choreName}</span>
          </span>
          <span className={cn('block truncate text-sm', late ? 'text-iron' : 'text-ink-faint')}>
            {entryDetail(entry, members)}
          </span>
        </span>
        {dueNote ? (
          <span className="tabular shrink-0 text-sm font-semibold">{dueNote}</span>
        ) : entry.estimatedMinutes ? (
          <span className="tabular shrink-0 text-sm text-ink-faint">
            {formatMinutes(entry.estimatedMinutes)}
          </span>
        ) : null}
      </ItemLink>
    </li>
  );
}

/** A tinted block for a narrow column, where the name may need two lines. */
export function EntryBlock({ entry, members }: { entry: CalendarItem; members: MemberDto[] }) {
  return (
    <li>
      <ItemLink
        entry={entry}
        className={cn('block rounded-md px-2 py-1.5 hover:brightness-95', entryClasses(entry))}
      >
        <span className="line-clamp-2 text-sm leading-snug font-medium">
          {entry.step ? (
            <ChartGantt aria-hidden size={12} className="mr-1 inline align-[-1px]" />
          ) : null}
          {entry.choreName}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs">
          <WhoDots entry={entry} members={members} />
          <span className="min-w-0 flex-1 truncate">{entryDetail(entry, members)}</span>
        </span>
      </ItemLink>
    </li>
  );
}

export function Legend({
  showCompleted,
  showProjected,
  showSteps = false,
}: {
  showCompleted: boolean;
  showProjected: boolean;
  /** Whether project steps can be among what is shown. */
  showSteps?: boolean;
}) {
  const item = (mark: string, label: string) => (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={cn('h-2', mark)} />
      {label}
    </li>
  );
  return (
    <ul aria-label="Key" className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
      {item('w-4 rounded-full bg-cobalt', 'Due')}
      {item('w-2 rounded-[1px] bg-iron', 'Late')}
      {showCompleted ? item('w-4 rounded-full bg-celadon', 'Done') : null}
      {showProjected
        ? item('w-4 rounded-full border border-ink-faint', 'Expected later, if the schedule holds')
        : null}
      {showSteps ? (
        <li className="flex items-center gap-1.5">
          <ChartGantt aria-hidden size={12} />A project step
        </li>
      ) : null}
    </ul>
  );
}
