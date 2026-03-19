/**
 * Card Import Orchestrator — top-level importCard function.
 */

import fs from 'node:fs';
import path from 'node:path';
import { importAlanCard } from './alan-format.js';
import { parseCardFile } from './png-parser.js';
import { mapCard, persistCardData, persistExtensions } from './mapper.js';
import { validateSchemaVersion } from './schema-version.js';
import { applyDefaults } from './defaults.js';
import { backfillEmbeddings } from '../embedding/backfill.js';
import { callImportLLM } from './import-llm.js';
import { initDatabase } from '../storage/database.js';
import { WIStore } from '../storage/wi-store.js';
import { makeEmotionState } from '../emotion/calculator.js';
import type { EmbeddingConfig } from '../embedding/client.js';
import type { AlanConfig } from '../types/actions.js';
import type { EmotionDimension, EmotionState } from '../types/index.js';
import type { ImportResult, BehavioralEngineConfig } from './types.js';

export interface ImportOptions {
  reimport?: boolean;
  embeddingConfig?: EmbeddingConfig;
  alanConfig?: AlanConfig;
}

/**
 * Import an ST Card V2 from a PNG or JSON file into an Alan workspace.
 * If reimport=true: overwrites IDENTITY.md and WI, preserves MEMORY.md and emotion_state.md.
 * If embeddingConfig provided, backfills embeddings for WI entries after import.
 */
export async function importCard(
  cardPath: string,
  workspacePath: string,
  options?: ImportOptions,
): Promise<ImportResult> {
  const reimport = options?.reimport ?? false;

  // Preserve files on reimport
  let memoryBackup: string | null = null;
  let emotionBackup: string | null = null;
  const memoryPath = path.join(workspacePath, 'MEMORY.md');
  const emotionPath = path.join(workspacePath, 'emotion_state.md');

  if (reimport) {
    if (fs.existsSync(memoryPath)) memoryBackup = fs.readFileSync(memoryPath, 'utf-8');
    if (fs.existsSync(emotionPath)) emotionBackup = fs.readFileSync(emotionPath, 'utf-8');
  }

  // Alan native format fast path — zero LLM, zero embedding
  if (cardPath.endsWith('.json')) {
    try {
      const raw = fs.readFileSync(cardPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed?.spec === 'alan_card_v1') {
        return importAlanCard(parsed, workspacePath);
      }
    } catch { /* fall through to ST pipeline */ }
  }

  // Parse card
  const card = parseCardFile(cardPath);

  // Validate schema version from behavioral_engine extension
  validateSchemaVersion(card.extensions?.behavioral_engine?.schema_version);

  // Map to workspace (writes IDENTITY.md, greetings.json, WI entries)
  const result = mapCard(card, workspacePath);

  // Restore preserved files
  if (reimport) {
    if (memoryBackup !== null) fs.writeFileSync(memoryPath, memoryBackup, 'utf-8');
    if (emotionBackup !== null) fs.writeFileSync(emotionPath, emotionBackup, 'utf-8');
  }

  // Detect language from description
  const lang = detectLanguage(card.description);

  // Persist card prompt data for prompt assembler (includes character_book metadata)
  persistCardData(card, workspacePath, lang);

  // Persist full extensions for round-trip fidelity (G3)
  persistExtensions(card.extensions, workspacePath);

  // Apply behavioral_engine defaults (G4) — ensures all fields populated
  const behavioralEngine = applyDefaults(card.extensions?.behavioral_engine);

  // Run Import LLM for first-time imports when config is available
  // NOTE: Only called here when alanConfig is provided. The upload route should
  // NOT pass alanConfig and instead call callImportLLM separately to avoid double-invocation.
  if (!reimport && options?.alanConfig) {
    try {
      await callImportLLM(options.alanConfig, workspacePath);
      console.log('[card-import] Import LLM completed successfully');
    } catch (err) {
      console.error('[card-import] Import LLM failed (non-fatal):', err);
    }
  }

  // Backfill embeddings for WI entries if config provided
  if (options?.embeddingConfig && result.wi_count > 0) {
    try {
      const db = initDatabase(workspacePath);
      const wiStore = new WIStore(db);
      const embResult = await backfillEmbeddings(wiStore, options.embeddingConfig);
      console.log(`[card-import] embedding backfill: ${embResult.processed} processed, ${embResult.failed} failed`);
      db.close();
    } catch (err) {
      console.error('[card-import] embedding backfill failed (non-fatal):', err);
    }
  }

  return {
    ...result,
    behavioral_engine: behavioralEngine,
    detected_language: lang,
  };
}

/**
 * Build emotion baseline from card extension and/or LLM-generated values.
 * Priority: LLM result > card extension > flat 0.5 neutral.
 */
export function buildEmotionBaseline(
  behavioralEngine?: BehavioralEngineConfig,
  llmBaseline?: Partial<Record<EmotionDimension, number>>,
): EmotionState {
  const base = makeEmotionState(0.5);
  // Apply card extension baseline
  if (behavioralEngine?.emotion_baseline) {
    for (const [dim, val] of Object.entries(behavioralEngine.emotion_baseline)) {
      if (typeof val === 'number') {
        (base as Record<string, number>)[dim] = Math.min(1, Math.max(0, val));
      }
    }
  }
  // Override with LLM-calibrated values (higher priority)
  if (llmBaseline) {
    for (const [dim, val] of Object.entries(llmBaseline)) {
      if (typeof val === 'number') {
        (base as Record<string, number>)[dim] = Math.min(1, Math.max(0, val));
      }
    }
  }
  return base;
}

/** Simple language detection based on character ranges. */
export function detectLanguage(text: string): string {
  if (!text) return 'en';

  let cjk = 0;
  let ja = 0;
  let total = 0;

  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code > 0x7f) {
      total++;
      // CJK Unified Ideographs
      if (code >= 0x4e00 && code <= 0x9fff) cjk++;
      // Hiragana + Katakana
      if ((code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff)) ja++;
    }
  }

  if (total === 0) return 'en';
  if (ja > total * 0.1) return 'ja';
  if (cjk > total * 0.3) return 'zh';
  return 'en';
}

export { parseCardFile } from './png-parser.js';
export { exportAlanCard } from './alan-format.js';
export type { STCardV2, BehavioralEngineConfig, ImportResult, ImportReport } from './types.js';
export type { AlanCardV1, AlanCardWIEntry } from './types.js';
