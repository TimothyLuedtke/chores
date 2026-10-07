import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';
import { AppConfig } from './config/app-config.service.js';

async function bootstrap(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Structured JSON in production, readable text in development.
    logger: new ConsoleLogger({ json: production, colors: !production }),
  });
  const config = app.get(AppConfig);
  app.useLogger(
    new ConsoleLogger({
      json: production,
      colors: !production,
      logLevels: levelsUpTo(config.logLevel),
    }),
  );
  // The rate limit counts attempts per address. Behind a proxy the real address
  // arrives in a header, which is only believed from that many proxies. With
  // none, the header is ignored, so nobody can pose as another address.
  app.set('trust proxy', config.trustProxy);
  if (config.usingDevKey && config.nodeEnv !== 'test') {
    new Logger('Config').warn(
      'TOKEN_ENCRYPTION_KEY is not set, so the development key is in use. Set your own before real use.',
    );
  }
  setupApp(app);
  await app.listen(config.port, '0.0.0.0');
}

function levelsUpTo(level: AppConfig['logLevel']) {
  const order = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
  return order.slice(0, order.indexOf(level) + 1);
}

await bootstrap();
