import type { INestApplication } from '@nestjs/common';
import { API_PREFIX } from '../../src/app.setup.js';

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
}

/**
 * Every route the app has registered, as `METHOD /path` with the API prefix
 * removed, read from the Express router itself.
 */
export function registeredRoutes(app: INestApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as {
    router?: { stack: Layer[] };
    _router?: { stack: Layer[] };
  };
  const stack = express.router?.stack ?? express._router?.stack ?? [];
  const routes: string[] = [];
  for (const layer of stack) {
    if (!layer.route) continue;
    const path = layer.route.path.replace(`/${API_PREFIX}`, '');
    for (const [method, enabled] of Object.entries(layer.route.methods)) {
      if (enabled) routes.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return routes.sort();
}
