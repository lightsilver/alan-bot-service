import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AlanConfig } from '../types/actions.js';
import { loadConfig } from './config.js';
import { healthRoutes } from './routes/health.js';
import { anthropicRoutes } from './routes/anthropic.js';
import { apiV1Routes } from './routes/api-v1.js';
import { ProactiveMessageStore } from './routes/proactive.js';
import {
  TenantEngineManager,
  resolveTenantId,
  runWithTenant,
} from './tenant.js';
import { SoulvaiEngine } from '../storage/pg/soulvai-engine.js';
import { soulvaiRoutes } from './routes/soulvai.js';
import { AlanBotEngine } from '../storage/pg/alan-bot-engine.js';
import { clawtiRoutes } from './routes/clawti.js';
import { soulvai2Routes } from './routes/soulvai2.js';
import { serviceKeyAuth } from './middleware/service-key-auth.js';

export interface ServerAppRuntime {
  app: Hono;
  config: AlanConfig;
  proactiveStore: ProactiveMessageStore;
  tenantManager: TenantEngineManager;
  destroy: () => void;
}

const opsServiceKeyEnvNames = [
  'ALAN_SERVICE_KEY',
  'CLAWTI_SERVICE_KEY',
  'SOULVAI_SERVICE_KEY',
];

function hasConfiguredEnv(names: string[]): boolean {
  return names.some((name) => {
    const value = process.env[name];
    return typeof value === 'string' && value.trim().length > 0;
  });
}

export function createServerAppRuntime(input?: {
  config?: AlanConfig;
  consoleDistPath?: string;
}): ServerAppRuntime {
  const config = input?.config ?? loadConfig();
  const proactiveStore = new ProactiveMessageStore();
  const tenantManager = new TenantEngineManager(config, proactiveStore);
  const engine = tenantManager.getEngineProxy();
  const requiresTenantHydration = (requestPath: string): boolean =>
    requestPath.startsWith('/api/v1')
    || requestPath.startsWith('/anthropic');

  const tenantMiddleware = async (c: Parameters<Hono['use']>[1] extends infer T ? never : never, next: () => Promise<void>) => {
    const tenantId = resolveTenantId((c as { req: { raw: Request }; header: (name: string, value: string) => void }).req.raw.headers);
    (c as { header: (name: string, value: string) => void }).header('x-alan-tenant-id', tenantId);
    if (requiresTenantHydration((c as { req: { path: string } }).req.path)) {
      await tenantManager.ensureTenantHydrated(tenantId);
    }
    await runWithTenant(tenantId, next);
  };

  const app = new Hono();
  app.use('*', tenantMiddleware as any);
  app.route('/', healthRoutes(config));
  app.route('/', anthropicRoutes(engine));
  let clawtiEngine: AlanBotEngine | undefined;

  if (hasConfiguredEnv(['SOULVAI_PG_URL', 'ALAN_PG_URL', 'CLAWTI_PG_URL'])) {
    const soulvaiEngine = new SoulvaiEngine(config);
    app.route('/', soulvaiRoutes(soulvaiEngine));
    console.log('[alan] soulvai PG mode enabled');
  }

  if (hasConfiguredEnv(['CLAWTI_PG_URL', 'ALAN_PG_URL'])) {
    clawtiEngine = new AlanBotEngine(config);
    app.route('/', clawtiRoutes(clawtiEngine));
    app.route('/', soulvai2Routes(clawtiEngine));
    console.log('[alan] clawti PG mode enabled');
    console.log('[alan] soulvai2 PG mode enabled');
  }

  app.use('/api/v1/*', serviceKeyAuth({
    allowPaths: ['/api/v1/health'],
    envNames: opsServiceKeyEnvNames,
  }));
  app.route('/', apiV1Routes(engine, proactiveStore, {
    clawti: clawtiEngine,
  }));

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const consoleDist = input?.consoleDistPath
    ?? path.resolve(__dirname, '../../console/dist');
  const hasConsoleDist = fs.existsSync(consoleDist);

  if (hasConsoleDist) {
    const consoleRoot = path.relative(process.cwd(), consoleDist);
    const readConsoleIndex = (): string =>
      fs
        .readFileSync(path.join(consoleDist, 'index.html'), 'utf-8')
        .replaceAll('src="/assets/', 'src="/console/assets/')
        .replaceAll("src='/assets/", "src='/console/assets/")
        .replaceAll('href="/assets/', 'href="/console/assets/')
        .replaceAll("href='/assets/", "href='/console/assets/");

    app.use('/console', serviceKeyAuth({ envNames: opsServiceKeyEnvNames }));
    app.use('/console/*', serviceKeyAuth({ envNames: opsServiceKeyEnvNames }));

    app.use('/console/assets/*', serveStatic({
      root: consoleRoot,
      rewriteRequestPath: (requestPath) => {
        const rewritten = requestPath.replace(/^\/console/, '');
        return rewritten.length > 0 ? rewritten : '/index.html';
      },
    }));

    app.get('/console', (c) => {
      return c.html(readConsoleIndex());
    });

    app.get('/console/', (c) => {
      return c.html(readConsoleIndex());
    });

    app.get('/console/*', (c) => {
      if (path.extname(c.req.path)) {
        return c.notFound();
      }
      return c.html(readConsoleIndex());
    });
    console.log(`[alan] serving console SPA from ${consoleDist} at /console`);
  } else {
    console.log('[alan] console/dist/ not found, skipping SPA static serving');
  }

  return {
    app,
    config,
    proactiveStore,
    tenantManager,
    destroy: () => {
      tenantManager.destroyAll();
    },
  };
}
