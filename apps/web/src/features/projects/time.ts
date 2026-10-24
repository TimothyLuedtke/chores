import type { ISODate } from '@chores/shared';

// Times are shown and entered in the household's time zone, the same one that
// decides which day an entry counts on. Usually that is this device's zone too.

const HOUR = 60 * 60 * 1000;

/** A running timer this long gets asked whether it is still going. */
export const TIMER_WARN_MS = 8 * HOUR;

/** How long a timer has run, on the server's clock. */
export function elapsedMs(startedAt: string, skewMs: number, now: number = Date.now()): number {
  return Math.max(0, now + skewMs - Date.parse(startedAt));
}

/** A stopwatch reading: "4:07" under an hour, "1:04:07" from then on. */
export function formatClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

const partFormatters = new Map<string, Intl.DateTimeFormat>();

function parts(instant: Date, timezone: string): Record<string, number> {
  let formatter = partFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partFormatters.set(timezone, formatter);
  }
  const out: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return out;
}

/** The household-local date and time of a moment: `{ date: '2026-10-24', time: '18:05' }`. */
export function zonedParts(iso: string, timezone: string): { date: ISODate; time: string } {
  const p = parts(new Date(iso), timezone);
  const two = (n: number | undefined) => String(n ?? 0).padStart(2, '0');
  return {
    date: `${p.year}-${two(p.month)}-${two(p.day)}`,
    time: `${two(p.hour)}:${two(p.minute)}`,
  };
}

/**
 * The moment a household-local date and time names, as an ISO string. Found
 * by guessing the zone's offset and correcting it, which settles in two steps
 * even across a change of clocks.
 */
export function zonedInstant(date: ISODate, time: string, timezone: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wall = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0);
  let guess = wall;
  for (let i = 0; i < 2; i += 1) {
    const p = parts(new Date(guess), timezone);
    const seen = Date.UTC(
      p.year ?? 1970,
      (p.month ?? 1) - 1,
      p.day ?? 1,
      (p.hour ?? 0) % 24,
      p.minute ?? 0,
    );
    guess += wall - seen;
  }
  return new Date(guess).toISOString();
}

const clockFormatters = new Map<string, Intl.DateTimeFormat>();

/** A time of day in the household's zone, such as "3:05 PM". */
export function formatTimeOfDay(iso: string, timezone: string): string {
  let formatter = clockFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    });
    clockFormatters.set(timezone, formatter);
  }
  return formatter.format(new Date(iso));
}
