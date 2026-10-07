import { Module } from '@nestjs/common';
import { ChoresModule } from '../chores/chores.module.js';
import { CalendarSyncService } from './calendar-sync.service.js';
import { GOOGLE_API } from './google-api.js';
import { GoogleCalendarController } from './google-calendar.controller.js';
import { GoogleCalendarService } from './google-calendar.service.js';
import { GoogleHttpApi } from './google-http-api.js';
import { SyncQueue } from './sync-queue.service.js';
import { SyncWorker } from './sync-worker.service.js';

/**
 * The Google sign-in flow, each member's connection settings, the sync, the
 * worker that runs it, and the daily run.
 */
@Module({
  imports: [ChoresModule],
  controllers: [GoogleCalendarController],
  providers: [
    { provide: GOOGLE_API, useClass: GoogleHttpApi },
    GoogleCalendarService,
    CalendarSyncService,
    SyncQueue,
    SyncWorker,
  ],
})
export class GoogleCalendarModule {}
