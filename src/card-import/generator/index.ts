/**
 * Generator Orchestrator — Path A entry point.
 * Chains: extractor → WI generator → greeting writer → assembler → validator → importCard.
 */

import fs from 'node:fs';
import path from 'node:path';
import { extractCharacterFields } from './extractor.js';
import { preParse } from './preparse.js';
import { generateWorldInfo } from './wi-generator.js';
import { writeGreetings } from './greeting-writer.js';
import { writeSoul } from './soul-writer.js';
import { assembleCard } from './card-assembler.js';
import { assembleAlanCard } from './alan-assembler.js';
import { validateCard } from '../validator/structural.js';
import { importCard } from '../index.js';
import { importAlanCard, exportAlanCard } from '../alan-format.js';
import { initDatabase } from '../../storage/database.js';
import { WIStore } from '../../storage/wi-store.js';
import { backfillEmbeddings } from '../../embedding/backfill.js';
import type { GenerateOptions, GenerateResult, GenerateAlanOptions, GenerateAlanFromFieldsOptions, GenerateAlanResult, LLMStats } from './types.js';

function mergeStats(...stats: (LLMStats | undefined)[]): LLMStats {
  const merged: LLMStats = { calls: 0, total_input_tokens: 0, total_output_tokens: 0 };
  for (const s of stats) {
    if (!s) continue;
    merged.calls += s.calls;
    merged.total_input_tokens += s.total_input_tokens;
    merged.total_output_tokens += s.total_output_tokens;
  }
  return merged;
}

/**
 * Generate a complete Alan workspace from a free-form character description document.
 *
 * Flow:
 * 1. Extract structured fields from source text (fatal — throws on failure)
 * 2. Generate World Info entries (non-fatal)
 * 3. Generate greetings and dialogue examples (non-fatal)
 * 4. Assemble ST Card V2
 * 5. Validate structure
 * 6. Import via existing importCard() pipeline
 * 7. Optionally export the generated card JSON
 */
export async function generateFromDocument(options: GenerateOptions): Promise<GenerateResult> {
  const { sourceText, alanConfig, workspacePath, exportCard: shouldExport, embeddingConfig } = options;

  // Step 0: Pre-parse — extract explicitly authored content before LLM
  const preParsed = preParse(sourceText);
  if (preParsed.firstMessage) {
    console.info(`[generator] Pre-parsed greeting found: "${preParsed.firstMessage.slice(0, 50)}..."`);
  }

  // Step 1: Extract fields (fatal)
  const extractResult = await extractCharacterFields(sourceText, alanConfig);
  if (!extractResult) {
    throw new Error('[generator] Field extraction failed — cannot generate card without structured data.');
  }
  const { fields } = extractResult;

  // Override tags with pre-parsed display keywords if present
  if (preParsed.displayKeywords.length > 0) {
    console.info(`[generator] Pre-parsed display keywords override tags: ${preParsed.displayKeywords.join(', ')}`);
    fields.tags = preParsed.displayKeywords;
  }

  // Step 2: Generate WI (non-fatal)
  let wiResult;
  try {
    wiResult = await generateWorldInfo(fields, alanConfig, sourceText);
  } catch (err) {
    console.error('[generator] WI generation failed (non-fatal):', err);
  }

  // Step 3: Generate greetings (non-fatal)
  // If pre-parsed greetings exist, they are used as first_mes/alternate_greetings
  let greetingResult;
  try {
    greetingResult = await writeGreetings(fields, alanConfig, sourceText, {
      firstMessage: preParsed.firstMessage,
      alternateGreetings: preParsed.alternateGreetings,
    });
  } catch (err) {
    console.error('[generator] Greeting generation failed (non-fatal):', err);
  }

  // Step 4: Assemble card
  const card = assembleCard(
    fields,
    wiResult?.entries ?? null,
    greetingResult?.greetings ?? null,
  );

  // Step 5: Validate
  const validation = validateCard(card.data);

  // Step 6: Write temp JSON and import via existing pipeline
  fs.mkdirSync(workspacePath, { recursive: true });
  const tmpCardPath = path.join(workspacePath, 'internal', 'generated-card.json');
  fs.mkdirSync(path.dirname(tmpCardPath), { recursive: true });
  fs.writeFileSync(tmpCardPath, JSON.stringify(card, null, 2), 'utf-8');

  const importResult = await importCard(tmpCardPath, workspacePath, {
    alanConfig,
    embeddingConfig,
  });

  // Step 7: Export card JSON if requested
  let exportedPath: string | undefined;
  if (shouldExport) {
    exportedPath = path.join(workspacePath, `${fields.name || 'character'}.json`);
    fs.writeFileSync(exportedPath, JSON.stringify(card, null, 2), 'utf-8');
    console.log(`[generator] Exported card to ${exportedPath}`);
  }

  // Aggregate LLM stats
  const llmStats = mergeStats(
    extractResult.stats,
    wiResult?.stats,
    greetingResult?.stats,
  );

  return {
    card,
    importResult,
    validation,
    exportedPath,
    llmStats,
  };
}

/**
 * Generate a complete Alan workspace directly from source text — Path B.
 * Bypasses the ST intermediate format to preserve behavioral rule fidelity.
 *
 * Flow:
 * 1. Extract structured fields from source text (fatal)
 * 2. Generate World Info entries (non-fatal)
 * 3. Generate greetings and dialogue examples (non-fatal)
 * 4. Generate SOUL.md + IMPULSE.md from source text (non-fatal)
 * 5. Assemble AlanCardV1 (no LLM)
 * 6. Import via importAlanCard (zero LLM)
 * 7. Backfill embeddings (if configured)
 * 8. Optionally export .alan.json
 */
export async function generateAlanCard(options: GenerateAlanOptions): Promise<GenerateAlanResult> {
  const {
    sourceText,
    alanConfig,
    workspacePath,
    exportCard: shouldExport,
    embeddingConfig,
    explicitWiEntries,
  } = options;

  // Step 1: Extract fields (fatal)
  const extractResult = await extractCharacterFields(sourceText, alanConfig);
  if (!extractResult) {
    throw new Error('[generator] Field extraction failed — cannot generate card without structured data.');
  }
  const { fields } = extractResult;

  return finalizeAlanCardGeneration({
    fields,
    sourceText,
    alanConfig,
    workspacePath,
    exportCard: shouldExport,
    embeddingConfig,
    explicitWiEntries,
    extractStats: extractResult.stats,
  });
}

export async function generateAlanCardFromFields(
  options: GenerateAlanFromFieldsOptions,
): Promise<GenerateAlanResult> {
  const {
    fields,
    sourceText,
    alanConfig,
    workspacePath,
    exportCard,
    embeddingConfig,
    explicitWiEntries,
  } = options;

  return finalizeAlanCardGeneration({
    fields,
    sourceText,
    alanConfig,
    workspacePath,
    exportCard,
    embeddingConfig,
    explicitWiEntries,
  });
}

async function finalizeAlanCardGeneration(input: {
  fields: GenerateAlanFromFieldsOptions['fields'];
  sourceText: string;
  alanConfig: GenerateAlanOptions['alanConfig'];
  workspacePath: string;
  exportCard?: boolean;
  embeddingConfig?: GenerateAlanOptions['embeddingConfig'];
  extractStats?: LLMStats;
  explicitWiEntries?: GenerateAlanOptions['explicitWiEntries'];
}): Promise<GenerateAlanResult> {
  const {
    fields,
    sourceText,
    alanConfig,
    workspacePath,
    exportCard: shouldExport,
    embeddingConfig,
    extractStats,
    explicitWiEntries,
  } = input;

  // Step 0b: Pre-parse source text for authored greetings + display keywords
  const preParsed = preParse(sourceText);

  // Override tags with pre-parsed display keywords if present
  if (preParsed.displayKeywords.length > 0) {
    console.info(`[generator] Pre-parsed display keywords override tags: ${preParsed.displayKeywords.join(', ')}`);
    fields.tags = preParsed.displayKeywords;
  }

  // Step 2: Generate WI (non-fatal)
  let wiResult;
  try {
    wiResult = await generateWorldInfo(fields, alanConfig);
  } catch (err) {
    console.error('[generator] WI generation failed (non-fatal):', err);
  }

  // Step 3: Generate greetings (non-fatal)
  let greetingResult;
  try {
    greetingResult = await writeGreetings(fields, alanConfig, sourceText, {
      firstMessage: preParsed.firstMessage,
      alternateGreetings: preParsed.alternateGreetings,
    });
  } catch (err) {
    console.error('[generator] Greeting generation failed (non-fatal):', err);
  }

  // Step 4: Generate SOUL.md + IMPULSE.md from source text (non-fatal)
  let soulResult;
  try {
    soulResult = await writeSoul(sourceText, fields, alanConfig);
  } catch (err) {
    console.error('[generator] Soul generation failed (non-fatal):', err);
  }

  // Step 5: Assemble AlanCardV1
  const rawCard = assembleAlanCard(
    fields,
    soulResult ?? null,
    wiResult?.entries ?? null,
    greetingResult?.greetings ?? null,
  );
  if (explicitWiEntries?.length) {
    const existingSignatures = new Set(
      rawCard.wi_entries.map((entry) =>
        JSON.stringify([entry.keys, entry.content])
      )
    );
    for (const entry of explicitWiEntries) {
      const signature = JSON.stringify([entry.keys, entry.content]);
      if (existingSignatures.has(signature)) continue;
      existingSignatures.add(signature);
      rawCard.wi_entries.push(entry);
    }
  }

  // Step 6: Import via importAlanCard (zero LLM)
  fs.mkdirSync(workspacePath, { recursive: true });
  const importResult = importAlanCard(rawCard, workspacePath);

  // Step 7: Backfill embeddings if configured
  if (embeddingConfig && rawCard.wi_entries.length > 0) {
    try {
      const db = initDatabase(workspacePath);
      const wiStore = new WIStore(db);
      await backfillEmbeddings(wiStore, embeddingConfig);
      db.close();
    } catch (err) {
      console.error('[generator] Embedding backfill failed (non-fatal):', err);
    }
  }

  // Step 8: Export .alan.json if requested
  const card = exportAlanCard(workspacePath);
  let exportedPath: string | undefined;
  if (shouldExport) {
    const safeName = (fields.name || 'character').replace(
      /[^a-zA-Z0-9_\-\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff]/g,
      '_',
    );
    exportedPath = path.join(workspacePath, `${safeName}.alan.json`);
    const exportedCard = exportAlanCard(workspacePath);
    fs.writeFileSync(exportedPath, JSON.stringify(exportedCard, null, 2), 'utf-8');
    console.log(`[generator] Exported alan card to ${exportedPath}`);
  }

  // Aggregate LLM stats
  const llmStats = mergeStats(
    extractStats,
    wiResult?.stats,
    greetingResult?.stats,
    soulResult?.stats,
  );

  return {
    card,
    raw_card: rawCard,
    extracted_fields: fields,
    importResult,
    exportedPath,
    llmStats,
  };
}

// Re-export types for convenience
export type { GenerateOptions, GenerateResult, GenerateAlanOptions, GenerateAlanFromFieldsOptions, GenerateAlanResult, LLMStats } from './types.js';
export type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings, SoulWriterResult } from './types.js';
export type { ValidationResult, ValidationIssue } from './types.js';
export { assembleCard } from './card-assembler.js';
export { validateCard } from '../validator/structural.js';
export { extractCharacterFields } from './extractor.js';
export { generateWorldInfo } from './wi-generator.js';
export { writeGreetings } from './greeting-writer.js';
export { writeSoul } from './soul-writer.js';
export { preParse } from './preparse.js';
export { assembleAlanCard } from './alan-assembler.js';
