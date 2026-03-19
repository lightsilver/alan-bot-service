/**
 * Shared WI utility functions — used by both card-import/mapper.ts and server/routes/worldbooks.ts.
 */

import type { WIEntry } from '../types/actions.js';

/**
 * Raw WI entry as found in ST card V2/V3 JSON or worldbook JSON.
 *
 * ST cards use two naming conventions across versions:
 * - Top-level: insertion_order, selective (bool), use_regex, case_sensitive, name
 * - extensions.*: selectiveLogic (numeric/string), probability, depth, scan_depth,
 *   sticky, cooldown, delay, group, match_whole_words, role, useProbability,
 *   exclude_recursion, position (numeric), display_index, automation_id, triggers,
 *   group_override, group_weight, use_group_scoring, vectorized, ignore_budget,
 *   delay_until_recursion, prevent_recursion, outlet_name,
 *   match_character_description, match_character_personality,
 *   match_character_depth_prompt, match_creator_notes,
 *   match_persona_description, match_scenario
 *
 * Alan WIEntry uses: order, selective_logic, regex, whole_words, etc.
 * This type covers both conventions so the mapper can merge them.
 */
export type RawWIEntry = {
  // === Keys & content (universal) ===
  keys?: string[] | string;
  secondary_keys?: string[] | string;
  content?: string;
  comment?: string;
  name?: string;                // V3 top-level; used as comment fallback

  // === Alan-native field names ===
  selective_logic?: number | 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL';
  constant?: boolean;
  enabled?: boolean;
  position?: number | string;   // Alan uses number; ST uses 'before_char'/'after_char'
  depth?: number;
  order?: number;
  weight?: number;
  probability?: number;
  sticky?: number;
  cooldown?: number;
  delay?: number;
  group?: string;
  scan_depth?: number;
  case_sensitive?: boolean;
  whole_words?: boolean;
  regex?: boolean;

  // === ST-specific aliases (V2/V3 top-level) ===
  insertion_order?: number;     // → order
  selective?: boolean;          // → selective_logic (with extensions.selectiveLogic)
  use_regex?: boolean;          // → regex
  display_index?: number;       // display only, preserved for round-trip

  // === ST extensions sub-object ===
  extensions?: Record<string, unknown>;

  // === Catch-all for unknown fields ===
  [key: string]: unknown;
};

/**
 * Normalize keys from various formats to a clean string array.
 * Handles: string[] (trim each), string (split by comma), undefined (empty array).
 */
export function normalizeKeys(keys: string[] | string | undefined): string[] {
  if (!keys) return [];
  if (Array.isArray(keys)) return keys.map(k => String(k).trim()).filter(Boolean);
  return keys
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);
}

/**
 * Map selective_logic from numeric (ST card) or string form to WIEntry enum.
 */
export function mapSelectiveLogic(
  logic: RawWIEntry['selective_logic'],
): WIEntry['selective_logic'] {
  if (logic === 'AND_ANY' || logic === 'AND_ALL' || logic === 'NOT_ANY' || logic === 'NOT_ALL') {
    return logic;
  }
  if (logic === 0) return 'AND_ANY';
  if (logic === 1) return 'AND_ALL';
  if (logic === 2) return 'NOT_ANY';
  if (logic === 3) return 'NOT_ALL';
  return undefined;
}

/**
 * Extract raw WI entries from various container shapes:
 * - { entries: [...] } — ST array style
 * - { entries: { "0": {...}, "1": {...} } } — ST object-dict style
 * - Nested under lorebook / worldbook / character_book (same two sub-variants)
 */
export function extractRawEntries(payload: unknown): RawWIEntry[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;

  // Direct: { entries: [...] }
  if (Array.isArray(obj.entries)) return obj.entries as RawWIEntry[];

  // Direct: { entries: { id: entry } }
  if (obj.entries && typeof obj.entries === 'object') {
    return Object.values(obj.entries as Record<string, unknown>) as RawWIEntry[];
  }

  // Nested under lorebook / worldbook / character_book
  const nested = ['lorebook', 'worldbook', 'character_book']
    .map(k => obj[k])
    .find(v => !!v && typeof v === 'object') as Record<string, unknown> | undefined;
  if (nested) {
    if (Array.isArray(nested.entries)) return nested.entries as RawWIEntry[];
    if (nested.entries && typeof nested.entries === 'object') {
      return Object.values(nested.entries as Record<string, unknown>) as RawWIEntry[];
    }
  }

  return [];
}

export function extractWorldEntries(extensions?: Record<string, unknown>): RawWIEntry[] {
  if (!extensions?.world) return [];
  return extractRawEntries(extensions.world);
}
