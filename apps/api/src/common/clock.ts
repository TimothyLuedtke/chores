import { Injectable } from '@nestjs/common';
import type { ISODate } from '@chores/shared';
import { todayInZone } from './dates.js';

/**
 * The only source of the current time. Services use this and never call
 * `new Date()` directly, so tests can set the date.
 */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }

  /** Today's date for a household, in its own time zone. */
  today(timezone: string): ISODate {
    return todayInZone(timezone, this.now());
  }
}
