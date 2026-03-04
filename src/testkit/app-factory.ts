import { Hono } from 'hono';
import type { AlanEngine } from '../server/engine.js';
import { apiV1Routes } from '../server/routes/api-v1.js';
import type { ProactiveMessageStore } from '../server/routes/proactive.js';

export function createApiV1TestApp(
  engine: AlanEngine,
  proactiveStore?: ProactiveMessageStore,
): Hono {
  const app = new Hono();
  app.route('/', apiV1Routes(engine, proactiveStore));
  return app;
}

