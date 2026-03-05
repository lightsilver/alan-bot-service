import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { healthRoutes } from './routes/health.js';
import { anthropicRoutes } from './routes/anthropic.js';
import { debugRoutes } from './routes/debug.js';
import { adminRoutes } from './routes/admin.js';
import { modelRoutes } from './routes/models.js';
import { cardRoutes } from './routes/cards.js';
import { presetRoutes } from './routes/presets.js';
import { worldbookRoutes } from './routes/worldbooks.js';
import { chatRoutes } from './routes/chat.js';
import { apiV1Routes } from './routes/api-v1.js';
import { ProactiveMessageStore, proactiveRoutes } from './routes/proactive.js';
import {
  TenantEngineManager,
  resolveTenantId,
  runWithTenant,
} from './tenant.js';
import { SoulvaiEngine } from '../storage/pg/soulvai-engine.js';
import { soulvaiRoutes } from './routes/soulvai.js';
import { ClawtiEngine } from '../storage/pg/clawti-engine.js';
import { clawtiRoutes } from './routes/clawti.js';

const config = loadConfig();
const proactiveStore = new ProactiveMessageStore();
const tenantManager = new TenantEngineManager(config, proactiveStore);
const engine = tenantManager.getEngineProxy();

const tenantMiddleware = async (c: Context, next: () => Promise<void>) => {
  const tenantId = resolveTenantId(c.req.raw.headers);
  c.header('x-alan-tenant-id', tenantId);
  await runWithTenant(tenantId, next);
};

// Public app — binds 0.0.0.0
const publicApp = new Hono();
publicApp.use('*', tenantMiddleware);
publicApp.route('/', healthRoutes(config));
publicApp.route('/', anthropicRoutes(engine));

// Soulvai mode — PG-backed multi-tenant engine (activated by SOULVAI_PG_URL)
if (process.env.SOULVAI_PG_URL) {
  const soulvaiEngine = new SoulvaiEngine(config);
  publicApp.route('/', soulvaiRoutes(soulvaiEngine));
  console.log('[alan] soulvai PG mode enabled');
}

// Clawti mode — PG-backed engine for clawti frontend (activated by CLAWTI_PG_URL)
if (process.env.CLAWTI_PG_URL) {
  const clawtiEngine = new ClawtiEngine(config);
  publicApp.route('/', clawtiRoutes(clawtiEngine));
  console.log('[alan] clawti PG mode enabled');
}

// Internal app — binds 127.0.0.1 (debug + admin + dashboard APIs)
const internalApp = new Hono();
internalApp.use('*', tenantMiddleware);
internalApp.route('/', debugRoutes(engine));
internalApp.route('/', adminRoutes(engine));
internalApp.route('/', modelRoutes(engine));
internalApp.route('/', cardRoutes(engine));
internalApp.route('/', presetRoutes(engine));
internalApp.route('/', worldbookRoutes(engine));
internalApp.route('/', chatRoutes(engine));
internalApp.route('/', proactiveRoutes(proactiveStore));
internalApp.route('/', apiV1Routes(engine, proactiveStore));

// Serve SPA static files from console/dist/ on the internal app
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const consoleDist = path.resolve(__dirname, '../../console/dist');
const hasConsoleDist = fs.existsSync(consoleDist);

if (hasConsoleDist) {
  // Serve static assets (JS, CSS, images, etc.)
  internalApp.use('/*', serveStatic({ root: path.relative(process.cwd(), consoleDist) }));

  // SPA fallback: any non-API route that didn't match a static file returns index.html
  internalApp.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.notFound();
    }
    const html = fs.readFileSync(path.join(consoleDist, 'index.html'), 'utf-8');
    return c.html(html);
  });
  console.log(`[alan] serving console SPA from ${consoleDist}`);
} else {
  console.log('[alan] console/dist/ not found, skipping SPA static serving');
}

const internalPort = config.port + 1;

serve({ fetch: publicApp.fetch, hostname: '0.0.0.0', port: config.port }, () => {
  console.log(`[alan] public server listening on 0.0.0.0:${config.port}`);
});

serve({ fetch: internalApp.fetch, hostname: '127.0.0.1', port: internalPort }, () => {
  console.log(`[alan] internal server listening on 127.0.0.1:${internalPort}`);
});
