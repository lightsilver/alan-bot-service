/**
 * E2E Test: Generate Orion (陆曜) card via Path B and run multi-turn conversations.
 *
 * Usage: npx tsx test-workspace/e2e-orion-generate.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspacePath = path.join(__dirname, 'data', 'e2e-orion');

// Set env vars before importing config
process.env.ALAN_PORT = '7188';
process.env.ALAN_WORKSPACE_ROOT = workspacePath;
process.env.ALAN_SERVICE_KEY = 'test-workspace-key';
process.env.ALAN_S1_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S2_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S1_MODEL = 'Pro/zai-org/GLM-4.7';
process.env.ALAN_S2_MODEL = 'Qwen/Qwen3.5-27B';
process.env.ALAN_S1_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S2_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S1_API_FORMAT = 'openai';
process.env.ALAN_S2_API_FORMAT = 'openai';
process.env.ALAN_IMPORT_LLM_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_IMPORT_LLM_MODEL = 'Qwen/Qwen3.5-397B-A17B';
process.env.ALAN_IMPORT_LLM_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_IMPORT_LLM_API_FORMAT = 'openai';
process.env.ALAN_EMBEDDING_URL = 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';
process.env.ALAN_CHARACTER_LANGUAGE = 'zh';
process.env.ALAN_S2_MAX_TOKENS = '2000';
process.env.ALAN_FIRE_THRESHOLD = '0.3';

const SOURCE_TEXT = fs.readFileSync(
  '/mnt/nas/vault/tasks/active/alan-card-gen-review/orion-source.txt',
  'utf-8',
);

const SCENARIOS_PATH = '/mnt/nas/vault/tasks/active/orion-e2e-test/conversation-scenarios.json';
const RESULTS_PATH = '/mnt/nas/vault/tasks/active/orion-e2e-test/results/conversation-logs.json';

const SERVICE_KEY = 'test-workspace-key';
const PORT = 7188;

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  // Always regenerate fresh
  fs.rmSync(workspacePath, { recursive: true, force: true });
  fs.mkdirSync(workspacePath, { recursive: true });
  const skipGenerate = false;

  const results: Record<string, unknown> = {};
  let server: any;

  try {
    const { loadConfig } = await import('../src/server/config.js');
    const config = loadConfig();
    const tenantWs = path.join(workspacePath, 'tenants', 'default');
    fs.mkdirSync(tenantWs, { recursive: true });

    if (skipGenerate) {
      console.log('[e2e] Step 1: SKIP — card already generated, reusing workspace');
      const soulMd = fs.readFileSync(path.join(tenantWs, 'SOUL.md'), 'utf-8');
      const identityMd = fs.readFileSync(path.join(tenantWs, 'IDENTITY.md'), 'utf-8');
      const impulseMd = fs.readFileSync(path.join(tenantWs, 'IMPULSE.md'), 'utf-8');
      results.card_generation = {
        status: 'ok (cached)',
        soul_md_preview: soulMd.slice(0, 1500),
        identity_md_preview: identityMd.slice(0, 500),
        impulse_md_preview: impulseMd.slice(0, 300),
      };
    } else {
      console.log('[e2e] Step 1: Generating Orion card via generateAlanCard()...');
      const { generateAlanCard } = await import('../src/card-import/generator/index.js');

      const genResult = await generateAlanCard({
        sourceText: SOURCE_TEXT,
        alanConfig: config,
        workspacePath: tenantWs,
        exportCard: true,
        embeddingConfig: config.embedding_url
          ? { baseUrl: config.embedding_url, apiKey: process.env.ALAN_EMBEDDING_API_KEY, model: process.env.ALAN_EMBEDDING_MODEL }
          : undefined,
      });

      console.log(`[e2e] Card generated: ${genResult.card.card_data.character_name}`);
      console.log(`[e2e] WI entries: ${genResult.card.wi_entries.length}`);
      console.log(`[e2e] SOUL.md length: ${genResult.card.soul_md.length}`);
      console.log(`[e2e] LLM stats:`, genResult.llmStats);

      results.card_generation = {
        status: 'ok',
        character_name: genResult.card.card_data.character_name,
        wi_count: genResult.card.wi_entries.length,
        soul_md_length: genResult.card.soul_md.length,
        llm_stats: genResult.llmStats,
        soul_md_preview: genResult.card.soul_md.slice(0, 1500),
        identity_md_preview: genResult.card.identity_md.slice(0, 500),
        impulse_md_preview: genResult.card.impulse_md.slice(0, 300),
        exported_path: genResult.exportedPath,
      };
    }

    // Step 2: Start server for chat conversations
    console.log('[e2e] Step 2: Starting server for chat...');
    const { createServerAppRuntime } = await import('../src/server/app.js');
    const { serve } = await import('@hono/node-server');

    const runtime = createServerAppRuntime({ config });
    server = serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: PORT }, () => {
      console.log(`[e2e] Server on port ${PORT}`);
    });

    await sleep(3000);

    // Step 3: Run conversations
    console.log('[e2e] Step 3: Running multi-turn conversations...');
    const scenarios = JSON.parse(fs.readFileSync(SCENARIOS_PATH, 'utf-8')).scenarios;
    const scenarioResults: unknown[] = [];

    for (let si = 0; si < scenarios.length; si++) {
      const scenario = scenarios[si];
      console.log(`\n[e2e] === Scenario ${si + 1}/${scenarios.length}: ${scenario.name} ===`);
      const turns: unknown[] = [];
      const sessionId = `e2e-orion-s${si + 1}-${Date.now()}`;

      for (let ti = 0; ti < scenario.turns.length; ti++) {
        const turn = scenario.turns[ti];
        console.log(`  Turn ${ti + 1}/${scenario.turns.length}: "${turn.user.slice(0, 60)}..."`);

        try {
          const chatResponse = await fetch(`http://localhost:${PORT}/v1/messages`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: 'alan',
              max_tokens: 2000,
              stream: false,
              messages: [{ role: 'user', content: turn.user }],
            }),
          });

          const chatResult = await chatResponse.json() as {
            content?: Array<{ type: string; text?: string }>;
          };
          const assistantMsg = chatResult.content
            ?.filter(b => b.type === 'text')
            .map(b => b.text)
            .join('') ?? '(no text)';

          turns.push({
            turn: ti + 1,
            user: turn.user,
            assistant: assistantMsg,
            checks: turn.check,
            http_status: chatResponse.status,
          });

          console.log(`  ← ${String(assistantMsg).slice(0, 120)}...`);
        } catch (err) {
          console.error(`  ✗ Error: ${err}`);
          turns.push({
            turn: ti + 1,
            user: turn.user,
            assistant: `ERROR: ${err}`,
            checks: turn.check,
            http_status: 0,
          });
        }

        await sleep(3000);
      }

      scenarioResults.push({
        name: scenario.name,
        description: scenario.description,
        session_id: sessionId,
        turns,
      });
    }

    results.scenarios = scenarioResults;
  } catch (err) {
    console.error('[e2e] Error:', err);
    results.error = String(err);
  } finally {
    // Save results
    fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
    fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`\n[e2e] Results saved to ${RESULTS_PATH}`);

    if (server) server.close();
    console.log('[e2e] Done.');
    process.exit(0);
  }
}

main().catch(err => {
  console.error('[e2e] Fatal error:', err);
  process.exit(1);
});
