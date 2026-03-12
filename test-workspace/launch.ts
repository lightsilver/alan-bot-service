/**
 * First end-to-end launch of Alan Engine with real LLMs.
 *
 * Usage: npx tsx test-workspace/launch.ts
 *
 * Steps:
 *   1. Import test card into workspace
 *   2. Start single-app server on port 7188
 *   3. Ready to receive messages at POST /v1/messages
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importCard } from '../src/card-import/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspacePath = path.join(__dirname, 'data');
const cardPath = path.join(__dirname, 'test-card.json');

// Set env vars before importing config
// Use dedicated test-only ports to avoid conflicting with dashboard/backend dev servers.
process.env.ALAN_PORT = '7188';
process.env.ALAN_WORKSPACE_ROOT = workspacePath;
process.env.ALAN_SERVICE_KEY = 'test-workspace-key';
process.env.ALAN_S1_BASE_URL = 'https://coding.dashscope.aliyuncs.com/apps/anthropic';
process.env.ALAN_S2_BASE_URL = 'https://coding.dashscope.aliyuncs.com/apps/anthropic';
process.env.ALAN_S1_MODEL = 'qwen3-coder-plus';
process.env.ALAN_S2_MODEL = 'qwen3.5-plus';
process.env.ALAN_S1_API_KEY = 'sk-sp-2b91f8df849d4a17a51269d2901aef6b';
process.env.ALAN_S2_API_KEY = 'sk-sp-2b91f8df849d4a17a51269d2901aef6b';
process.env.ALAN_EMBEDDING_URL = 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY = 'sk-qylxcddwteqbqdmptzhtxhqlgyhmcgwlszaybqibwcpeatsd';
process.env.ALAN_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';
process.env.ALAN_CHARACTER_LANGUAGE = 'zh';
process.env.ALAN_S2_MAX_TOKENS = '2000';
process.env.ALAN_FIRE_THRESHOLD = '0.3'; // Lower for testing — always reply

async function main() {
  // Step 1: Import card
  console.log('[launch] Importing card...');
  const result = await importCard(cardPath, workspacePath, {
    embeddingConfig: {
      baseUrl: process.env.ALAN_EMBEDDING_URL!,
      apiKey: process.env.ALAN_EMBEDDING_API_KEY,
      model: process.env.ALAN_EMBEDDING_MODEL,
    },
  });
  console.log(`[launch] Card imported: ${result.detected_language}, ${result.wi_count} WI entries`);

  // Step 2: Start engine (dynamic import to pick up env vars)
  const { loadConfig } = await import('../src/server/config.js');
  const { createServerAppRuntime } = await import('../src/server/app.js');
  const { serve } = await import('@hono/node-server');

  const config = loadConfig();
  const runtime = createServerAppRuntime({ config });

  serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: config.port }, () => {
    console.log(`[alan] single app on 0.0.0.0:${config.port}`);
    console.log(`[alan] Send messages: POST http://localhost:${config.port}/v1/messages`);
    console.log(`[alan] API v1 health: GET http://localhost:${config.port}/api/v1/health`);
    console.log(`[alan] API key for /api/v1/*: ${process.env.ALAN_SERVICE_KEY}`);
    console.log('[alan] Ready for testing!');
  });
}

main().catch(err => {
  console.error('[launch] Fatal:', err);
  process.exit(1);
});
