import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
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
  app.useLogger(new ConsoleLogger({ json: production, colors: !production, logLevels: levelsUpTo(config.logLevel) }));
  // Behind the host's proxy, trust its forwarded address and protocol.
  if (production) app.set('trust proxy', 1);
  setupApp(app);
  await app.listen(config.port, '0.0.0.0');
}

function levelsUpTo(level: AppConfig['logLevel']) {
  const order = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
  return order.slice(0, order.indexOf(level) + 1);
}

await bootstrap();
