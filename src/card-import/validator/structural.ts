/**
 * Structural Validator — pure-code validation for ST Card V2 data.
 * No LLM dependency; checks field presence, ranges, and consistency.
 */

import { validateSchemaVersion } from '../schema-version.js';
import { detectLanguage } from '../index.js';
import type { STCardV2 } from '../types.js';
import type { ValidationResult, ValidationIssue } from '../generator/types.js';

/**
 * Validate an ST Card V2 data object.
 * Returns errors (fatal, should block import) and warnings (advisory).
 */
export function validateCard(card: STCardV2): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // --- Errors ---

  if (!card.name?.trim()) {
    errors.push({ field: 'name', code: 'EMPTY_NAME', message: 'Character name is required.' });
  }

  if (!card.description?.trim()) {
    errors.push({ field: 'description', code: 'EMPTY_DESCRIPTION', message: 'Character description is required.' });
  }

  if (!card.first_mes?.trim()) {
    errors.push({ field: 'first_mes', code: 'EMPTY_FIRST_MES', message: 'At least one greeting (first_mes) is required.' });
  }

  // emotion_baseline range check
  const baseline = card.extensions?.behavioral_engine?.emotion_baseline;
  if (baseline) {
    for (const [dim, val] of Object.entries(baseline)) {
      if (typeof val === 'number' && (val < 0 || val > 1)) {
        errors.push({
          field: `emotion_baseline.${dim}`,
          code: 'EMOTION_OUT_OF_RANGE',
          message: `emotion_baseline.${dim} = ${val} is out of [0, 1] range.`,
        });
      }
    }
  }

  // schema_version compatibility
  const schemaVersion = card.extensions?.behavioral_engine?.schema_version;
  try {
    validateSchemaVersion(schemaVersion);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push({ field: 'schema_version', code: 'INCOMPATIBLE_SCHEMA', message: msg });
  }

  // --- Warnings ---

  if (!card.personality?.trim()) {
    warnings.push({ field: 'personality', code: 'EMPTY_PERSONALITY', message: 'Personality field is empty. Consider providing explicit personality traits.' });
  }

  // WI keys duplicate detection
  if (card.character_book?.entries) {
    const entries = Array.isArray(card.character_book.entries)
      ? card.character_book.entries
      : Object.values(card.character_book.entries);

    const allKeys = new Map<string, number>();
    for (const entry of entries) {
      if (!entry.keys) continue;
      const keys = Array.isArray(entry.keys) ? entry.keys : [];
      for (const k of keys) {
        const lower = k.toLowerCase().trim();
        if (!lower) continue;
        allKeys.set(lower, (allKeys.get(lower) ?? 0) + 1);
      }
    }
    for (const [key, count] of allKeys) {
      if (count > 1) {
        warnings.push({
          field: 'character_book.entries',
          code: 'DUPLICATE_WI_KEY',
          message: `WI key "${key}" appears in ${count} entries, which may cause conflicting triggers.`,
        });
      }
    }

    // WI content length (rough token estimate: ~4 chars per token for CJK, ~5 for English)
    for (let i = 0; i < entries.length; i++) {
      const content = entries[i].content ?? '';
      const estimatedTokens = Math.ceil(content.length / 4);
      if (estimatedTokens > 500) {
        warnings.push({
          field: `character_book.entries[${i}].content`,
          code: 'WI_CONTENT_TOO_LONG',
          message: `WI entry content is ~${estimatedTokens} tokens (>${500}). Consider splitting.`,
        });
      }
    }
  }

  // alternate_greetings empty entries
  if (card.alternate_greetings) {
    const empties = card.alternate_greetings.filter(g => !g.trim()).length;
    if (empties > 0) {
      warnings.push({
        field: 'alternate_greetings',
        code: 'EMPTY_ALTERNATE_GREETING',
        message: `${empties} empty alternate greeting(s) found. Consider removing them.`,
      });
    }
  }

  // mes_example format check
  if (card.mes_example?.trim() && !card.mes_example.includes('<START>')) {
    warnings.push({
      field: 'mes_example',
      code: 'MISSING_START_SEPARATOR',
      message: 'mes_example does not contain <START> separator. Expected format: <START>\\n{{char}}: ...',
    });
  }

  // Language consistency check
  if (card.name && card.description && card.personality) {
    const nameLang = detectLanguage(card.name);
    const descLang = detectLanguage(card.description);
    const persLang = detectLanguage(card.personality);
    // Only warn if description and personality disagree (name is often in the character's language)
    if (descLang !== persLang) {
      warnings.push({
        field: 'language_consistency',
        code: 'LANGUAGE_MISMATCH',
        message: `Description language (${descLang}) differs from personality language (${persLang}).`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
