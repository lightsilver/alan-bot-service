import { serve } from '@hono/node-server';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRepoLocalEnv } from '../testing/local-env.js';
import { createServerAppRuntime } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env.server in production, .env.local in development
const envFileName = process.env.NODE_ENV === 'production' ? '.env.server' : '.env.local';
applyRepoLocalEnv({ startDir: __dirname, envFileName });

const runtime = createServerAppRuntime();

serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: runtime.config.port }, () => {
  console.log(`[alan] server listening on 0.0.0.0:${runtime.config.port}`);
});
