import { serve } from '@hono/node-server';
import { createServerAppRuntime } from './app.js';

const runtime = createServerAppRuntime();

serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: runtime.config.port }, () => {
  console.log(`[alan] server listening on 0.0.0.0:${runtime.config.port}`);
});
