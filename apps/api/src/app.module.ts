import { existsSync } from 'node:fs';
import path from 'node:path';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ThrottlerModule } from '@nestjs/throttler';
import { CommonModule } from './common/common.module.js';
import { CleanInputGuard } from './common/guards/clean-input.guard.js';
import { CsrfGuard } from './common/guards/csrf.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { SessionGuard } from './common/guards/session.guard.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { AppConfigModule } from './config/app-config.module.js';
import { AppConfig } from './config/app-config.service.js';
import { ActivityModule } from './modules/activity/activity.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { FeedbackModule } from './modules/feedback/feedback.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChoresModule } from './modules/chores/chores.module.js';
import { GoogleCalendarModule } from './modules/google-calendar/google-calendar.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { HouseholdsModule } from './modules/households/households.module.js';
import { ListsModule } from './modules/lists/lists.module.js';
import { LiveModule } from './modules/live/live.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { TimeModule } from './modules/time/time.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ViewsModule } from './modules/views/views.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    CommonModule,
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    // Applied only where a route uses ThrottlerGuard: sign-in, sign-up, and token lookups.
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => [{ ttl: 60_000, limit: config.authRateLimit }],
    }),
    // Serves the built web app from the same origin as the API. Unknown paths
    // fall back to index.html so client-side routes survive a reload.
    ServeStaticModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        const rootPath = config.webDistPath ?? path.resolve(import.meta.dirname, '../../web/dist');
        if (!existsSync(path.join(rootPath, 'index.html'))) return [];
        return [
          {
            rootPath,
            exclude: ['/api/{*path}', '/socket.io/{*path}'],
            serveStaticOptions: {
              setHeaders: (res: { setHeader(name: string, value: string): void }, file: string) => {
                // Hashed assets never change. Everything else is checked each time,
                // so a new version of the app is picked up straight away.
                const immutable = file.includes(`${path.sep}assets${path.sep}`);
                res.setHeader(
                  'Cache-Control',
                  immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
                );
              },
            },
          },
        ];
      },
    }),
    AuthModule,
    HouseholdsModule,
    ListsModule,
    ProjectsModule,
    TimeModule,
    ChoresModule,
    ActivityModule,
    ViewsModule,
    ReportsModule,
    LiveModule,
    GoogleCalendarModule,
    AssistantModule,
    FeedbackModule,
    MaintenanceModule,
    HealthModule,
  ],
  providers: [
    // Order matters: the session guard attaches the member the others read.
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: CleanInputGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule {}
