/**
 * Card Assembler — pure code, no LLM.
 * Combines ExtractedFields + optional WI + optional Greetings into an STCardV2Wrapper.
 */

import type { STCardV2Wrapper, STCardWIEntry } from '../types.js';
import type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings } from './types.js';

const SELECTIVE_LOGIC_MAP: Record<string, number> = {
  AND_ANY: 0,
  AND_ALL: 1,
  NOT_ANY: 2,
  NOT_ALL: 3,
};

function toSTCardWIEntry(entry: GeneratedWIEntry, index: number): STCardWIEntry {
  const stEntry: STCardWIEntry = {
    keys: entry.keys,
    content: entry.content,
    enabled: true,
  };

  if (entry.secondary_keys && entry.secondary_keys.length > 0) {
    stEntry.secondary_keys = entry.secondary_keys;
  }
  if (entry.group) {
    stEntry.group = entry.group;
  }
  if (entry.selective_logic) {
    stEntry.selective_logic = SELECTIVE_LOGIC_MAP[entry.selective_logic] ?? 0;
  }

  return stEntry;
}

/**
 * Assemble a complete STCardV2Wrapper from extracted fields and optional generated content.
 */
export function assembleCard(
  fields: ExtractedFields,
  wi?: GeneratedWIEntry[] | null,
  greetings?: GeneratedGreetings | null,
): STCardV2Wrapper {
  const firstMes = greetings?.first_mes?.trim()
    || `*${fields.name} appears before you.*`;

  const alternateGreetings = greetings?.alternate_greetings?.filter(g => g.trim()) ?? [];
  const mesExample = greetings?.mes_example ?? '';

  const wiEntries: STCardWIEntry[] = wi
    ? wi.map((entry, i) => toSTCardWIEntry(entry, i))
    : [];

  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: fields.name,
      description: fields.description,
      personality: fields.personality,
      scenario: fields.scenario,
      first_mes: firstMes,
      mes_example: mesExample,
      alternate_greetings: alternateGreetings,
      system_prompt: fields.system_prompt || undefined,
      tags: fields.tags,
      creator_notes: fields.creator_notes || undefined,
      character_book: wiEntries.length > 0
        ? { entries: wiEntries }
        : undefined,
      extensions: {
        behavioral_engine: {
          schema_version: '1.0',
          emotion_baseline: fields.emotion_baseline,
        },
      },
    },
  };
}
