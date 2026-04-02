/**
 * Alan Assembler — pure code, no LLM.
 * Combines ExtractedFields + SoulWriterResult + optional WI + optional Greetings into an AlanCardV1.
 */

import type { AlanCardV1, AlanCardWIEntry } from '../types.js';
import {
  applyCardRuntimeDefaults,
  type CardData,
} from '../mapper.js';
import type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings, SoulWriterResult } from './types.js';
import { DEFAULT_GENERATED_CUSTOM_EMOTIONS } from './default-custom-emotions.js';

/**
 * Assemble a complete AlanCardV1 from extracted fields and generated content.
 * No LLM calls — pure data transformation.
 */
export function assembleAlanCard(
  fields: ExtractedFields,
  soul: SoulWriterResult | null,
  wi: GeneratedWIEntry[] | null,
  greetings: GeneratedGreetings | null,
): AlanCardV1 {
  // Build IDENTITY.md from extracted fields
  const identityParts = [`# ${fields.name}`];
  if (fields.description) {
    identityParts.push('', '## Description', '', fields.description);
  }
  if (fields.tagline) {
    identityParts.push('', '## Tagline', '', fields.tagline);
  }
  if (fields.personality) {
    identityParts.push('', '## Personality', '', fields.personality);
  }
  if (fields.scenario) {
    identityParts.push('', '## Scenario', '', fields.scenario);
  }
  if (fields.occupation) {
    identityParts.push('', '## Occupation', '', fields.occupation);
  }
  if (fields.appearance_description) {
    identityParts.push('', '## Appearance', '', fields.appearance_description);
  }
  if (fields.interests.length > 0) {
    identityParts.push('', '## Interests', '', fields.interests.join(', '));
  }
  if (fields.tags.length > 0) {
    identityParts.push('', '## Tags', '', fields.tags.join(', '));
  }
  const identityMd = identityParts.join('\n');

  // SOUL.md from soul-writer, fallback empty
  const soulMd = soul?.soul_md ?? '';

  // IMPULSE.md formatted
  const impulseNarrative = soul?.impulse_md ?? 'Waiting...';
  const impulseMd = [
    '# Impulse',
    '',
    'value: 0.300',
    'fired: false',
    'decision: suppress',
    `narrative: ${impulseNarrative}`,
  ].join('\n') + '\n';

  // emotion_state_md — empty, resetCharacterSessionState will generate it
  const emotionStateMd = '';

  // Build card_data
  const cardData = applyCardRuntimeDefaults({
    system_prompt: fields.system_prompt || '',
    post_history_instructions: '',
    mes_example: greetings?.mes_example ?? '',
    character_name: fields.name,
    detected_language: fields.detected_language,
    description: fields.description || undefined,
    personality: fields.personality || undefined,
    scenario: fields.scenario || undefined,
    occupation: fields.occupation || undefined,
    world: fields.scenario || undefined,
    tags: fields.tags,
  });

  // Build greetings array: [first_mes, ...alternate_greetings]
  const firstMes = greetings?.first_mes?.trim()
    || `*${fields.name} appears before you.*`;
  const alternateGreetings = greetings?.alternate_greetings?.filter(g => g.trim()) ?? [];
  const greetingsList = [firstMes, ...alternateGreetings];

  // Merge emotion baseline: soul-writer's takes precedence, fill from extractor
  const emotionBaseline = {
    ...(fields.emotion_baseline ?? {}),
    ...(soul?.emotion_baseline ?? {}),
  };
  const behavioralEngine = {
    schema_version: '1.0',
    emotion_baseline: emotionBaseline,
    custom_emotions: DEFAULT_GENERATED_CUSTOM_EMOTIONS,
  };

  cardData.behavioral_engine = behavioralEngine;

  // Extensions with behavioral engine config
  const extensions: Record<string, unknown> = {
    behavioral_engine: behavioralEngine,
    interests: fields.interests,
    appearance_description: fields.appearance_description,
  };

  // Convert WI entries to AlanCardWIEntry format
  const wiEntries: AlanCardWIEntry[] = wi
    ? wi.map((entry, i) => toAlanWIEntry(entry, i))
    : [];

  return {
    spec: 'alan_card_v1',
    spec_version: '1.0',
    compiled_at: new Date().toISOString(),
    identity_md: identityMd,
    soul_md: soulMd,
    impulse_md: impulseMd,
    emotion_state_md: emotionStateMd,
    card_data: cardData,
    greetings: greetingsList,
    extensions,
    wi_entries: wiEntries,
  };
}

const SELECTIVE_LOGIC_MAP: Record<string, 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL'> = {
  AND_ANY: 'AND_ANY',
  AND_ALL: 'AND_ALL',
  NOT_ANY: 'NOT_ANY',
  NOT_ALL: 'NOT_ALL',
};

function toAlanWIEntry(entry: GeneratedWIEntry, index: number): AlanCardWIEntry {
  const alanEntry: AlanCardWIEntry = {
    id: `wi-${index}`,
    keys: entry.keys,
    content: entry.content,
    enabled: true,
    embedding: null,
  };

  if (entry.secondary_keys && entry.secondary_keys.length > 0) {
    alanEntry.secondary_keys = entry.secondary_keys;
  }
  if (entry.group) {
    alanEntry.group = entry.group;
  }
  if (entry.selective_logic && SELECTIVE_LOGIC_MAP[entry.selective_logic]) {
    alanEntry.selective_logic = SELECTIVE_LOGIC_MAP[entry.selective_logic];
  }

  return alanEntry;
}
