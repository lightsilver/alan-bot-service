/**
 * Soul Writer — LLM tool call to generate SOUL.md + IMPULSE.md directly from source text.
 * Non-fatal: returns null on failure.
 *
 * Unlike import-llm.ts which generates SOUL.md from compressed card-data.json,
 * this reads the original rich source text to preserve behavioral rules at full fidelity.
 */

import type { AlanConfig } from '../../types/actions.js';
import type { ExtractedFields, SoulWriterResult, LLMStats } from './types.js';
import { callGeneratorLLM } from './llm-client.js';
import type { ToolDefinition } from './llm-client.js';

function buildToolDefinition(lang: string): ToolDefinition {
  const descriptions = lang === 'zh' ? {
    tool: '从角色描述文档生成行为指南（SOUL.md）和初始内心独白（IMPULSE.md）。直接引用源文本中的表达范式、主动触发规则、关系推进策略等行为规则。',
    soul_description: '角色行为指南 markdown。包含：说话风格（用词习惯、语气特征、情感表达方式）、反应模式（对不同情境的典型反应）、关系推进策略（亲密度如何影响行为）、禁忌与底线。直接引用源文本中的行为规则和表达范式。',
    impulse_narrative: '第一人称内心独白。角色在开始互动前的初始心理状态、期待、担忧。用角色自己的语气写。',
    emotion_baseline: '6维情感基线（0-1），反映角色的默认情感状态。维度：joy, sadness, trust, anxiety, longing, anger。',
  } : lang === 'ja' ? {
    tool: 'キャラクター説明から行動ガイド（SOUL.md）と初期内面独白（IMPULSE.md）を生成します。',
    soul_description: '行動ガイドmarkdown。話し方、反応パターン、関係構築の戦略、タブーを含む。',
    impulse_narrative: '一人称の内面独白。対話開始前のキャラクターの心理状態。',
    emotion_baseline: '6次元の感情ベースライン（0-1）。次元：joy, sadness, trust, anxiety, longing, anger。',
  } : {
    tool: 'Generate a behavioral guide (SOUL.md) and initial inner monologue (IMPULSE.md) from the character description document. Directly reference behavioral rules, speech patterns, and relationship progression strategies from the source text.',
    soul_description: 'Behavioral guide markdown. Include: speech style (word choices, tone, emotional expression), reaction patterns (typical responses to different situations), relationship progression strategy (how intimacy affects behavior), taboos and boundaries. Directly reference behavioral rules from the source text.',
    impulse_narrative: 'First-person inner monologue. The character\'s initial psychological state before starting interaction — expectations, concerns, mood. Write in the character\'s own voice.',
    emotion_baseline: '6-dimension emotion baseline (0-1) reflecting the character\'s default emotional state. Dimensions: joy, sadness, trust, anxiety, longing, anger.',
  };

  return {
    name: 'generate_soul',
    description: descriptions.tool,
    input_schema: {
      type: 'object' as const,
      required: ['soul_description', 'impulse_narrative', 'emotion_baseline'],
      properties: {
        soul_description: { type: 'string', description: descriptions.soul_description },
        impulse_narrative: { type: 'string', description: descriptions.impulse_narrative },
        emotion_baseline: {
          type: 'object',
          description: descriptions.emotion_baseline,
          properties: {
            joy: { type: 'number' },
            sadness: { type: 'number' },
            trust: { type: 'number' },
            anxiety: { type: 'number' },
            longing: { type: 'number' },
            anger: { type: 'number' },
          },
        },
      },
    },
  };
}

/**
 * Generate SOUL.md + IMPULSE.md from the original source text and extracted fields.
 * Returns null if the LLM call fails.
 */
export async function writeSoul(
  sourceText: string,
  fields: ExtractedFields,
  config: AlanConfig,
): Promise<SoulWriterResult | null> {
  const baseUrl = config.import_llm_base_url ?? config.system1_base_url;
  const model = config.import_llm_model ?? config.system1_model;
  const apiKey = config.import_llm_api_key ?? config.s1_api_key;
  const format = config.import_llm_api_format ?? config.system1_api_format ?? 'anthropic';

  const lang = fields.detected_language;
  const toolDef = buildToolDefinition(lang);

  const systemPrompt = [
    'You are a character behavior designer for a roleplay companion system.',
    'Given the FULL source document describing a character, generate:',
    '',
    '1. SOUL.md — A behavioral guide that captures HOW the character acts, not just WHO they are.',
    '   Focus on:',
    '   - Speech patterns: word choices, sentence structures, verbal tics, tone shifts',
    '   - Reaction patterns: how they respond to affection, conflict, embarrassment, etc.',
    '   - Relationship progression: how behavior changes as intimacy/trust grows',
    '   - Boundaries and taboos: what they absolutely will/won\'t do',
    '   - Active triggers: situations that make them initiate specific behaviors',
    '   IMPORTANT: Directly quote or closely paraphrase behavioral rules from the source text.',
    '   Do NOT summarize or abstract away specific behavioral details.',
    '',
    '2. IMPULSE narrative — The character\'s inner voice before the first interaction.',
    '',
    '3. Emotion baseline — Default emotional state reflecting their personality.',
    '',
    `Write in ${lang === 'zh' ? 'Chinese' : lang === 'ja' ? 'Japanese' : 'English'} to match the character.`,
  ].join('\n');

  const userMessage = [
    `Character Name: ${fields.name}`,
    '',
    '--- SOURCE DOCUMENT (complete) ---',
    sourceText,
    '--- END SOURCE DOCUMENT ---',
    '',
    'Generate the behavioral guide (soul_description), initial inner monologue (impulse_narrative),',
    'and emotion baseline from the source document above.',
  ].join('\n');

  const result = await callGeneratorLLM({
    baseUrl,
    model,
    apiKey,
    format,
    systemPrompt,
    userMessage,
    toolName: 'generate_soul',
    toolDef,
    maxTokens: 8192,
    logPrefix: '[soul-writer]',
  });

  if (!result) return null;

  return {
    soul_md: sanitizeSoulMd(result.input.soul_description),
    impulse_md: typeof result.input.impulse_narrative === 'string'
      ? result.input.impulse_narrative
      : '',
    emotion_baseline: sanitizeEmotionBaseline(result.input.emotion_baseline),
    stats: {
      calls: 1,
      total_input_tokens: result.usage.input_tokens,
      total_output_tokens: result.usage.output_tokens,
    },
  };
}

function sanitizeSoulMd(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function sanitizeEmotionBaseline(
  raw: unknown,
): SoulWriterResult['emotion_baseline'] {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, number> = {};
  const dims = ['joy', 'sadness', 'trust', 'anxiety', 'longing', 'anger'] as const;
  for (const dim of dims) {
    const val = (raw as Record<string, unknown>)[dim];
    if (typeof val === 'number' && val >= 0 && val <= 1) {
      result[dim] = Math.round(val * 1000) / 1000;
    }
  }
  return result;
}
