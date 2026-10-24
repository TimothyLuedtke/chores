import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppConfig } from './config/app-config.service.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { createValidationPipe } from './common/validation.js';

export const API_PREFIX = 'api/v1';

/**
 * Everything the app needs between creation and listening. Shared by
 * `main.ts` and the integration tests, so both run the same pipeline.
 */
export function setupApp(app: INestApplication): void {
  // Only a site served over HTTPS may tell browsers to insist on HTTPS. Local
  // development, and a first try of the production image, run over plain HTTP.
  const config = app.get(AppConfig);
  const https = config.isHttps;
  // The live connection is a WebSocket to this same site, which may be either address.
  const socketOrigins = [config.appUrl, config.projectsUrl]
    .filter((url): url is string => url !== null)
    .map((url) => url.replace(/^http/, 'ws'));
  app.setGlobalPrefix(API_PREFIX);
  app.use(
    helmet({
      strictTransportSecurity: https,
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: https ? [] : null,
          defaultSrc: ["'self'"],
          connectSrc: ["'self'", ...socketOrigins],
          imgSrc: ["'self'", 'data:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use(cookieParser());
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
