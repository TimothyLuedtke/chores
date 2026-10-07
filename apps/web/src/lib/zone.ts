import type { ISODate } from '@chores/shared';

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Today's date in a time zone, as `YYYY-MM-DD`. The server is the authority
 * on what day it is for a household. This is only used to notice that the day
 * has probably changed, so the app knows to ask again.
 */
export function todayInZone(timezone: string, now: Date = new Date()): ISODate | null {
  try {
    let formatter = formatters.get(timezone);
    if (!formatter) {
      // The Canadian English format is YYYY-MM-DD.
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      formatters.set(timezone, formatter);
    }
    const text = formatter.format(now);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  } catch {
    return null;
  }
}
