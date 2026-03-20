/**
 * Launch Alan Engine for 芙莉莲 E2E test.
 * Port 7189. FIX: Import card to TENANT workspace, not root.
 */
import fs from 'node:fs';
import path from 'node:path';
import { importCard } from '../src/card-import/index.js';

const rootWorkspace = '/tmp/alan-e2e/workspace-frieren';
const tenantWorkspace = path.join(rootWorkspace, 'tenants', 'default');
const cardPath = '/tmp/alan-e2e/frieren-card.png';

process.env.ALAN_PORT = '7189';
process.env.ALAN_WORKSPACE_ROOT = rootWorkspace;
process.env.ALAN_SERVICE_KEY = 'e2e-test-key';
process.env.ALAN_S1_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S2_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S1_MODEL = 'Pro/zai-org/GLM-4.7';
process.env.ALAN_S2_MODEL = 'Qwen/Qwen3.5-27B';
process.env.ALAN_S1_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S2_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S1_API_FORMAT = 'openai';
process.env.ALAN_S2_API_FORMAT = 'openai';
process.env.ALAN_EMBEDDING_URL = 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';
process.env.ALAN_CHARACTER_LANGUAGE = 'zh';
process.env.ALAN_S2_MAX_TOKENS = '2000';
process.env.ALAN_S2_TIMEOUT_MS = '60000';
process.env.ALAN_FIRE_THRESHOLD = '0.15';
process.env.ALAN_S1_TIMEOUT_MS = '60000';
process.env.ALAN_OUTPUT_STYLE = 'default';

async function main() {
  // Pre-create tenant directory so importCard writes to the correct location
  fs.mkdirSync(path.join(tenantWorkspace, 'internal'), { recursive: true });

  console.log('[frieren] Importing card to TENANT workspace:', tenantWorkspace);
  const result = await importCard(cardPath, tenantWorkspace, {
    embeddingConfig: {
      baseUrl: process.env.ALAN_EMBEDDING_URL!,
      apiKey: process.env.ALAN_EMBEDDING_API_KEY,
      model: process.env.ALAN_EMBEDDING_MODEL,
    },
  });
  console.log(`[frieren] Card imported: lang=${result.detected_language}, WI=${result.wi_count}`);
  console.log(`[frieren] Report: total_in_card=${result.report.wi_total_in_card}, imported=${result.report.wi_imported}, skipped=${result.report.wi_skipped}`);
  if (result.report.warnings.length > 0) {
    console.log(`[frieren] Warnings: ${result.report.warnings.join('; ')}`);
  }

  const { loadConfig } = await import('../src/server/config.js');
  const { createServerAppRuntime } = await import('../src/server/app.js');
  const { serve } = await import('@hono/node-server');

  const config = loadConfig();
  const runtime = createServerAppRuntime({ config });

  serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: config.port }, () => {
    console.log(`[frieren] Server ready on 0.0.0.0:${config.port}`);
  });
}

main().catch(err => {
  console.error('[frieren] Fatal:', err);
  process.exit(1);
});
