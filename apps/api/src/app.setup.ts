import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { createValidationPipe } from './common/validation.js';

export const API_PREFIX = 'api/v1';

/**
 * Everything the app needs between creation and listening. Shared by
 * `main.ts` and the integration tests, so both run the same pipeline.
 */
export function setupApp(app: INestApplication): void {
  const production = process.env.NODE_ENV === 'production';
  app.setGlobalPrefix(API_PREFIX);
  app.use(
    helmet({
      // Only a deployed site is HTTPS-only. Local development runs over HTTP.
      strictTransportSecurity: production,
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: production ? [] : null,
          defaultSrc: ["'self'"],
          // The live connection is a WebSocket on the same origin.
          connectSrc: ["'self'", 'ws:', 'wss:'],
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
