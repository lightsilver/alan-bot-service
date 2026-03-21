/**
 * Alan Native Card Format — export/import compiled workspace snapshots.
 * Zero LLM calls, zero embedding API calls on import.
 */

import fs from 'node:fs';
import path from 'node:path';
import { initDatabase } from '../storage/database.js';
import { WIStore } from '../storage/wi-store.js';
import { enrichAlanCardWithBehavior } from './behavior-contract.js';
import type { WIEntry } from '../types/actions.js';
import type { CardData } from './mapper.js';
import type { AlanCardV1, AlanCardWIEntry, ImportResult } from './types.js';

function readFileOr(filePath: string, fallback: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return fallback;
  }
}

/**
 * Export the active workspace as an AlanCardV1 JSON — a compiled snapshot
 * that can be imported with zero LLM/embedding calls.
 */
export function exportAlanCard(workspacePath: string): AlanCardV1 {
  // 1. Read markdown files
  const identityMd = readFileOr(path.join(workspacePath, 'IDENTITY.md'), '');
  const soulMd = readFileOr(path.join(workspacePath, 'SOUL.md'), '');
  const impulseMd = readFileOr(path.join(workspacePath, 'IMPULSE.md'), '');
  const emotionStateMd = readFileOr(path.join(workspacePath, 'emotion_state.md'), '');

  // 2. Read internal JSON files
  const internalDir = path.join(workspacePath, 'internal');
  let cardData: CardData = {
    system_prompt: '',
    post_history_instructions: '',
    mes_example: '',
    character_name: 'Unknown',
    detected_language: 'en',
  };
  const cardDataPath = path.join(internalDir, 'card-data.json');
  if (fs.existsSync(cardDataPath)) {
    cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as CardData;
  }

  let greetings: string[] = [];
  const greetingsPath = path.join(internalDir, 'greetings.json');
  if (fs.existsSync(greetingsPath)) {
    greetings = JSON.parse(fs.readFileSync(greetingsPath, 'utf-8')) as string[];
  }

  let extensions: Record<string, unknown> | null = null;
  const extensionsPath = path.join(internalDir, 'extensions.json');
  if (fs.existsSync(extensionsPath)) {
    extensions = JSON.parse(fs.readFileSync(extensionsPath, 'utf-8')) as Record<string, unknown>;
  }

  // 3. Read WI entries from SQLite — preserve embeddings as number[]
  const wiEntries: AlanCardWIEntry[] = [];
  try {
    const db = initDatabase(workspacePath);
    const wiStore = new WIStore(db);
    const allEntries = wiStore.getAllEntries();
    for (const entry of allEntries) {
      wiEntries.push(wiEntryToAlanEntry(entry));
    }
    db.close();
  } catch {
    // SQLite may not exist — export with no WI
  }

  return enrichAlanCardWithBehavior({
    spec: 'alan_card_v1',
    spec_version: '1.0',
    compiled_at: new Date().toISOString(),
    identity_md: identityMd,
    soul_md: soulMd,
    impulse_md: impulseMd,
    emotion_state_md: emotionStateMd,
    card_data: cardData,
    greetings,
    extensions,
    wi_entries: wiEntries,
  });
}

/**
 * Import an AlanCardV1 into a workspace — pure file I/O + SQLite, zero network calls.
 */
export function importAlanCard(card: AlanCardV1, workspacePath: string): ImportResult {
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });

  // 1. Write markdown files
  fs.writeFileSync(path.join(workspacePath, 'IDENTITY.md'), card.identity_md, 'utf-8');
  fs.writeFileSync(path.join(workspacePath, 'SOUL.md'), card.soul_md, 'utf-8');
  fs.writeFileSync(path.join(workspacePath, 'IMPULSE.md'), card.impulse_md, 'utf-8');
  fs.writeFileSync(path.join(workspacePath, 'emotion_state.md'), card.emotion_state_md, 'utf-8');

  // 2. Write internal JSON files
  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(card.card_data, null, 2),
    'utf-8',
  );
  fs.writeFileSync(
    path.join(internalDir, 'greetings.json'),
    JSON.stringify(card.greetings, null, 2),
    'utf-8',
  );
  if (card.extensions !== null) {
    fs.writeFileSync(
      path.join(internalDir, 'extensions.json'),
      JSON.stringify(card.extensions, null, 2),
      'utf-8',
    );
  }

  // 3. Write WI entries to SQLite
  const db = initDatabase(workspacePath);
  const wiStore = new WIStore(db);
  wiStore.deleteCardEntries();

  for (const alanEntry of card.wi_entries) {
    const entry = alanEntryToWIEntry(alanEntry);
    wiStore.upsertEntry(entry);
  }
  db.close();

  // 4. Build ImportResult
  const cardData = card.card_data;
  return {
    identity_path: path.join(workspacePath, 'IDENTITY.md'),
    system_prompt: cardData.system_prompt || undefined,
    post_history_instructions: cardData.post_history_instructions || undefined,
    mes_example: cardData.mes_example || '',
    greetings: card.greetings,
    behavioral_engine: cardData.behavioral_engine,
    wi_count: card.wi_entries.length,
    detected_language: cardData.detected_language || 'en',
    report: {
      wi_total_in_card: card.wi_entries.length,
      wi_imported: card.wi_entries.length,
      wi_skipped: 0,
      fields_mapped: ['identity_md', 'soul_md', 'impulse_md', 'emotion_state_md', 'card_data', 'greetings', 'extensions', 'wi_entries'],
      warnings: [],
    },
    from_alan_format: true,
  };
}

/** Convert internal WIEntry → AlanCardWIEntry (embedding: number[] | null). */
function wiEntryToAlanEntry(entry: WIEntry): AlanCardWIEntry {
  return {
    id: entry.id,
    keys: entry.keys,
    secondary_keys: entry.secondary_keys,
    content: entry.content,
    comment: entry.comment,
    selective_logic: entry.selective_logic,
    constant: entry.constant,
    enabled: entry.enabled,
    position: entry.position,
    depth: entry.depth,
    order: entry.order,
    weight: entry.weight,
    probability: entry.probability,
    sticky: entry.sticky,
    cooldown: entry.cooldown,
    delay: entry.delay,
    group: entry.group,
    scan_depth: entry.scan_depth,
    case_sensitive: entry.case_sensitive,
    whole_words: entry.whole_words,
    regex: entry.regex,
    state_conditions: entry.state_conditions,
    temporal_conditions: entry.temporal_conditions,
    embedding: entry.embedding === 'pending' ? null : (entry.embedding ?? null),
    embedding_priority: entry.embedding_priority,
  };
}

/** Convert AlanCardWIEntry → internal WIEntry (embedding: number[] | 'pending'). */
function alanEntryToWIEntry(alanEntry: AlanCardWIEntry): WIEntry {
  return {
    id: alanEntry.id,
    keys: alanEntry.keys,
    secondary_keys: alanEntry.secondary_keys,
    content: alanEntry.content,
    comment: alanEntry.comment,
    selective_logic: alanEntry.selective_logic,
    constant: alanEntry.constant,
    enabled: alanEntry.enabled,
    position: alanEntry.position,
    depth: alanEntry.depth,
    order: alanEntry.order,
    weight: alanEntry.weight,
    probability: alanEntry.probability,
    sticky: alanEntry.sticky,
    cooldown: alanEntry.cooldown,
    delay: alanEntry.delay,
    group: alanEntry.group,
    scan_depth: alanEntry.scan_depth,
    case_sensitive: alanEntry.case_sensitive,
    whole_words: alanEntry.whole_words,
    regex: alanEntry.regex,
    state_conditions: alanEntry.state_conditions,
    temporal_conditions: alanEntry.temporal_conditions,
    embedding: alanEntry.embedding !== null ? alanEntry.embedding : 'pending',
    embedding_priority: alanEntry.embedding_priority,
  };
}
