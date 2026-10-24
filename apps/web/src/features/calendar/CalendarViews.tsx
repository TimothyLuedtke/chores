import type { ISODate, MemberDto } from '@chores/shared';
import { cn } from '@/lib/cn';
import {
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  addDays,
  dueLabel,
  eachDay,
  formatDate,
  isoWeekday,
} from '@/lib/dates';
import { plural } from '@/lib/describe';
import {
  EntryBlock,
  EntryPill,
  EntryRow,
  entryKey,
  markClasses,
  type CalendarItem,
} from './CalendarEntry';

export type EntriesByDate = Map<ISODate, CalendarItem[]>;

const KIND_ORDER = { DUE: 0, PROJECTED: 1, COMPLETED: 2 } as const;

export function groupByDate(entries: CalendarItem[]): EntriesByDate {
  const groups: EntriesByDate = new Map();
  for (const entry of entries) groups.set(entry.date, [...(groups.get(entry.date) ?? []), entry]);
  for (const list of groups.values()) {
    list.sort(
      (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.choreName.localeCompare(b.choreName),
    );
  }
  return groups;
}

const MAX_PILLS = 3;

/** A month as a grid of weeks. On a phone each day shows marks, and pressing a day lists its chores below. */
export function MonthGrid({
  from,
  to,
  month,
  today,
  byDate,
  members,
  selected,
  onSelect,
}: {
  from: ISODate;
  to: ISODate;
  /** `YYYY-MM` of the month in view. Days outside it are dimmed. */
  month: string;
  today: ISODate;
  byDate: EntriesByDate;
  members: MemberDto[];
  selected: ISODate | null;
  onSelect: (date: ISODate) => void;
}) {
  const days = eachDay(from, to);
  const firstWeekday = isoWeekday(from);
  return (
    <div>
      <div
        aria-hidden
        className="grid grid-cols-7 border-b border-line-strong pb-1.5 text-center text-xs font-semibold text-ink-soft"
      >
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i}>{WEEKDAY_SHORT[(firstWeekday - 1 + i) % 7]}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((date) => {
          const entries = byDate.get(date) ?? [];
          const outside = date.slice(0, 7) !== month;
          const isToday = date === today;
          const isSelected = date === selected;
          return (
            <div
              key={date}
              className={cn(
                'relative min-h-16 border-b border-line p-1 sm:min-h-28 sm:border-r sm:[&:nth-child(7n)]:border-r-0',
                outside && 'bg-sunken/60',
                isSelected && 'bg-cobalt-wash/60',
              )}
            >
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={`${formatDate(date, 'full')}, ${entries.length === 0 ? 'nothing' : plural(entries.length, 'entry', 'entries')}`}
                onClick={() => onSelect(date)}
                className="absolute inset-0 rounded-sm focus-visible:outline-offset-[-2px]"
              />
              <div className="flex justify-center sm:justify-start">
                <span
                  className={cn(
                    'tabular inline-flex size-7 items-center justify-center rounded-full text-sm',
                    isToday
                      ? 'bg-cobalt font-semibold text-on-cobalt'
                      : outside
                        ? 'text-ink-faint'
                        : 'text-ink',
                  )}
                >
                  {formatDate(date, 'dayNumber')}
                </span>
              </div>
              {/* Phone: marks only. */}
              {entries.length > 0 ? (
                <div aria-hidden className="mt-1 flex flex-wrap justify-center gap-0.5 sm:hidden">
                  {entries.slice(0, 4).map((entry) => (
                    <span key={entryKey(entry)} className={cn('h-1.5', markClasses(entry))} />
                  ))}
                  {entries.length > 4 ? (
                    <span className="text-[0.625rem] leading-[0.4rem] text-ink-faint">+</span>
                  ) : null}
                </div>
              ) : null}
              {/* Wider screens: the chores themselves. */}
              <div className="mt-1 hidden flex-col gap-0.5 sm:flex">
                {entries.slice(0, MAX_PILLS).map((entry) => (
                  <EntryPill key={entryKey(entry)} entry={entry} members={members} />
                ))}
                {entries.length > MAX_PILLS ? (
                  <span className="px-1.5 text-xs font-medium text-ink-soft">
                    {entries.length - MAX_PILLS} more
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The chores of one day, listed in full. */
export function DayList({
  date,
  today,
  entries,
  members,
}: {
  date: ISODate;
  today: ISODate;
  entries: CalendarItem[];
  members: MemberDto[];
}) {
  const title = `${date === today ? 'Today, ' : ''}${formatDate(date, 'full')}`;
  return (
    <section aria-label={title} aria-live="polite" className="mt-6">
      <h2 className="border-b-2 border-ink pb-1.5 text-lg">{title}</h2>
      {entries.length === 0 ? (
        <p className="py-4 text-ink-soft">Nothing on this day with these filters.</p>
      ) : (
        <ul>
          {entries.map((entry) => (
            <EntryRow key={entryKey(entry)} entry={entry} members={members} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Chores and steps that were due before the days in view and are still not done. */
export function LateList({
  entries,
  today,
  members,
}: {
  entries: CalendarItem[];
  today: ISODate;
  members: MemberDto[];
}) {
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.choreName.localeCompare(b.choreName),
  );
  return (
    <section aria-label="Late" className="mt-5">
      <h2 className="flex items-baseline justify-between border-b-2 border-iron pb-1.5 text-lg text-iron">
        Late
        <span className="tabular text-sm font-normal">
          {plural(sorted.length, sorted.some((entry) => entry.step) ? 'thing' : 'chore')}
        </span>
      </h2>
      <ul>
        {sorted.map((entry) => (
          <EntryRow
            key={entryKey(entry)}
            entry={entry}
            members={members}
            dueNote={dueLabel(entry.date, today)}
          />
        ))}
      </ul>
    </section>
  );
}

/** Seven days side by side on a wide screen, and one after another on a phone. */
export function WeekView({
  from,
  today,
  byDate,
  members,
}: {
  from: ISODate;
  today: ISODate;
  byDate: EntriesByDate;
  members: MemberDto[];
}) {
  const days = eachDay(from, addDays(from, 6));
  return (
    <div className="grid gap-x-2 gap-y-5 lg:grid-cols-7">
      {days.map((date) => {
        const entries = byDate.get(date) ?? [];
        const isToday = date === today;
        return (
          <section key={date} aria-label={formatDate(date, 'full')} className="min-w-0">
            <h2
              className={cn(
                'flex items-baseline gap-2 border-b-2 pb-1 text-base lg:flex-col lg:gap-0',
                isToday ? 'border-cobalt text-cobalt' : 'border-ink',
              )}
            >
              <span>{WEEKDAY_NAMES[isoWeekday(date) - 1]}</span>
              <span className="tabular text-sm font-normal text-ink-soft">
                {formatDate(date, 'short')}
              </span>
            </h2>
            {entries.length === 0 ? (
              <p className="py-2 text-sm text-ink-faint">Nothing</p>
            ) : (
              <>
                {/* Stacked days read as rows. Side by side, each day is a narrow column of blocks. */}
                <ul className="lg:hidden">
                  {entries.map((entry) => (
                    <EntryRow key={entryKey(entry)} entry={entry} members={members} />
                  ))}
                </ul>
                <ul className="mt-2 hidden flex-col gap-1.5 lg:flex">
                  {entries.map((entry) => (
                    <EntryBlock key={entryKey(entry)} entry={entry} members={members} />
                  ))}
                </ul>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** A plain list of the days that have something on them. */
export function AgendaView({
  today,
  byDate,
  members,
}: {
  today: ISODate;
  byDate: EntriesByDate;
  members: MemberDto[];
}) {
  const dates = [...byDate.keys()].sort();
  if (dates.length === 0) {
    return <p className="py-6 text-ink-soft">Nothing in these four weeks with these filters.</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      {dates.map((date) => (
        <section
          key={date}
          aria-label={formatDate(date, 'full')}
          className="grid gap-x-5 gap-y-2 sm:grid-cols-[9rem_1fr]"
        >
          <h2
            className={cn(
              'border-t-2 pt-1.5 text-base',
              date === today ? 'border-cobalt text-cobalt' : 'border-ink',
            )}
          >
            {date === today ? 'Today' : WEEKDAY_NAMES[isoWeekday(date) - 1]}
            <span className="tabular ml-2 text-sm font-normal text-ink-soft sm:ml-0 sm:block">
              {formatDate(date, 'short')}
            </span>
          </h2>
          <ul className="sm:border-t sm:border-line">
            {(byDate.get(date) ?? []).map((entry) => (
              <EntryRow key={entryKey(entry)} entry={entry} members={members} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
