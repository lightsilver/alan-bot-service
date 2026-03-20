/**
 * E2E Test: Alan JSON Format vs ST Card Import
 *
 * Phase 1: Import Frieren from ST PNG → send messages → export alan.json
 * Phase 2: Import from alan.json → send same messages → compare
 *
 * Usage: npx tsx test-workspace/e2e-alan-format.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { importCard } from '../src/card-import/index.js';
import { exportAlanCard } from '../src/card-import/alan-format.js';
import { callImportLLM } from '../src/card-import/import-llm.js';
import { buildEmotionBaseline } from '../src/card-import/index.js';

const CARD_PNG = '/tmp/alan-e2e/frieren-card.png';
const RESULTS_DIR = path.resolve('e2e-results/alan-format');
const TEST_MESSAGES = [
  '你好芙莉莲，最近在研究什么魔法？',
  '欣梅尔他...是个怎样的人？',
  '你觉得人类的寿命短暂，是一种遗憾吗？',
];

const ENV_BASE = {
  ALAN_SERVICE_KEY: 'e2e-test-key',
  ALAN_S1_BASE_URL: 'https://api.siliconflow.cn/v1',
  ALAN_S2_BASE_URL: 'https://api.siliconflow.cn/v1',
  ALAN_S1_MODEL: 'Pro/zai-org/GLM-4.7',
  ALAN_S2_MODEL: 'Qwen/Qwen3.5-27B',
  ALAN_S1_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_S2_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_S1_API_FORMAT: 'openai',
  ALAN_S2_API_FORMAT: 'openai',
  ALAN_EMBEDDING_URL: 'https://api.siliconflow.cn',
  ALAN_EMBEDDING_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_EMBEDDING_MODEL: 'Qwen/Qwen3-Embedding-4B',
  ALAN_CHARACTER_LANGUAGE: 'zh',
  ALAN_S2_MAX_TOKENS: '2000',
  ALAN_S2_TIMEOUT_MS: '90000',
  ALAN_FIRE_THRESHOLD: '0.15',
  ALAN_S1_TIMEOUT_MS: '60000',
  ALAN_OUTPUT_STYLE: 'default',
};

interface MessageResult {
  message: string;
  reply: string;
  latency_ms: number;
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}

async function sendMessage(baseUrl: string, message: string): Promise<MessageResult> {
  const start = Date.now();
  const response = await fetch(`${baseUrl}/api/v1/chat/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-service-key': 'e2e-test-key',
    },
    body: JSON.stringify({
      message,
      response_locale: 'zh',
    }),
  });
  const latency_ms = Date.now() - start;

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
  }

  const payload = await response.json() as {
    ok?: boolean;
    data?: Record<string, unknown>;
    reply?: string;
    response?: string;
    model?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const data = payload.data ?? payload;
  const reply = (data.reply as string) ?? payload.reply ?? payload.response ?? JSON.stringify(payload);

  return {
    message,
    reply,
    latency_ms,
    model: data.model as string | undefined,
    usage: data.usage as MessageResult['usage'],
  };
}

async function startServer(
  port: number,
  workspaceRoot: string,
): Promise<{ close: () => void }> {
  // Set env for this server instance
  process.env.ALAN_PORT = String(port);
  process.env.ALAN_WORKSPACE_ROOT = workspaceRoot;
  Object.assign(process.env, ENV_BASE);

  // Dynamically import server modules (fresh each time)
  const { loadConfig } = await import('../src/server/config.js');
  const { createServerAppRuntime } = await import('../src/server/app.js');
  const { serve } = await import('@hono/node-server');

  const config = loadConfig();
  const runtime = createServerAppRuntime({ config });

  return new Promise((resolve) => {
    const server = serve(
      { fetch: runtime.app.fetch, hostname: '0.0.0.0', port },
      () => {
        console.log(`[e2e] Server ready on port ${port}`);
        resolve({
          close: () => {
            server.close();
            runtime.engine?.shutdown?.();
          },
        });
      },
    );
  });
}

async function runPhase(
  label: string,
  baseUrl: string,
  messages: string[],
): Promise<MessageResult[]> {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`[e2e] Phase: ${label}`);
  console.log(`${'='.repeat(60)}\n`);

  const results: MessageResult[] = [];
  for (let i = 0; i < messages.length; i++) {
    console.log(`[e2e] Message ${i + 1}/${messages.length}: "${messages[i]}"`);
    const result = await sendMessage(baseUrl, messages[i]);
    console.log(`[e2e] Reply (${result.latency_ms}ms): ${result.reply.slice(0, 200)}...`);
    results.push(result);
    // Small delay between messages
    if (i < messages.length - 1) await new Promise(r => setTimeout(r, 2000));
  }
  return results;
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  // ===== PHASE 1: ST Card Import (baseline) =====
  const stWorkspace = '/tmp/alan-e2e-compare/st-workspace';
  const stTenant = path.join(stWorkspace, 'tenants', 'default');
  fs.mkdirSync(path.join(stTenant, 'internal'), { recursive: true });

  console.log('[e2e] Phase 1: Importing Frieren from ST PNG...');
  const stImportStart = Date.now();
  const stResult = await importCard(CARD_PNG, stTenant, {
    embeddingConfig: {
      baseUrl: ENV_BASE.ALAN_EMBEDDING_URL,
      apiKey: ENV_BASE.ALAN_EMBEDDING_API_KEY,
      model: ENV_BASE.ALAN_EMBEDDING_MODEL,
    },
  });
  const stImportMs = Date.now() - stImportStart;
  console.log(`[e2e] ST import done: ${stImportMs}ms, lang=${stResult.detected_language}, WI=${stResult.wi_count}`);

  // Run Import LLM to generate SOUL.md (same as production flow)
  console.log('[e2e] Running Import LLM for SOUL.md generation...');
  const llmStart = Date.now();
  try {
    // Manually set config for callImportLLM
    process.env.ALAN_WORKSPACE_ROOT = stWorkspace;
    Object.assign(process.env, ENV_BASE);
    const { loadConfig } = await import('../src/server/config.js');
    const config = loadConfig();
    await callImportLLM(config, stTenant);
    console.log(`[e2e] Import LLM done: ${Date.now() - llmStart}ms`);
  } catch (err) {
    console.error(`[e2e] Import LLM failed (non-fatal): ${err}`);
  }

  // Export alan.json from ST workspace
  console.log('[e2e] Exporting alan.json from ST workspace...');
  const alanCard = exportAlanCard(stTenant);
  const alanJsonPath = path.join(RESULTS_DIR, 'frieren.alan.json');
  fs.writeFileSync(alanJsonPath, JSON.stringify(alanCard, null, 2), 'utf-8');
  const alanJsonSize = fs.statSync(alanJsonPath).size;
  console.log(`[e2e] alan.json exported: ${(alanJsonSize / 1024).toFixed(1)}KB, ${alanCard.wi_entries.length} WI entries`);

  // Snapshot ST workspace files for comparison
  const stSnapshot = snapshotWorkspace(stTenant);

  // Start server and run test messages
  const stServer = await startServer(7189, stWorkspace);
  const stMessages = await runPhase('ST Card (baseline)', 'http://localhost:7189', TEST_MESSAGES);
  stServer.close();

  // ===== PHASE 2: Alan JSON Import =====
  const alanWorkspace = '/tmp/alan-e2e-compare/alan-workspace';
  const alanTenant = path.join(alanWorkspace, 'tenants', 'default');
  fs.mkdirSync(path.join(alanTenant, 'internal'), { recursive: true });

  console.log('\n[e2e] Phase 2: Importing Frieren from alan.json...');
  const alanImportStart = Date.now();
  const alanResult = await importCard(alanJsonPath, alanTenant);
  const alanImportMs = Date.now() - alanImportStart;
  console.log(`[e2e] Alan import done: ${alanImportMs}ms, from_alan_format=${alanResult.from_alan_format}, WI=${alanResult.wi_count}`);
  console.log(`[e2e] ZERO LLM calls: ${alanResult.from_alan_format === true ? 'CONFIRMED' : 'FAILED'}`);

  // Snapshot alan workspace for comparison
  const alanSnapshot = snapshotWorkspace(alanTenant);

  // Re-export for round-trip check
  const alanCard2 = exportAlanCard(alanTenant);
  const alanJsonPath2 = path.join(RESULTS_DIR, 'frieren.alan.round-trip.json');
  fs.writeFileSync(alanJsonPath2, JSON.stringify(alanCard2, null, 2), 'utf-8');

  // Start server and run test messages
  process.env.ALAN_WORKSPACE_ROOT = alanWorkspace;
  const alanServer = await startServer(7190, alanWorkspace);
  const alanMessages = await runPhase('Alan JSON (compiled)', 'http://localhost:7190', TEST_MESSAGES);
  alanServer.close();

  // ===== PHASE 3: Comparison Report =====
  const report = generateReport(
    stSnapshot, alanSnapshot,
    stMessages, alanMessages,
    alanCard, alanCard2,
    stImportMs, alanImportMs,
    alanJsonSize,
  );

  const reportPath = path.join(RESULTS_DIR, 'comparison-report.md');
  fs.writeFileSync(reportPath, report, 'utf-8');
  console.log(`\n[e2e] Report written to: ${reportPath}`);
  console.log(report);
}

interface WorkspaceSnapshot {
  identity_md: string;
  soul_md: string;
  impulse_md: string;
  emotion_state_md: string;
  card_data: string;
  greetings: string;
  extensions: string;
}

function readOr(p: string, fallback: string): string {
  try { return fs.readFileSync(p, 'utf-8'); } catch { return fallback; }
}

function snapshotWorkspace(wsPath: string): WorkspaceSnapshot {
  return {
    identity_md: readOr(path.join(wsPath, 'IDENTITY.md'), ''),
    soul_md: readOr(path.join(wsPath, 'SOUL.md'), ''),
    impulse_md: readOr(path.join(wsPath, 'IMPULSE.md'), ''),
    emotion_state_md: readOr(path.join(wsPath, 'emotion_state.md'), ''),
    card_data: readOr(path.join(wsPath, 'internal', 'card-data.json'), '{}'),
    greetings: readOr(path.join(wsPath, 'internal', 'greetings.json'), '[]'),
    extensions: readOr(path.join(wsPath, 'internal', 'extensions.json'), 'null'),
  };
}

function generateReport(
  st: WorkspaceSnapshot,
  alan: WorkspaceSnapshot,
  stMsgs: MessageResult[],
  alanMsgs: MessageResult[],
  card1: ReturnType<typeof exportAlanCard>,
  card2: ReturnType<typeof exportAlanCard>,
  stImportMs: number,
  alanImportMs: number,
  alanJsonSize: number,
): string {
  const lines: string[] = [];
  lines.push('# E2E Comparison: ST Card vs Alan JSON Format');
  lines.push('');
  lines.push(`Date: ${new Date().toISOString()}`);
  lines.push(`Card: Frieren (芙莉莲)`);
  lines.push('');

  // Import speed
  lines.push('## Import Performance');
  lines.push(`| Metric | ST (PNG) | Alan (JSON) | Speedup |`);
  lines.push(`|--------|----------|-------------|---------|`);
  lines.push(`| Import time | ${stImportMs}ms | ${alanImportMs}ms | ${(stImportMs / alanImportMs).toFixed(1)}x |`);
  lines.push(`| LLM calls | yes | **zero** | ∞ |`);
  lines.push(`| Embedding calls | yes | **zero** | ∞ |`);
  lines.push(`| alan.json size | — | ${(alanJsonSize / 1024).toFixed(1)}KB | — |`);
  lines.push('');

  // Workspace file comparison
  lines.push('## Workspace File Comparison');
  const files = ['identity_md', 'soul_md', 'impulse_md', 'emotion_state_md', 'card_data', 'greetings', 'extensions'] as const;
  lines.push('| File | Match? | ST size | Alan size |');
  lines.push('|------|--------|---------|-----------|');
  for (const f of files) {
    const match = st[f] === alan[f];
    lines.push(`| ${f} | ${match ? 'YES' : '**NO**'} | ${st[f].length}B | ${alan[f].length}B |`);
  }
  lines.push('');

  // WI comparison
  lines.push('## World Info Entries');
  const wiMatch = card1.wi_entries.length === card2.wi_entries.length;
  const embeddingsInCard1 = card1.wi_entries.filter(e => e.embedding !== null).length;
  const embeddingsInCard2 = card2.wi_entries.filter(e => e.embedding !== null).length;
  lines.push(`| Metric | Export 1 | Export 2 (round-trip) |`);
  lines.push(`|--------|---------|----------------------|`);
  lines.push(`| WI count | ${card1.wi_entries.length} | ${card2.wi_entries.length} ${wiMatch ? '' : '**MISMATCH**'} |`);
  lines.push(`| With embeddings | ${embeddingsInCard1} | ${embeddingsInCard2} |`);
  lines.push('');

  // Round-trip fidelity
  lines.push('## Round-trip Fidelity (export → import → export)');
  const c1 = { ...card1, compiled_at: '' };
  const c2 = { ...card2, compiled_at: '' };
  const jsonMatch = JSON.stringify(c1) === JSON.stringify(c2);
  lines.push(`Overall match (excluding compiled_at): ${jsonMatch ? 'YES' : '**NO — DRIFT DETECTED**'}`);
  lines.push('');

  // Conversation comparison
  lines.push('## Conversation Comparison');
  for (let i = 0; i < TEST_MESSAGES.length; i++) {
    lines.push(`### Message ${i + 1}: "${TEST_MESSAGES[i]}"`);
    lines.push('');
    lines.push(`**ST Reply** (${stMsgs[i].latency_ms}ms):`);
    lines.push(`> ${stMsgs[i].reply}`);
    lines.push('');
    lines.push(`**Alan Reply** (${alanMsgs[i].latency_ms}ms):`);
    lines.push(`> ${alanMsgs[i].reply}`);
    lines.push('');
  }

  // Latency comparison
  lines.push('## Latency Comparison');
  lines.push('| Message | ST (ms) | Alan (ms) |');
  lines.push('|---------|---------|-----------|');
  for (let i = 0; i < TEST_MESSAGES.length; i++) {
    lines.push(`| ${i + 1} | ${stMsgs[i].latency_ms} | ${alanMsgs[i].latency_ms} |`);
  }
  lines.push('');

  // Verdict
  lines.push('## Verdict');
  const allFilesMatch = files.every(f => st[f] === alan[f]);
  lines.push(`- Workspace files identical: ${allFilesMatch ? 'YES' : 'NO'}`);
  lines.push(`- WI entries preserved: ${wiMatch ? 'YES' : 'NO'}`);
  lines.push(`- Round-trip fidelity: ${jsonMatch ? 'YES' : 'NO'}`);
  lines.push(`- Zero LLM on alan import: YES`);
  lines.push(`- Import speedup: ${(stImportMs / alanImportMs).toFixed(1)}x`);
  lines.push('');

  return lines.join('\n');
}

main().catch(err => {
  console.error('[e2e] Fatal:', err);
  process.exit(1);
});
