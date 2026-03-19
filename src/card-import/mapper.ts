/**
 * Card Mapper — maps parsed STCardV2 to Alan workspace files.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { WIEntry } from '../types/actions.js';
import { WIStore } from '../storage/wi-store.js';
import { initDatabase } from '../storage/database.js';
import type { STCardV2, BehavioralEngineConfig, ImportReport } from './types.js';
import {
  extractRawEntries,
  normalizeKeys,
  mapSelectiveLogic,
  extractWorldEntries,
} from './wi-utils.js';
import type { RawWIEntry } from './wi-utils.js';

export interface CardData {
  system_prompt: string;
  post_history_instructions: string;
  mes_example: string;
  character_name: string;
  detected_language: string;
  personality?: string;
  scenario?: string;
  behavioral_engine?: BehavioralEngineConfig;
  output_style?: 'default' | 'casual';
  character_book_meta?: {
    name?: string;
    description?: string;
    scan_depth?: number;
    token_budget?: number;
    recursive_scanning?: boolean;
  };
}

export interface MapResult {
  identity_path: string;
  system_prompt: string | undefined;
  post_history_instructions: string | undefined;
  mes_example: string;
  greetings: string[];
  behavioral_engine: BehavioralEngineConfig | undefined;
  wi_count: number;
  report: ImportReport;
}

export function mapCard(card: STCardV2, workspacePath: string): MapResult {
  fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

  const report: ImportReport = {
    wi_total_in_card: 0,
    wi_imported: 0,
    wi_skipped: 0,
    fields_mapped: [],
    warnings: [],
  };

  // 1. Write IDENTITY.md
  const identityPath = path.join(workspacePath, 'IDENTITY.md');
  const identityMd = buildIdentityMd(card);
  fs.writeFileSync(identityPath, identityMd, 'utf-8');
  report.fields_mapped.push('IDENTITY.md');

  // 2. Write greeting pool
  const greetings = [card.first_mes, ...(card.alternate_greetings ?? [])].filter(Boolean);
  const greetingsPath = path.join(workspacePath, 'internal', 'greetings.json');
  fs.writeFileSync(greetingsPath, JSON.stringify(greetings, null, 2), 'utf-8');
  report.fields_mapped.push('internal/greetings.json');

  // 3. Import WI entries to SQLite — supports both array and object-dict formats
  const rawEntries = extractRawEntries(card.character_book);
  const worldEntries = extractWorldEntries((card as any).extensions);
  const allRawEntries = [...rawEntries, ...worldEntries];
  report.wi_total_in_card = allRawEntries.length;

  let wiCount = 0;
  if (allRawEntries.length > 0) {
    const db = initDatabase(workspacePath);
    const wiStore = new WIStore(db);
    // Clear existing card entries before re-import
    wiStore.deleteCardEntries();

    for (const raw of allRawEntries) {
      const keys = normalizeKeys(raw.keys);
      const content = (raw.content ?? '').trim();
      if (!content) {
        report.wi_skipped++;
        continue;
      }
      const entry = mapWIEntry(raw, wiCount);
      wiStore.upsertEntry(entry);
      wiCount++;
    }
    db.close();
  }
  report.wi_imported = wiCount;

  // 4. Extract behavioral_engine
  const behavioralEngine = card.extensions?.behavioral_engine;

  return {
    identity_path: identityPath,
    system_prompt: card.system_prompt || undefined,
    post_history_instructions: card.post_history_instructions || undefined,
    mes_example: card.mes_example || '',
    greetings,
    behavioral_engine: behavioralEngine,
    wi_count: wiCount,
    report,
  };
}

function buildIdentityMd(card: STCardV2): string {
  const sections: string[] = [`# ${card.name}`, ''];
  if (card.description) {
    sections.push('## Description', '', card.description, '');
  }
  if (card.personality) {
    sections.push('## Personality', '', card.personality, '');
  }
  if (card.scenario) {
    sections.push('## Scenario', '', card.scenario, '');
  }
  return sections.join('\n');
}

/**
 * Write card prompt data to internal/card-data.json for use by prompt assembler.
 * Includes character_book metadata (G5).
 */
export function persistCardData(
  card: STCardV2,
  workspacePath: string,
  detectedLanguage: string,
): void {
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });

  const systemPrompt = card.system_prompt
    || [card.description, card.personality, card.scenario].filter(Boolean).join('\n\n');

  const data: CardData = {
    system_prompt: systemPrompt,
    post_history_instructions: card.post_history_instructions || '',
    mes_example: card.mes_example || '',
    character_name: card.name,
    detected_language: detectedLanguage,
    personality: card.personality || undefined,
    scenario: card.scenario || undefined,
    behavioral_engine: card.extensions?.behavioral_engine,
    character_book_meta: card.character_book ? {
      name: card.character_book.name,
      description: card.character_book.description,
      scan_depth: card.character_book.scan_depth,
      token_budget: card.character_book.token_budget,
      recursive_scanning: card.character_book.recursive_scanning,
    } : undefined,
  };

  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(data, null, 2),
    'utf-8',
  );
}

/**
 * Persist full extensions object for round-trip fidelity (G3).
 */
export function persistExtensions(
  extensions: Record<string, unknown> | undefined,
  workspacePath: string,
): void {
  if (!extensions) return;
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'extensions.json'),
    JSON.stringify(extensions, null, 2),
    'utf-8',
  );
}

/**
 * Map a single raw WI entry to a WIEntry.
 *
 * ST cards store WI fields in two places:
 * - Top-level: keys, secondary_keys, content, comment, constant, enabled,
 *   position, selective, insertion_order, use_regex, case_sensitive
 * - extensions.*: selectiveLogic, probability, useProbability, depth,
 *   scan_depth, sticky, cooldown, delay, group, role, exclude_recursion, etc.
 *
 * This function merges both layers, preferring top-level when both exist.
 */
function mapWIEntry(raw: RawWIEntry, index: number): WIEntry {
  const id = `wi-${index}`;
  const keys = normalizeKeys(raw.keys);
  const secondaryKeys = normalizeKeys(raw.secondary_keys);

  // ST puts many runtime fields under entry.extensions
  const ext = (raw as Record<string, unknown>).extensions as Record<string, unknown> | undefined;

  // selective_logic: ST uses top-level `selective` (boolean) + extensions.selectiveLogic (numeric/string)
  const selectiveLogic =
    mapSelectiveLogic(raw.selective_logic) ??
    (ext ? mapSelectiveLogic(ext.selectiveLogic as RawWIEntry['selective_logic']) : undefined) ??
    // If `selective` is true but no explicit logic, default to AND_ANY
    ((raw as Record<string, unknown>).selective === true ? 'AND_ANY' as const : undefined);

  // insertion_order → order
  const order = raw.order ?? (raw as Record<string, unknown>).insertion_order as number | undefined;

  // use_regex → regex
  const regex = raw.regex ?? (raw as Record<string, unknown>).use_regex as boolean | undefined;

  // Fields that live in extensions.* in ST cards
  const probability = raw.probability ?? (ext?.probability as number | undefined);
  const depth = raw.depth ?? (ext?.depth as number | undefined);
  const scanDepth = raw.scan_depth ?? (ext?.scan_depth as number | undefined);
  const sticky = raw.sticky ?? (ext?.sticky as number | undefined);
  const cooldown = raw.cooldown ?? (ext?.cooldown as number | undefined);
  const delay = raw.delay ?? (ext?.delay as number | undefined);
  const group = raw.group ?? (ext?.group as string | undefined);
  const caseSensitive = raw.case_sensitive ?? (ext?.case_sensitive as boolean | undefined);
  const wholeWords = raw.whole_words ?? (ext?.match_whole_words as boolean | undefined);

  // ST entry.name can serve as comment fallback
  const comment = raw.comment ?? (raw as Record<string, unknown>).name as string | undefined;

  return {
    id,
    keys,
    secondary_keys: secondaryKeys.length > 0 ? secondaryKeys : undefined,
    content: (raw.content ?? '').trim(),
    comment: comment || undefined,
    selective_logic: selectiveLogic,
    constant: raw.constant,
    enabled: raw.enabled ?? true,
    position: raw.position,
    depth,
    order,
    weight: raw.weight,
    probability,
    sticky,
    cooldown,
    delay,
    group,
    scan_depth: scanDepth,
    case_sensitive: caseSensitive,
    whole_words: wholeWords,
    regex,
    embedding: 'pending',
    embedding_priority: (keys.length === 0 && !raw.constant) ? 'high' : undefined,
  };
}
