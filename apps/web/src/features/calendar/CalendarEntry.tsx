import { Link } from 'react-router';
import { Check, TriangleAlert } from 'lucide-react';
import type { CalendarEntryDto, MemberDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import { formatMinutes, namesOf } from '@/lib/describe';
import { TONE_CLASSES, toneFor } from '@/lib/members';

/** A stable key: one chore can appear several times in a range. */
export const entryKey = (entry: CalendarEntryDto) =>
  `${entry.kind}:${entry.choreId}:${entry.date}:${entry.completionId ?? ''}`;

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
function WhoDots({ entry, members }: { entry: CalendarEntryDto; members: MemberDto[] }) {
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

function spokenLabel(entry: CalendarEntryDto, members: MemberDto[]): string {
  const who = entry.memberIds.length > 0 ? namesOf(entry.memberIds, members) : 'anyone';
  const late = entry.status === 'OVERDUE' ? ', late' : '';
  return `${KIND_WORD[entry.kind]}: ${entry.choreName}, ${who}${late}`;
}

/** One line in a month cell: as small as it can be and still be read. */
export function EntryPill({ entry, members }: { entry: CalendarEntryDto; members: MemberDto[] }) {
  return (
    <Link
      to={`/chores/${entry.choreId}`}
      aria-label={spokenLabel(entry, members)}
      title={entry.choreName}
      className={cn(
        'relative z-10 flex h-[1.375rem] items-center gap-1 rounded-[5px] px-1.5 text-xs font-medium hover:brightness-95',
        entryClasses(entry),
      )}
    >
      <WhoDots entry={entry} members={members} />
      <span className="truncate">{entry.choreName}</span>
    </Link>
  );
}

function entryDetail(entry: CalendarEntryDto, members: MemberDto[]): string {
  const who = entry.memberIds.length > 0 ? namesOf(entry.memberIds, members) : 'Anyone';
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
  entry: CalendarEntryDto;
  members: MemberDto[];
  /** Shown at the right in place of the minutes: how late, for the list of late chores. */
  dueNote?: string;
}) {
  const late = entry.status === 'OVERDUE';
  return (
    <li className="border-b border-line">
      <Link
        to={`/chores/${entry.choreId}`}
        className={cn(
          'group flex min-h-13 items-center gap-3 py-1.5',
          late ? 'text-iron' : ROW_TONE[entry.kind],
        )}
      >
        <span className="flex w-4 shrink-0 justify-center">
          <WhoDots entry={entry} members={members} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium group-hover:underline group-hover:underline-offset-4">
            {entry.choreName}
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
      </Link>
    </li>
  );
}

/** A tinted block for a narrow column, where the name may need two lines. */
export function EntryBlock({ entry, members }: { entry: CalendarEntryDto; members: MemberDto[] }) {
  return (
    <li>
      <Link
        to={`/chores/${entry.choreId}`}
        className={cn('block rounded-md px-2 py-1.5 hover:brightness-95', entryClasses(entry))}
      >
        <span className="line-clamp-2 text-sm leading-snug font-medium">{entry.choreName}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs">
          <WhoDots entry={entry} members={members} />
          <span className="min-w-0 flex-1 truncate">{entryDetail(entry, members)}</span>
        </span>
      </Link>
    </li>
  );
}

export function Legend({
  showCompleted,
  showProjected,
}: {
  showCompleted: boolean;
  showProjected: boolean;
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
    </ul>
  );
}
