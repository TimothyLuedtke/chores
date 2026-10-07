import { Injectable } from '@nestjs/common';
import { Clock } from '../../src/common/clock.js';

/** 3 p.m. UTC on Wednesday October 7, 2026: mid-morning in US time zones. */
export const DEFAULT_NOW = '2026-10-07T15:00:00.000Z';

/**
 * A clock tests can set. Each reading is one millisecond after the last, so
 * records made in quick succession still have a definite order, as they do
 * with a real clock.
 */
@Injectable()
export class FakeClock extends Clock {
  private current = new Date(DEFAULT_NOW);

  override now(): Date {
    const reading = new Date(this.current);
    this.current = new Date(this.current.getTime() + 1);
    return reading;
  }

  /** Sets the time. A bare date means noon UTC on that day. */
  set(value: string): void {
    this.current = new Date(value.length === 10 ? `${value}T12:00:00.000Z` : value);
  }

  /** Moves the time forward. */
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }

  reset(): void {
    this.current = new Date(DEFAULT_NOW);
  }
}
