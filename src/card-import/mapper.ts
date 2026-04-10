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

/** A single stage in a character-authored proactive ladder. */
export interface ProactiveStage {
  /** Minimum turn count for this stage (inclusive). */
  minTurns: number;
  /** Maximum turn count for this stage (inclusive). null = unbounded. */
  maxTurns: number | null;
  /** Required silence in minutes before proactive trigger fires. */
  silenceMinutes: number;
  /** Theme for the proactive message at this stage (e.g. 'curiosity', 'concern'). */
  theme?: string;
  /** Tone modifier (e.g. 'playful', 'warm', 'direct'). */
  tone?: string;
}

export interface CardData {
  system_prompt: string;
  post_history_instructions: string;
  mes_example: string;
  character_name: string;
  detected_language: string;
  relationship_context?: Record<string, unknown>;
  emotion_dials?: Record<string, unknown>;
  personality?: string;
  scenario?: string;
  description?: string;
  occupation?: string;
  world?: string;
  tags?: string[];
  /** Authoring/compile-time metadata — not a direct runtime consumer field. */
  behavior_profile?: Record<string, unknown>;
  behavioral_engine?: BehavioralEngineConfig;
  output_style?: 'default' | 'casual';
  /** Character-authored proactive stage ladder. */
  proactive_stages?: ProactiveStage[];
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

export const DEFAULT_CARD_RELATIONSHIP_CONTEXT = {
  level: 1,
  effective_level: 1,
  warmth_boosted: false,
  installed_skills: [] as string[],
  active_scenario: null as null,
};

export const DEFAULT_CARD_EMOTION_DIALS = {
  intensity: 50,
  resilience: 50,
  expressiveness: 50,
  restraint: 50,
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function applyCardRuntimeDefaults(cardData: CardData): CardData {
  const relationship = asRecord(cardData.relationship_context);
  const dials = asRecord(cardData.emotion_dials);

  return {
    ...cardData,
    relationship_context: {
      ...DEFAULT_CARD_RELATIONSHIP_CONTEXT,
      ...(relationship ?? {}),
    },
    emotion_dials: {
      intensity:
        asFiniteNumber(dials?.intensity) ?? DEFAULT_CARD_EMOTION_DIALS.intensity,
      resilience:
        asFiniteNumber(dials?.resilience) ?? DEFAULT_CARD_EMOTION_DIALS.resilience,
      expressiveness:
        asFiniteNumber(dials?.expressiveness) ?? DEFAULT_CARD_EMOTION_DIALS.expressiveness,
      restraint:
        asFiniteNumber(dials?.restraint) ?? DEFAULT_CARD_EMOTION_DIALS.restraint,
    },
  };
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

  const normalized = applyCardRuntimeDefaults(data);

  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(normalized, null, 2),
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

// ── Helpers for safe type coercion ──

function asBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function asStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

/**
 * Normalize ST position field to a numeric value.
 * ST V2/V3 use strings: 'before_char' (0), 'after_char' (1), or numbers 0-7.
 */
function normalizePosition(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (v === 'before_char') return 0;
  if (v === 'after_char') return 1;
  if (v === 'before_author_note' || v === 'before_an') return 2;
  if (v === 'after_author_note' || v === 'after_an') return 3;
  if (v === 'at_depth') return 4;
  return undefined;
}

/**
 * Map a single raw WI entry to a WIEntry.
 *
 * Exhaustive V2+V3 compatibility: merges fields from both top-level and
 * the entry.extensions sub-object where ST stores most runtime parameters.
 *
 * Field resolution order: top-level > extensions.* > undefined
 * Exception: selective_logic merges from 3 sources (selective_logic, selective, extensions.selectiveLogic)
 */
function mapWIEntry(raw: RawWIEntry, index: number): WIEntry {
  const id = `wi-${index}`;
  const keys = normalizeKeys(raw.keys);
  const secondaryKeys = normalizeKeys(raw.secondary_keys);
  const ext = raw.extensions ?? {};

  // ── comment: top-level comment > top-level name (V3) ──
  const comment = asStr(raw.comment) ?? asStr(raw.name);

  // ── selective_logic: 3 sources ──
  // 1. Alan-native: raw.selective_logic (number/string)
  // 2. ST extensions: extensions.selectiveLogic (number/string)
  // 3. ST top-level: raw.selective (boolean) → AND_ANY if true
  const selectiveLogic =
    mapSelectiveLogic(raw.selective_logic) ??
    mapSelectiveLogic(ext.selectiveLogic as RawWIEntry['selective_logic']) ??
    (raw.selective === true ? 'AND_ANY' as const : undefined);

  // ── order: Alan order > ST insertion_order ──
  const order = asNum(raw.order) ?? asNum(raw.insertion_order);

  // ── position: normalize string/number ──
  const position = normalizePosition(raw.position) ?? normalizePosition(ext.position);

  // ── regex: Alan regex > ST use_regex ──
  const regex = asBool(raw.regex) ?? asBool(raw.use_regex);

  // ── Fields from extensions.* (ST puts these there, not top-level) ──
  const probability = asNum(raw.probability) ?? asNum(ext.probability);
  const depth = asNum(raw.depth) ?? asNum(ext.depth);
  const scanDepth = asNum(raw.scan_depth) ?? asNum(ext.scan_depth);
  const sticky = asNum(raw.sticky) ?? asNum(ext.sticky);
  const cooldown = asNum(raw.cooldown) ?? asNum(ext.cooldown);
  const delay = asNum(raw.delay) ?? asNum(ext.delay);
  const weight = asNum(raw.weight) ?? asNum(ext.group_weight);
  const group = asStr(raw.group) ?? asStr(ext.group);
  const caseSensitive = asBool(raw.case_sensitive) ?? asBool(ext.case_sensitive);
  const wholeWords = asBool(raw.whole_words) ?? asBool(ext.match_whole_words);

  return {
    id,
    keys,
    secondary_keys: secondaryKeys.length > 0 ? secondaryKeys : undefined,
    content: (raw.content ?? '').trim(),
    comment: comment || undefined,
    selective_logic: selectiveLogic,
    constant: raw.constant,
    enabled: raw.enabled ?? true,
    position,
    depth,
    order,
    weight,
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
