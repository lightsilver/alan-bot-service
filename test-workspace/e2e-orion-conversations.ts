/**
 * E2E: Run multi-turn conversations with an already-generated Orion workspace.
 * Usage: npx tsx test-workspace/e2e-orion-conversations.ts
 */
import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE_PATH_FILE = '/mnt/nas/vault/tasks/active/orion-e2e-v2/workspace-path.txt';
const SCENARIOS_PATH = '/mnt/nas/vault/tasks/active/orion-e2e-test/conversation-scenarios.json';
const RESULTS_PATH = '/mnt/nas/vault/tasks/active/orion-e2e-v2/results/conversation-logs.json';

const tenantWs = fs.readFileSync(WORKSPACE_PATH_FILE, 'utf-8').trim();
const workspaceRoot = path.resolve(tenantWs, '..', '..');

process.env.ALAN_PORT = '7188';
process.env.ALAN_WORKSPACE_ROOT = workspaceRoot;
process.env.ALAN_SERVICE_KEY = 'test-workspace-key';
process.env.ALAN_S1_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S2_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S1_MODEL = 'Pro/zai-org/GLM-4.7';
process.env.ALAN_S2_MODEL = 'Qwen/Qwen3.5-397B-A17B';
process.env.ALAN_S1_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S2_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S1_API_FORMAT = 'openai';
process.env.ALAN_S2_API_FORMAT = 'openai';
process.env.ALAN_EMBEDDING_URL = 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';
process.env.ALAN_CHARACTER_LANGUAGE = 'zh';
process.env.ALAN_S2_MAX_TOKENS = '2000';
process.env.ALAN_FIRE_THRESHOLD = '0.3';

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  // Kill port
  const { execSync } = await import('node:child_process');
  try { execSync('lsof -ti:7188 | xargs kill -9 2>/dev/null'); } catch {}
  await sleep(1000);

  console.log(`[conv] Workspace root: ${workspaceRoot}`);
  console.log(`[conv] Tenant: ${tenantWs}`);

  // Start server
  const { loadConfig } = await import('../src/server/config.js');
  const { createServerAppRuntime } = await import('../src/server/app.js');
  const { serve } = await import('@hono/node-server');

  const config = loadConfig();
  const runtime = createServerAppRuntime({ config });
  const server = serve({ fetch: runtime.app.fetch, hostname: '0.0.0.0', port: 7188 }, () => {
    console.log('[conv] Server on 7188');
  });
  await sleep(3000);

  const scenarios = JSON.parse(fs.readFileSync(SCENARIOS_PATH, 'utf-8')).scenarios;
  const results: unknown[] = [];

  for (let si = 0; si < scenarios.length; si++) {
    const scenario = scenarios[si];
    console.log(`\n=== Scenario ${si+1}/${scenarios.length}: ${scenario.name} ===`);
    const turns: unknown[] = [];

    for (let ti = 0; ti < scenario.turns.length; ti++) {
      const turn = scenario.turns[ti];
      console.log(`  T${ti+1}: "${turn.user.slice(0, 50)}..."`);
      try {
        const res = await fetch('http://localhost:7188/v1/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: 'alan', max_tokens: 2000, stream: false, messages: [{ role: 'user', content: turn.user }] }),
        });
        const data = await res.json() as { content?: Array<{ type: string; text?: string }> };
        const text = data.content?.filter(b => b.type === 'text').map(b => b.text).join('') ?? '(no text)';
        turns.push({ turn: ti+1, user: turn.user, assistant: text, checks: turn.check, http_status: res.status });
        console.log(`  ← ${text.slice(0, 120)}...`);
      } catch (err) {
        turns.push({ turn: ti+1, user: turn.user, assistant: `ERROR: ${err}`, checks: turn.check, http_status: 0 });
        console.error(`  ✗ ${err}`);
      }
      await sleep(3000);
    }
    results.push({ name: scenario.name, description: scenario.description, turns });
  }

  fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
  fs.writeFileSync(RESULTS_PATH, JSON.stringify({ scenarios: results }, null, 2), 'utf-8');
  console.log(`\n[conv] Results saved to ${RESULTS_PATH}`);
  server.close();
  process.exit(0);
}

main().catch(err => { console.error('[conv] Fatal:', err); process.exit(1); });
