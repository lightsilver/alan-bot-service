/**
 * Re-import Elon Musk card via Alan engine's generateAlanCard() for comparison.
 *
 * Usage: npx tsx test-workspace/e2e-elon-generate.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspacePath = path.join(__dirname, 'data', 'e2e-elon-v2');

// ── LLM config ──────────────────────────────────────────────────────────
// Import LLM: EvoLink GPT 5.4 (fast, capable)
process.env.ALAN_IMPORT_LLM_BASE_URL = 'https://api.evolink.ai/v1';
process.env.ALAN_IMPORT_LLM_MODEL = 'gpt-5.4';
process.env.ALAN_IMPORT_LLM_API_KEY = 'sk-3gHOPANxCKbSDcJPj0g7RUKbdb7aRwOuMWuXRwhwVcNd3XXr';
process.env.ALAN_IMPORT_LLM_API_FORMAT = 'openai';

// S1/S2 fallback (not used for generation, but config requires it)
process.env.ALAN_S1_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S2_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S1_MODEL = 'Pro/zai-org/GLM-4.7';
process.env.ALAN_S2_MODEL = 'Qwen/Qwen3.5-27B';
process.env.ALAN_S1_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S2_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S1_API_FORMAT = 'openai';
process.env.ALAN_S2_API_FORMAT = 'openai';

// Embedding
process.env.ALAN_EMBEDDING_URL = 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';

process.env.ALAN_PORT = '7199';
process.env.ALAN_WORKSPACE_ROOT = workspacePath;
process.env.ALAN_SERVICE_KEY = 'test-elon-key';
process.env.ALAN_CHARACTER_LANGUAGE = 'zh';

const SOURCE_TEXT = fs.readFileSync(
  '/mnt/nas/vault/tasks/active/elon-card-import/elon-source.txt',
  'utf-8',
);

const RESULTS_PATH = '/mnt/nas/vault/tasks/active/elon-card-import/results/generation-log.json';

async function main() {
  // Fresh workspace every run
  fs.rmSync(workspacePath, { recursive: true, force: true });
  fs.mkdirSync(workspacePath, { recursive: true });

  const results: Record<string, unknown> = {};

  try {
    const { loadConfig } = await import('../src/server/config.js');
    const config = loadConfig();
    const tenantWs = path.join(workspacePath, 'tenants', 'default');
    fs.mkdirSync(tenantWs, { recursive: true });

    console.log('[elon-gen] Step 1: Generating Elon card via generateAlanCard()...');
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

    console.log(`[elon-gen] Card generated: ${genResult.card.card_data.character_name}`);
    console.log(`[elon-gen] WI entries: ${genResult.card.wi_entries.length}`);
    console.log(`[elon-gen] SOUL.md length: ${genResult.card.soul_md.length}`);
    console.log(`[elon-gen] LLM stats:`, genResult.llmStats);

    results.card_generation = {
      status: 'ok',
      character_name: genResult.card.card_data.character_name,
      wi_count: genResult.card.wi_entries.length,
      soul_md_length: genResult.card.soul_md.length,
      identity_md_length: genResult.card.identity_md?.length ?? 0,
      impulse_md_length: genResult.card.impulse_md?.length ?? 0,
      llm_stats: genResult.llmStats,
      soul_md_preview: genResult.card.soul_md.slice(0, 2000),
      identity_md_preview: genResult.card.identity_md?.slice(0, 800) ?? '',
      impulse_md_preview: genResult.card.impulse_md?.slice(0, 500) ?? '',
      exported_path: genResult.exportedPath,
    };

    // Also dump full files for manual comparison
    const dumpDir = path.dirname(RESULTS_PATH);
    fs.mkdirSync(dumpDir, { recursive: true });
    fs.writeFileSync(path.join(dumpDir, 'SOUL.md'), genResult.card.soul_md, 'utf-8');
    if (genResult.card.identity_md) {
      fs.writeFileSync(path.join(dumpDir, 'IDENTITY.md'), genResult.card.identity_md, 'utf-8');
    }
    if (genResult.card.impulse_md) {
      fs.writeFileSync(path.join(dumpDir, 'IMPULSE.md'), genResult.card.impulse_md, 'utf-8');
    }

    console.log(`[elon-gen] Full card files dumped to ${dumpDir}`);
  } catch (err) {
    console.error('[elon-gen] Error:', err);
    results.error = String(err);
  } finally {
    fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
    fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`\n[elon-gen] Results saved to ${RESULTS_PATH}`);
    process.exit(0);
  }
}

main().catch(err => {
  console.error('[elon-gen] Fatal error:', err);
  process.exit(1);
});
