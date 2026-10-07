import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../../common/clock.js';
import { decrypt } from '../../common/crypto.js';
import { dateToISO, isoToDate } from '../../common/dates.js';
import { AppConfig } from '../../config/app-config.service.js';
import { addDays, projectOccurrences } from '../../engine/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChoresService } from '../chores/chores.service.js';
import {
  buildWantedEvents,
  SUMMARY_DAYS_AHEAD,
  type PlanOccurrence,
  type WantedEvent,
} from './calendar-plan.js';
import { GOOGLE_API, GoogleApiError, type GoogleApi } from './google-api.js';

export const CALENDAR_NAME = 'Chores';

export interface SyncResult {
  added: number;
  changed: number;
  removed: number;
  /** A sentence for the settings screen. */
  detail: string;
}

/**
 * Keeps one member's Chores calendar in step with their chores, one way.
 *
 * A sync compares what should be on the calendar with what the app last
 * wrote, and sends only the differences. Running it twice in a row makes no
 * calls to Google the second time. The app never reads events to learn about
 * changes: an event moved or deleted in Google is put back by a full sync,
 * which rewrites every wanted event whatever its stored hash.
 */
@Injectable()
export class CalendarSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chores: ChoresService,
    private readonly clock: Clock,
    private readonly config: AppConfig,
    @Inject(GOOGLE_API) private readonly google: GoogleApi,
  ) {}

  async sync(connectionId: string, full: boolean): Promise<SyncResult> {
    const connection = await this.prisma.googleConnection.findUnique({
      where: { id: connectionId },
      include: { member: { include: { household: true } } },
    });
    if (!connection || !connection.member.isActive) {
      return { added: 0, changed: 0, removed: 0, detail: 'No longer connected.' };
    }
    const { member } = connection;
    const { household } = member;
    const accessToken = await this.google.accessToken(
      decrypt(connection.refreshTokenEnc, this.config.tokenEncryptionKey, 'google-refresh-token'),
    );

    const wanted = await this.wantedEvents(connection.id);

    let calendarId = connection.calendarId;
    if (!calendarId)
      calendarId = await this.createCalendar(connection.id, accessToken, household.timezone);

    try {
      return await this.apply(connection.id, calendarId, accessToken, wanted, full);
    } catch (error) {
      // The Chores calendar was deleted in Google: make it again and write everything.
      if (error instanceof CalendarGone) {
        await this.prisma.calendarEventLink.deleteMany({ where: { connectionId: connection.id } });
        calendarId = await this.createCalendar(connection.id, accessToken, household.timezone);
        return this.apply(connection.id, calendarId, accessToken, wanted, true);
      }
      throw error;
    }
  }

  /** Every event this connection's calendar should hold right now. */
  async wantedEvents(connectionId: string): Promise<WantedEvent[]> {
    const connection = await this.prisma.googleConnection.findUnique({
      where: { id: connectionId },
      include: { member: { include: { household: true } } },
    });
    if (!connection) return [];
    const { member } = connection;
    const scope = { householdId: member.householdId, timezone: member.household.timezone };
    const today = this.clock.today(scope.timezone);
    const horizon = addDays(today, SUMMARY_DAYS_AHEAD);

    const occurrences: PlanOccurrence[] = [];
    for (const { chore, facts } of await this.chores.loadAllWithFacts(scope)) {
      const { state } = chore;
      if (state.effectiveDueOn === null) continue;
      const planChore = {
        id: chore.id,
        name: chore.name,
        notes: chore.notes,
        estimatedMinutes: chore.estimatedMinutes,
        onCalendar: chore.onCalendar,
      };
      occurrences.push({
        chore: planChore,
        date: state.effectiveDueOn,
        turnMemberId: state.turnMemberId,
        current: true,
      });
      // The summaries look a week ahead, so repeats inside that week count too.
      for (const projected of projectOccurrences(facts.input, facts.state, horizon)) {
        occurrences.push({
          chore: planChore,
          date: projected.effectiveDueOn,
          turnMemberId: projected.turnMemberId,
          current: false,
        });
      }
    }

    return buildWantedEvents({
      memberId: member.id,
      today,
      occurrences,
      summaryEnabled: connection.summaryEnabled,
      eventsEnabled: connection.eventsEnabled,
      appUrl: this.config.appUrl,
    });
  }

  private async createCalendar(
    connectionId: string,
    accessToken: string,
    timezone: string,
  ): Promise<string> {
    const calendarId = await this.google.createCalendar(accessToken, {
      name: CALENDAR_NAME,
      timezone,
    });
    await this.prisma.googleConnection.update({
      where: { id: connectionId },
      data: { calendarId },
    });
    return calendarId;
  }

  /** Inserts, updates, and deletes events until the calendar matches the wanted set. */
  private async apply(
    connectionId: string,
    calendarId: string,
    accessToken: string,
    wanted: WantedEvent[],
    full: boolean,
  ): Promise<SyncResult> {
    const links = await this.prisma.calendarEventLink.findMany({ where: { connectionId } });
    const linkByKey = new Map(links.map((link) => [link.key, link]));
    const wantedKeys = new Set(wanted.map((w) => w.key));
    let added = 0;
    let changed = 0;
    let removed = 0;

    const insert = async (item: WantedEvent) => {
      const googleEventId = await this.calendarCall(() =>
        this.google.insertEvent(accessToken, calendarId, item.event),
      );
      await this.prisma.calendarEventLink.upsert({
        where: { connectionId_key: { connectionId, key: item.key } },
        create: {
          connectionId,
          kind: item.kind,
          key: item.key,
          choreId: item.choreId,
          eventDate: isoToDate(item.event.date),
          googleEventId,
          contentHash: item.hash,
        },
        update: { googleEventId, contentHash: item.hash, eventDate: isoToDate(item.event.date) },
      });
    };

    for (const item of wanted) {
      const link = linkByKey.get(item.key);
      if (!link) {
        await insert(item);
        added += 1;
        continue;
      }
      const sameContent =
        link.contentHash === item.hash && dateToISO(link.eventDate) === item.event.date;
      if (sameContent && !full) continue;
      try {
        await this.google.updateEvent(accessToken, calendarId, link.googleEventId, item.event);
        await this.prisma.calendarEventLink.update({
          where: { id: link.id },
          data: { contentHash: item.hash, eventDate: isoToDate(item.event.date) },
        });
        // A full sync rewrites events that have not changed. Only real changes are counted.
        if (!sameContent) changed += 1;
      } catch (error) {
        // The event is missing in Google, so put it back. If the insert fails
        // the same way, the whole calendar is gone.
        if (!(error instanceof GoogleApiError) || error.kind !== 'NOT_FOUND') throw error;
        await insert(item);
        changed += 1;
      }
    }

    for (const link of links) {
      if (wantedKeys.has(link.key)) continue;
      try {
        await this.google.deleteEvent(accessToken, calendarId, link.googleEventId);
      } catch (error) {
        // Already gone in Google is as good as deleted.
        if (!(error instanceof GoogleApiError) || error.kind !== 'NOT_FOUND') throw error;
      }
      await this.prisma.calendarEventLink.delete({ where: { id: link.id } });
      removed += 1;
    }

    const onCalendar = wanted.length;
    return {
      added,
      changed,
      removed,
      detail: `${onCalendar} on the calendar: ${added} added, ${changed} changed, ${removed} removed.`,
    };
  }

  /** An insert that finds no calendar means the calendar itself is gone. */
  private async calendarCall<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof GoogleApiError && error.kind === 'NOT_FOUND') throw new CalendarGone();
      throw error;
    }
  }
}

class CalendarGone extends Error {}
