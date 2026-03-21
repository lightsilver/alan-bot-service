/**
 * Card Management — upload, list, detail, activate, create, export character cards.
 * Cards stored in workspace/internal/cards/ with a manifest.json index.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import AdmZip from 'adm-zip';
import { Hono } from 'hono';
import { importCard, buildEmotionBaseline, detectLanguage } from '../../card-import/index.js';
import { exportAlanCard } from '../../card-import/alan-format.js';
import { callImportLLM } from '../../card-import/import-llm.js';
import { exportCard } from '../../card-import/export.js';
import { generateAlanCard, generateAlanCardFromFields } from '../../card-import/generator/index.js';
import type { ExtractedFields } from '../../card-import/generator/types.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { makeDefaultMemoryPools } from '../../emotion/dynamics.js';
import { EmotionStateStore } from '../../storage/emotion-state.js';
import type { EmotionState, EmotionSnapshot } from '../../types/index.js';
import type { AlanEngine } from '../engine.js';
import type { AlanCardWIEntry } from '../../card-import/types.js';

interface CardManifestEntry {
  id: string;
  name: string;
  file: string;
  detected_language: string;
  wi_count: number;
  active: boolean;
  imported_at: string;
}

interface CardManifest {
  cards: CardManifestEntry[];
}

function cardsDir(workspace: string): string {
  return path.join(workspace, 'internal', 'cards');
}

function manifestPath(workspace: string): string {
  return path.join(cardsDir(workspace), 'manifest.json');
}

function loadManifest(workspace: string): CardManifest {
  const p = manifestPath(workspace);
  if (fs.existsSync(p)) {
    return JSON.parse(fs.readFileSync(p, 'utf-8')) as CardManifest;
  }
  return { cards: [] };
}

function saveManifest(workspace: string, manifest: CardManifest): void {
  const dir = cardsDir(workspace);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(manifestPath(workspace), JSON.stringify(manifest, null, 2), 'utf-8');
}

function cardMemoryPath(workspace: string, cardId: string): string {
  return path.join(workspace, 'internal', 'cards', cardId, 'MEMORY.md');
}

function readCardMemory(workspace: string, cardId: string): string | null {
  const scoped = cardMemoryPath(workspace, cardId);
  if (fs.existsSync(scoped)) {
    return fs.readFileSync(scoped, 'utf-8');
  }
  // Backward compatibility for legacy deployments before card-scoped memory.
  const legacy = path.join(workspace, 'MEMORY.md');
  if (fs.existsSync(legacy)) {
    return fs.readFileSync(legacy, 'utf-8');
  }
  return null;
}

/**
 * Reset character session state with an optional emotion baseline.
 * Uses the provided baseline or falls back to flat 0.5 neutral (G7).
 */
function resetCharacterSessionState(
  workspace: string,
  baseline?: EmotionState,
): void {
  const initial = baseline ?? makeEmotionState(0.5);
  const store = new EmotionStateStore();
  const snapshot: EmotionSnapshot = {
    current: { ...initial },
    baseline: { ...initial },
    suppression: {
      count: 0,
      consecutive_hesitate: 0,
      accumulated: 0,
      last_suppress: null,
    },
    last_interaction: '1970-01-01T00:00:00.000Z',
    session_start: new Date().toISOString(),
    directive_history: [],
    banned_word_streak: {},
    custom_emotions: {},
    memory_pools: makeDefaultMemoryPools(),
  };
  store.write(workspace, snapshot);

  // Write neutral IMPULSE.md
  const impulsePath = path.join(workspace, 'IMPULSE.md');
  fs.writeFileSync(
    impulsePath,
    '# Impulse\n\nvalue: 0.300\nfired: false\ndecision: suppress\nnarrative: Waiting...\n',
    'utf-8',
  );
}

const ZIP_REQUIRED_FILES = [
  'IDENTITY.md',
  'SOUL.md',
  'emotion_state.md',
  'IMPULSE.md',
  'internal/card-data.json',
];

async function handleZipUpload(
  c: import('hono').Context,
  engine: AlanEngine,
  workspace: string,
  filename: string,
  buffer: Buffer,
) {
  const tmpDir = path.join(os.tmpdir(), `alan-zip-${randomUUID()}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  try {
    const zip = new AdmZip(buffer);
    zip.extractAllTo(tmpDir, true);

    // Check for required files
    const present: string[] = [];
    const missing: string[] = [];
    for (const required of ZIP_REQUIRED_FILES) {
      if (fs.existsSync(path.join(tmpDir, required))) {
        present.push(required);
      } else {
        missing.push(required);
      }
    }

    // Copy extracted files into workspace (overwriting existing)
    copyDirRecursive(tmpDir, workspace);

    // Try to read card name from card-data.json
    let cardName = filename.replace(/\.zip$/i, '');
    const cardDataPath = path.join(workspace, 'internal', 'card-data.json');
    if (fs.existsSync(cardDataPath)) {
      try {
        const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8'));
        if (cardData.character_name) cardName = cardData.character_name;
      } catch { /* ignore */ }
    }

    // Register in manifest
    const id = randomUUID();
    const manifest = loadManifest(workspace);
    for (const card of manifest.cards) card.active = false;
    manifest.cards.push({
      id,
      name: cardName,
      file: `${id}.zip`,
      detected_language: 'unknown',
      wi_count: 0,
      active: true,
      imported_at: new Date().toISOString(),
    });
    saveManifest(workspace, manifest);

    // Save the zip itself for future re-activation
    const dir = cardsDir(workspace);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.zip`), buffer);

    // Reload engine state
    engine.pipeline.invalidateCardDataCache();
    engine.reloadCardRuntime();

    const warnings: string[] = [];
    if (missing.length > 0) {
      warnings.push(`Missing required files: ${missing.join(', ')}`);
    }

    return c.json({
      status: 'ok',
      card: { id, name: cardName },
      zip_import: {
        files_present: present,
        files_missing: missing,
        all_required_present: missing.length === 0,
        warnings,
      },
    }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: `Failed to process zip: ${message}` }, 500);
  } finally {
    // Clean up temp dir
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function outputWantsFull(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'full';
}

function responseWantsEmbeddings(value: unknown): boolean {
  return value === true || value === 'true';
}

function buildEmbeddingConfig(config: {
  embedding_url?: string;
  embedding_api_key?: string;
  embedding_model?: string;
}) {
  if (!config.embedding_url) {
    return undefined;
  }

  return {
    baseUrl: config.embedding_url,
    apiKey: config.embedding_api_key,
    model: config.embedding_model,
  };
}

function buildAlanCardResponse(
  card: ReturnType<typeof exportAlanCard>,
  includeEmbeddings: boolean,
) {
  if (includeEmbeddings) {
    return {
      ...card,
      wi_entries: card.wi_entries.map((entry) => ({ ...entry })),
    };
  }

  return {
    ...card,
    wi_entries: card.wi_entries.map((entry) => ({
      ...entry,
      embedding: null,
    })),
  };
}

function cleanString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

function extractEmotionBaseline(
  extensions: Record<string, unknown> | undefined,
): ExtractedFields['emotion_baseline'] {
  const behavioral =
    extensions?.behavioral_engine &&
    typeof extensions.behavioral_engine === 'object'
      ? (extensions.behavioral_engine as Record<string, unknown>)
      : {};
  const baseline =
    behavioral.emotion_baseline &&
    typeof behavioral.emotion_baseline === 'object'
      ? (behavioral.emotion_baseline as Record<string, unknown>)
      : {};

  const next: ExtractedFields['emotion_baseline'] = {};
  for (const key of ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'] as const) {
    const value = baseline[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      next[key] = value;
    }
  }
  return next;
}

function buildStructuredCreateFields(
  body: Record<string, unknown>,
): ExtractedFields {
  const extensions =
    body.extensions && typeof body.extensions === 'object'
      ? (body.extensions as Record<string, unknown>)
      : undefined;
  const scenario = cleanString(body.scenario);
  const description = cleanString(body.description);
  const personality = cleanString(body.personality);
  const firstMes = cleanString(body.first_mes);
  const combinedLanguageProbe = [
    cleanString(body.name),
    description,
    personality,
    scenario,
    firstMes,
  ].join('\n');
  const detected = detectLanguage(combinedLanguageProbe);

  return {
    name: cleanString(body.name),
    tagline:
      cleanString(body.tagline) ||
      cleanString(extensions?.tagline) ||
      description.split(/[。.!?]/)[0]?.trim() ||
      '',
    description,
    personality,
    occupation:
      cleanString(body.occupation) ||
      cleanString(extensions?.occupation) ||
      cleanString(extensions?.role),
    scenario,
    interests:
      cleanStringArray(body.interests).length > 0
        ? cleanStringArray(body.interests)
        : cleanStringArray(extensions?.interests),
    appearance_description:
      cleanString(body.appearance_description) ||
      cleanString(extensions?.appearance_description),
    system_prompt: cleanString(body.system_prompt),
    tags: cleanStringArray(body.tags),
    creator_notes: cleanString(body.creator_notes),
    emotion_baseline: extractEmotionBaseline(extensions),
    detected_language:
      detected === 'ja' ? 'ja' : detected === 'en' ? 'en' : 'zh',
  };
}

function buildStructuredCreateSourceText(
  body: Record<string, unknown>,
  fields: ExtractedFields,
): string {
  const alternateGreetings = cleanStringArray(body.alternate_greetings);
  const characterBook =
    Array.isArray(body.character_book)
      ? body.character_book
      : body.character_book &&
          typeof body.character_book === 'object' &&
          Array.isArray((body.character_book as Record<string, unknown>).entries)
        ? ((body.character_book as Record<string, unknown>).entries as Array<Record<string, unknown>>)
        : [];
  const extensions =
    body.extensions && typeof body.extensions === 'object'
      ? (body.extensions as Record<string, unknown>)
      : {};
  const extensionInterests = cleanStringArray(extensions.interests);
  const extensionValues = cleanStringArray(extensions.values);

  return [
    `Name: ${fields.name}`,
    fields.tagline ? `Tagline: ${fields.tagline}` : null,
    cleanString(extensions.gender) ? `Gender: ${cleanString(extensions.gender)}` : null,
    typeof extensions.age === 'number' ? `Age: ${String(extensions.age)}` : null,
    cleanString(extensions.race) ? `Race: ${cleanString(extensions.race)}` : null,
    fields.description ? `Description: ${fields.description}` : null,
    fields.personality ? `Personality: ${fields.personality}` : null,
    fields.occupation ? `Occupation: ${fields.occupation}` : null,
    fields.scenario ? `Scenario: ${fields.scenario}` : null,
    cleanString(body.first_mes) ? `First message: ${cleanString(body.first_mes)}` : null,
    alternateGreetings.length > 0 ? `Alternate greetings: ${alternateGreetings.join(' | ')}` : null,
    cleanString(body.mes_example) ? `Dialogue example:
${cleanString(body.mes_example)}` : null,
    cleanString(body.system_prompt) ? `System prompt:
${cleanString(body.system_prompt)}` : null,
    cleanString(body.post_history_instructions)
      ? `Post-history instructions:
${cleanString(body.post_history_instructions)}`
      : null,
    fields.tags.length > 0 ? `Tags: ${fields.tags.join(', ')}` : null,
    (fields.interests.length > 0 || extensionInterests.length > 0)
      ? `Interests: ${(fields.interests.length > 0 ? fields.interests : extensionInterests).join(', ')}`
      : null,
    extensionValues.length > 0 ? `Values: ${extensionValues.join(', ')}` : null,
    fields.appearance_description
      ? `Appearance description: ${fields.appearance_description}`
      : null,
    typeof extensions.proactive_enabled === 'boolean'
      ? `Proactive enabled: ${String(extensions.proactive_enabled)}`
      : null,
    typeof extensions.growth_enabled === 'boolean'
      ? `Growth enabled: ${String(extensions.growth_enabled)}`
      : null,
    cleanString(extensions.rp_mode)
      ? `RP mode: ${cleanString(extensions.rp_mode)}`
      : null,
    characterBook.length > 0
      ? `Character book:
${characterBook
          .map((entry) => {
            const record = entry as Record<string, unknown>;
            const keys = cleanStringArray(record.keys).join(', ');
            const content = cleanString(record.content);
            const priority = typeof record.priority === 'number' ? `\n  priority: ${record.priority}` : '';
            const constant = typeof record.constant === 'boolean' ? `\n  constant: ${String(record.constant)}` : '';
            const enabled = typeof record.enabled === 'boolean' ? `\n  enabled: ${String(record.enabled)}` : '';
            return keys || content
              ? `- keys: ${keys}\n  content: ${content}${priority}${constant}${enabled}`
              : '';
          })
          .filter(Boolean)
          .join('\n')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function resolveCreateSourceText(
  body: Record<string, unknown>,
  fields: ExtractedFields,
): string {
  const explicit = cleanString(body.source_text);
  const supplemental = buildStructuredCreateSourceText(body, fields);
  if (explicit) {
    if (!supplemental) return explicit;
    return [explicit, 'Structured supplement:', supplemental]
      .filter(Boolean)
      .join('\n\n');
  }
  return supplemental;
}

function buildExplicitStructuredWiEntries(
  body: Record<string, unknown>,
): AlanCardWIEntry[] {
  const extensions =
    body.extensions && typeof body.extensions === 'object'
      ? (body.extensions as Record<string, unknown>)
      : {};
  const rawEntries =
    Array.isArray(body.character_book)
      ? body.character_book
      : body.character_book &&
          typeof body.character_book === 'object' &&
          Array.isArray((body.character_book as Record<string, unknown>).entries)
        ? ((body.character_book as Record<string, unknown>).entries as Array<Record<string, unknown>>)
        : [];

  const next: AlanCardWIEntry[] = [];
  for (const [index, entry] of rawEntries.entries()) {
    const keys = cleanStringArray(entry.keys);
    const content = cleanString(entry.content);
    if (!keys.length || !content) continue;

    next.push({
      id: `wb-${index}`,
      keys,
      content,
      enabled:
        typeof entry.enabled === 'boolean' ? entry.enabled : true,
      constant:
        typeof entry.constant === 'boolean' ? entry.constant : false,
      order:
        typeof entry.priority === 'number' ? entry.priority : undefined,
      embedding: null,
    });
  }

  const values = cleanStringArray(extensions.values);
  if (values.length > 0) {
    next.push({
      id: `wb-values`,
      keys: values.slice(0, 4),
      content: `Core values and operating priorities: ${values.join(', ')}`,
      enabled: true,
      constant: false,
      embedding: null,
    });
  }

  return next;
}

export function cardRoutes(engine: AlanEngine) {
  const app = new Hono();
  const ws = engine.config.workspace_path;

  // List imported cards
  app.get('/admin/cards', (c) => {
    const manifest = loadManifest(ws);
    return c.json(manifest);
  });

  // Upload a card (multipart: file field "card")
  app.post('/admin/cards/upload', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('card');

    if (!file || !(file instanceof File)) {
      return c.json({ error: 'card file is required (multipart field "card")' }, 400);
    }

    const ext = path.extname(file.name).toLowerCase();
    if (ext !== '.png' && ext !== '.json' && ext !== '.zip') {
      return c.json({ error: 'card must be .png, .json, or .zip' }, 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Handle zip workspace upload
    if (ext === '.zip') {
      return handleZipUpload(c, engine, ws, file.name, buffer);
    }

    // Save uploaded file to cards dir
    const dir = cardsDir(ws);
    fs.mkdirSync(dir, { recursive: true });
    const id = randomUUID();
    const savedName = `${id}${ext}`;
    const savedPath = path.join(dir, savedName);
    fs.writeFileSync(savedPath, buffer);

    try {
      // Import the card into workspace — do NOT pass alanConfig to avoid double callImportLLM
      const result = await importCard(savedPath, ws, {
        reimport: false,
        embeddingConfig: buildEmbeddingConfig(engine.config),
      });

      let importLLMStatus: 'success' | 'skipped_or_failed' | 'skipped_alan_format';
      if (result.from_alan_format) {
        // Alan format: all workspace files already written, skip LLM + session reset
        engine.pipeline.invalidateCardDataCache();
        engine.reloadCardRuntime();
        importLLMStatus = 'skipped_alan_format';
      } else {
        // ST format: run Import LLM + reset session state
        const llmResult = await callImportLLM(engine.config, ws).catch(() => null);
        engine.pipeline.invalidateCardDataCache();
        const baseline = buildEmotionBaseline(
          result.behavioral_engine,
          llmResult?.emotion_baseline,
        );
        resetCharacterSessionState(ws, baseline);
        engine.reloadCardRuntime();
        importLLMStatus = llmResult ? 'success' : 'skipped_or_failed';
      }

      // Extract card name from card-data.json
      let cardName = file.name.replace(ext, '');
      const cardDataPath = path.join(ws, 'internal', 'card-data.json');
      if (fs.existsSync(cardDataPath)) {
        try {
          const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8'));
          if (cardData.character_name) cardName = cardData.character_name;
        } catch { /* ignore */ }
      }

      // Update manifest
      const manifest = loadManifest(ws);
      for (const card of manifest.cards) card.active = false;
      manifest.cards.push({
        id,
        name: cardName,
        file: savedName,
        detected_language: result.detected_language,
        wi_count: result.wi_count,
        active: true,
        imported_at: new Date().toISOString(),
      });
      saveManifest(ws, manifest);

      return c.json({
        status: 'ok',
        card: { id, name: cardName },
        import: {
          wi_count: result.wi_count,
          wi_total_in_card: result.report.wi_total_in_card,
          wi_skipped: result.report.wi_skipped,
          detected_language: result.detected_language,
          greetings: result.greetings.length,
          has_behavioral_engine: !!result.behavioral_engine,
          warnings: result.report.warnings,
        },
        import_llm: importLLMStatus,
      }, 201);
    } catch (err) {
      fs.unlinkSync(savedPath);
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  // Create a card from JSON body (F1)
  app.post('/admin/cards/create', async (c) => {
    const body = await c.req.json();
    if (!body.name || !body.description) {
      return c.json({ error: 'name and description are required' }, 400);
    }
    const outputFull = outputWantsFull(body.output);
    const includeEmbeddings = responseWantsEmbeddings(body.include_embeddings);

    try {
      const structuredBody = body as Record<string, unknown>;
      const fields = buildStructuredCreateFields(structuredBody);
      const sourceText = resolveCreateSourceText(structuredBody, fields);
      const explicitWiEntries = buildExplicitStructuredWiEntries(structuredBody);
      const result = sourceText
        ? await generateAlanCard({
            sourceText,
            alanConfig: engine.config,
            workspacePath: ws,
            exportCard: false,
            embeddingConfig: buildEmbeddingConfig(engine.config),
            explicitWiEntries,
          })
        : await generateAlanCardFromFields({
            fields,
            sourceText,
            alanConfig: engine.config,
            workspacePath: ws,
            exportCard: false,
            embeddingConfig: buildEmbeddingConfig(engine.config),
            explicitWiEntries,
          });

      const baseline = buildEmotionBaseline(
        result.importResult.behavioral_engine,
      );
      resetCharacterSessionState(ws, baseline);
      engine.reloadCardRuntime();

      const dir = cardsDir(ws);
      fs.mkdirSync(dir, { recursive: true });
      const id = randomUUID();
      const savedName = `${id}.alan.json`;
      fs.writeFileSync(
        path.join(dir, savedName),
        JSON.stringify(result.card, null, 2),
        'utf-8',
      );

      const manifest = loadManifest(ws);
      for (const card of manifest.cards) card.active = false;
      manifest.cards.push({
        id,
        name: body.name,
        file: savedName,
        detected_language: result.card.card_data.detected_language || fields.detected_language,
        wi_count: result.card.wi_entries.length,
        active: true,
        imported_at: new Date().toISOString(),
      });
      saveManifest(ws, manifest);

      if (outputFull) {
        return c.json({
          status: 'ok',
          manifest_id: id,
          card: buildAlanCardResponse(result.card, includeEmbeddings),
          draft_fields: result.extracted_fields ?? fields,
          import: {
            wi_count: result.card.wi_entries.length,
            detected_language: result.card.card_data.detected_language,
            greetings: result.card.greetings.length,
            has_behavioral_engine: !!result.importResult.behavioral_engine,
          },
          llm_stats: result.llmStats,
        }, 201);
      }

      return c.json({
        status: 'ok',
        card: { id, name: body.name },
        import: {
          wi_count: result.card.wi_entries.length,
          detected_language: result.card.card_data.detected_language,
          greetings: result.card.greetings.length,
          has_behavioral_engine: !!result.importResult.behavioral_engine,
        },
        llm_stats: result.llmStats,
      }, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  // Get card detail
  app.get('/admin/cards/:id', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const card = manifest.cards.find(m => m.id === id);
    if (!card) return c.json({ error: 'card not found' }, 404);

    const readFile = (name: string) => {
      const p = path.join(ws, name);
      return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null;
    };

    // Read greetings from internal/greetings.json
    let greetings: string[] = [];
    const greetingsPath = path.join(ws, 'internal', 'greetings.json');
    if (fs.existsSync(greetingsPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(greetingsPath, 'utf-8'));
        greetings = Array.isArray(raw) ? raw : [];
      } catch { /* ignore */ }
    }

    return c.json({
      ...card,
      files: {
        identity: readFile('IDENTITY.md'),
        soul: readFile('SOUL.md'),
        memory: readCardMemory(ws, card.id),
        impulse: readFile('IMPULSE.md'),
        emotion_state: readFile('emotion_state.md'),
        card_data: (() => {
          const p = path.join(ws, 'internal', 'card-data.json');
          return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null;
        })(),
        greetings,
      },
      // Legacy flat fields for backwards compat
      identity: readFile('IDENTITY.md'),
      soul: readFile('SOUL.md'),
      memory: readCardMemory(ws, card.id),
      card_data: (() => {
        const p = path.join(ws, 'internal', 'card-data.json');
        return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null;
      })(),
    });
  });

  // Export a card as ST V2 JSON (F2)
  app.get('/admin/cards/:id/export', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const card = manifest.cards.find(m => m.id === id);
    if (!card) return c.json({ error: 'card not found' }, 404);
    if (!card.active) {
      return c.json({ error: 'can only export the active card (workspace reflects active card state)' }, 400);
    }

    try {
      const exported = exportCard(ws);
      const filename = `${card.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
      c.header('Content-Disposition', `attachment; filename="${filename}"`);
      return c.json(exported);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  app.get('/admin/cards/:id/export-alan', (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const card = manifest.cards.find(m => m.id === id);
    if (!card) return c.json({ error: 'card not found' }, 404);
    try {
      const includeEmbeddings = responseWantsEmbeddings(
        c.req.query('include_embeddings')
      );
      const storedCardPath = path.join(cardsDir(ws), card.file);
      const exported = fs.existsSync(storedCardPath)
        ? JSON.parse(fs.readFileSync(storedCardPath, 'utf-8'))
        : exportAlanCard(ws);
      const filename = `${card.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.alan.json`;
      c.header('Content-Disposition', `attachment; filename="${filename}"`);
      return c.json(buildAlanCardResponse(exported, includeEmbeddings));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  // Activate a card (re-import from stored file)
  app.post('/admin/cards/:id/activate', async (c) => {
    const id = c.req.param('id');
    const manifest = loadManifest(ws);
    const card = manifest.cards.find(m => m.id === id);
    if (!card) return c.json({ error: 'card not found' }, 404);

    const cardPath = path.join(cardsDir(ws), card.file);
    if (!fs.existsSync(cardPath)) {
      return c.json({ error: 'card file missing from storage' }, 500);
    }

    try {
      const result = await importCard(cardPath, ws, {
        reimport: true,
        embeddingConfig: buildEmbeddingConfig(engine.config),
      });

      if (result.from_alan_format) {
        // Alan format: all workspace files already written, skip LLM + session reset
        engine.pipeline.invalidateCardDataCache();
        engine.reloadCardRuntime();
      } else {
        // ST format: run Import LLM + reset session state
        const llmResult = await callImportLLM(engine.config, ws).catch(() => null);
        engine.pipeline.invalidateCardDataCache();
        const baseline = buildEmotionBaseline(
          result.behavioral_engine,
          llmResult?.emotion_baseline,
        );
        resetCharacterSessionState(ws, baseline);
        engine.reloadCardRuntime();
      }

      // Update active status
      for (const m of manifest.cards) m.active = m.id === id;
      saveManifest(ws, manifest);

      return c.json({
        status: 'ok',
        card: { id, name: card.name },
        wi_count: result.wi_count,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  // Generate an Alan card from free-form text (Path B — no ST intermediate format)
  app.post('/admin/cards/generate', async (c) => {
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    if (!body.text || typeof body.text !== 'string') {
      return c.json({ error: 'text field is required' }, 400);
    }
    const outputFull = outputWantsFull(body.output);
    const includeEmbeddings = responseWantsEmbeddings(body.include_embeddings);

    try {
      const result = await generateAlanCard({
        sourceText: body.text,
        alanConfig: engine.config,
        workspacePath: ws,
        exportCard: body.export_alan === true,
        embeddingConfig: buildEmbeddingConfig(engine.config),
      });

      const baseline = buildEmotionBaseline(result.importResult.behavioral_engine);
      resetCharacterSessionState(ws, baseline);

      // Save the alan card for future re-activation (before manifest, so manifest never points at a missing file)
      const id = randomUUID();
      const cardName = result.card.card_data.character_name || 'Generated';
      const dir = cardsDir(ws);
      fs.mkdirSync(dir, { recursive: true });
      const savedCard = exportAlanCard(ws);
      fs.writeFileSync(
        path.join(dir, `${id}.alan.json`),
        JSON.stringify(savedCard, null, 2),
        'utf-8',
      );

      // Register in manifest (file already written above)
      const manifest = loadManifest(ws);
      for (const card of manifest.cards) card.active = false;
      manifest.cards.push({
        id,
        name: cardName,
        file: `${id}.alan.json`,
        detected_language: result.card.card_data.detected_language || 'en',
        wi_count: result.card.wi_entries.length,
        active: true,
        imported_at: new Date().toISOString(),
      });
      saveManifest(ws, manifest);

      // Reload engine state
      engine.pipeline.invalidateCardDataCache();
      engine.reloadCardRuntime();

      // Full output mode: return complete AlanCardV1 JSON
      if (outputFull) {
        return c.json({
          status: 'ok',
          manifest_id: id,
          card: buildAlanCardResponse(result.card, includeEmbeddings),
          draft_fields: result.extracted_fields,
          llm_stats: result.llmStats,
        }, 201);
      }

      // Default: summary output (backward compatible)
      return c.json({
        status: 'ok',
        card: { id, name: cardName },
        import: {
          wi_count: result.importResult.wi_count,
          detected_language: result.importResult.detected_language,
          greetings: result.importResult.greetings.length,
          has_soul: result.card.soul_md.length > 0,
        },
        llm_stats: result.llmStats,
        exported_path: result.exportedPath,
      }, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  return app;
}
