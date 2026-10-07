import type { ISODate } from '@chores/shared';
import { sha256 } from '../../common/crypto.js';
import { addDays } from '../../engine/index.js';
import type { CalendarEventInput } from './google-api.js';

/** How many days past today the daily summaries cover. Widen it to see further ahead. */
export const SUMMARY_DAYS_AHEAD = 7;

export interface PlanChore {
  id: string;
  name: string;
  notes: string | null;
  estimatedMinutes: number | null;
  onCalendar: boolean;
}

/** One time a chore is due, as the scheduling engine sees it. */
export interface PlanOccurrence {
  chore: PlanChore;
  /** The effective due date, after snooze and away. */
  date: ISODate;
  /** Whose turn it is. Null when it is open to anyone. */
  turnMemberId: string | null;
  /** True for the chore's current occurrence, false for a projected repeat. */
  current: boolean;
}

/** An event the member's Chores calendar should hold. */
export interface WantedEvent {
  /** `SUMMARY:<date>` or `CHORE:<choreId>`: what the event is for. */
  key: string;
  kind: 'SUMMARY' | 'CHORE';
  choreId: string | null;
  event: CalendarEventInput;
  /** Changes when the event's date, title, or description changes. */
  hash: string;
}

export interface PlanInput {
  memberId: string;
  today: ISODate;
  occurrences: PlanOccurrence[];
  summaryEnabled: boolean;
  eventsEnabled: boolean;
  /** The app's public URL, linked from each event. */
  appUrl: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (date: ISODate) =>
  `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
const minutes = (value: number | null) => (value === null ? '' : ` (${value} min)`);

function wanted(
  key: string,
  kind: WantedEvent['kind'],
  choreId: string | null,
  event: CalendarEventInput,
): WantedEvent {
  return {
    key,
    kind,
    choreId,
    event,
    hash: sha256(`${event.date}\n${event.title}\n${event.description}`),
  };
}

/**
 * Works out every event a member's Chores calendar should hold. Pure: the
 * sync compares this list with what it last wrote and sends the differences.
 *
 * - A daily summary for today and each of the next seven days that has
 *   chores. Overdue chores roll into today's summary.
 * - One event for the next occurrence of each chore flagged "On calendar"
 *   that is this member's turn, or open to anyone. An overdue one moves to
 *   today.
 */
export function buildWantedEvents(input: PlanInput): WantedEvent[] {
  const { memberId, today, occurrences, appUrl } = input;
  const events: WantedEvent[] = [];
  const relevant = occurrences.filter(
    (o) => o.turnMemberId === memberId || o.turnMemberId === null,
  );
  const byName = (a: PlanOccurrence, b: PlanOccurrence) => a.chore.name.localeCompare(b.chore.name);

  if (input.summaryEnabled) {
    const lastDay = addDays(today, SUMMARY_DAYS_AHEAD);
    for (let day = today; day <= lastDay; day = addDays(day, 1)) {
      // An overdue chore still needs doing, so it shows on today's summary.
      const onDay = relevant.filter((o) => (o.date < today ? today : o.date) === day).sort(byName);
      const mine = onDay.filter((o) => o.turnMemberId === memberId);
      const anyone = onDay.filter((o) => o.turnMemberId === null);
      if (mine.length === 0 && anyone.length === 0) continue;

      const line = (o: PlanOccurrence) =>
        `• ${o.chore.name}${minutes(o.chore.estimatedMinutes)}${
          o.date < today ? `, overdue since ${shortDate(o.date)}` : ''
        }`;
      const total = mine.reduce((sum, o) => sum + (o.chore.estimatedMinutes ?? 0), 0);
      const title =
        mine.length > 0
          ? `Chores: ${mine.length}${total > 0 ? `, ${total} min` : ''}`
          : `Chores: ${anyone.length} open to anyone`;

      const sections: string[] = [];
      if (mine.length > 0) sections.push(mine.map(line).join('\n'));
      if (anyone.length > 0) sections.push(['Open to anyone:', ...anyone.map(line)].join('\n'));
      sections.push(appUrl);

      events.push(
        wanted(`SUMMARY:${day}`, 'SUMMARY', null, {
          date: day,
          title,
          description: sections.join('\n\n'),
        }),
      );
    }
  }

  if (input.eventsEnabled) {
    for (const occurrence of relevant.filter((o) => o.current && o.chore.onCalendar).sort(byName)) {
      const { chore } = occurrence;
      const overdue = occurrence.date < today;
      const parts: string[] = [];
      if (chore.notes) parts.push(chore.notes);
      if (chore.estimatedMinutes !== null) parts.push(`About ${chore.estimatedMinutes} min`);
      if (overdue) parts.push(`Overdue since ${shortDate(occurrence.date)}`);
      parts.push(`${appUrl}/chores/${chore.id}`);

      events.push(
        wanted(`CHORE:${chore.id}`, 'CHORE', chore.id, {
          date: overdue ? today : occurrence.date,
          title: overdue ? `Overdue: ${chore.name}` : chore.name,
          description: parts.join('\n\n'),
        }),
      );
    }
  }

  return events;
}
