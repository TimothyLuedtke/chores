import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { ISODate, TimeEntryDto } from '@chores/shared';
import { useHouseholdLists, useSession } from '@/lib/data';
import { agoLabel } from '@/lib/dates';
import { formatMinutes } from '@/lib/describe';
import { Avatar } from '@/components/Avatar';
import { TimeEntrySheet } from './TimeEntrySheet';
import { formatTimeOfDay, zonedParts } from './time';

/** Entries grouped by the household-local day they started, newest first. */
export function byDay(entries: TimeEntryDto[], timezone: string) {
  const days = new Map<ISODate, TimeEntryDto[]>();
  for (const entry of entries) {
    const day = zonedParts(entry.startedAt, timezone).date;
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({
      day,
      entries: items,
      minutes: items.reduce((sum, e) => sum + e.minutes, 0),
    }));
}

/**
 * Time entries by day: who, when, how long, and on what. Pressing one opens
 * it to correct. Entries the server stopped are marked until corrected.
 */
export function TimeEntryList({
  entries,
  showProject,
}: {
  entries: TimeEntryDto[];
  /** On the timesheet, each entry names its project. */
  showProject: boolean;
}) {
  const { household, today } = useSession();
  const lists = useHouseholdLists();
  const [open, setOpen] = useState<TimeEntryDto | null>(null);
  const tz = household.timezone;

  return (
    <>
      {byDay(entries, tz).map((group) => (
        <div key={group.day} className="mt-4">
          <h3 className="flex items-baseline justify-between border-b border-line pb-1 text-sm font-semibold text-ink-soft">
            <span>{agoLabel(group.day, today)}</span>
            <span className="tabular">{formatMinutes(group.minutes)}</span>
          </h3>
          <ul>
            {group.entries.map((entry) => {
              const member = lists.members.find((m) => m.id === entry.memberId);
              const what = [showProject ? lists.projectName(entry.projectId) : null, entry.stepName]
                .filter(Boolean)
                .join(' · ');
              return (
                <li key={entry.id} className="border-b border-line">
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left hover:bg-sunken"
                    onClick={() => setOpen(entry)}
                  >
                    {member ? <Avatar member={member} members={lists.members} /> : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {what || 'The project as a whole'}
                      </span>
                      <span className="tabular block truncate text-sm text-ink-soft">
                        {formatTimeOfDay(entry.startedAt, tz)} –{' '}
                        {entry.endedAt ? formatTimeOfDay(entry.endedAt, tz) : 'now'}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </span>
                    </span>
                    {entry.needsReview ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ochre-wash px-2 py-0.5 text-xs font-semibold text-ochre">
                        <TriangleAlert aria-hidden size={14} />
                        Check
                      </span>
                    ) : null}
                    <span className="tabular shrink-0 text-sm font-medium">
                      {entry.running ? 'Running' : formatMinutes(entry.minutes)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {open ? <TimeEntrySheet entry={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
