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
    tool: '从角色描述文档生成行为指南（SOUL.md）和初始内心独白（IMPULSE.md）。直接引用源文本中的表达范式、主动触发规则、关系推进策略等行为规则。注意：SOUL.md 必须只包含初始阶段（阶段一）的行为指南，后续阶段的内容标注为[未解锁]。',
    soul_description: '角色行为指南 markdown。包含：说话风格（用词习惯、语气特征、情感表达方式）、反应模式（对不同情境的典型反应）、主动触发行为（含执行模板和 few-shot 示例）、禁忌与底线。关键规则：(1) 关系演进部分只详写初始阶段的行为，后续阶段标注为[未解锁 — 需信任度提升]，不展开具体行为细节；(2) 复杂触发器（如先赞美后打击）必须附带执行模板，明确每一步的输出要求；(3) 禁忌中必须包含"不编造用户未提及的个人细节"。直接引用源文本中的行为规则和表达范式。',
    impulse_narrative: '第一人称内心独白。角色在开始互动前的初始心理状态、期待、担忧。用角色自己的语气写。',
    emotion_baseline: '6维情感基线（0-1），反映角色的默认情感状态。维度：joy, sadness, trust, anxiety, longing, anger。',
  } : lang === 'ja' ? {
    tool: 'キャラクター説明から行動ガイド（SOUL.md）と初期内面独白（IMPULSE.md）を生成します。SOUL.mdは初期段階の行動のみ詳細に記述し、後続段階は[未解放]と表記。',
    soul_description: '行動ガイドmarkdown。話し方、反応パターン、トリガー（実行テンプレート付き）、タブーを含む。関係段階は初期のみ詳細化、後続は[未解放]表記。タブーに「ユーザーが言及していない個人情報を捏造しない」を必ず含める。',
    impulse_narrative: '一人称の内面独白。対話開始前のキャラクターの心理状態。',
    emotion_baseline: '6次元の感情ベースライン（0-1）。次元：joy, sadness, trust, anxiety, longing, anger。',
  } : {
    tool: 'Generate a behavioral guide (SOUL.md) and initial inner monologue (IMPULSE.md) from the character description document. Directly reference behavioral rules, speech patterns, and relationship progression strategies from the source text. SOUL.md must only contain active behaviors for the initial relationship stage; later stages marked as [LOCKED].',
    soul_description: 'Behavioral guide markdown. Include: speech style (word choices, tone, emotional expression), reaction patterns (typical responses to different situations), active triggers (with execution templates and few-shot examples), taboos and boundaries. Key rules: (1) Relationship progression section must only detail the INITIAL stage behaviors; later stages marked as [LOCKED — requires trust level increase] without behavioral details; (2) Complex triggers (e.g., praise-then-attack) must include step-by-step execution templates specifying exact output requirements; (3) Taboos must include "never fabricate personal details the user has not mentioned". Directly reference behavioral rules from the source text.',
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
function buildStructuredSoulSource(fields: ExtractedFields): string {
  return [
    `Character Name: ${fields.name}`,
    fields.tagline ? `Tagline: ${fields.tagline}` : null,
    fields.description ? `Description: ${fields.description}` : null,
    fields.personality ? `Personality: ${fields.personality}` : null,
    fields.occupation ? `Occupation: ${fields.occupation}` : null,
    fields.scenario ? `Scenario: ${fields.scenario}` : null,
    fields.interests.length > 0 ? `Interests: ${fields.interests.join(', ')}` : null,
    fields.appearance_description
      ? `Appearance description: ${fields.appearance_description}`
      : null,
    fields.tags.length > 0 ? `Tags: ${fields.tags.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function callSoulWriter(
  sourceDocument: string,
  fields: ExtractedFields,
  config: AlanConfig,
  logPrefix: string,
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
    '   - Active triggers: situations that make them initiate specific behaviors.',
    '     For EACH trigger, include an EXECUTION TEMPLATE with step-by-step output requirements.',
    '     Example: "Step 1: Open with enthusiastic praise (at least 3 sentences). Step 2: When user responds positively, abruptly switch to cold sarcasm."',
    '   - Boundaries and taboos: what they absolutely will/won\'t do.',
    '     MUST include: "Never fabricate personal details (family, finances, relationships) the user has not explicitly mentioned."',
    '',
    '   RELATIONSHIP STAGES — CRITICAL:',
    '   - Write DETAILED behavior rules ONLY for the INITIAL stage (first encounters, low trust).',
    '   - For later stages (trust building, deep bond), write ONLY a brief summary prefixed with',
    '     "[LOCKED — requires trust level increase]". Do NOT include specific behaviors, physical',
    '     contact descriptions, or vulnerability displays for locked stages. The behavior engine',
    '     will unlock these as the relationship progresses.',
    '',
    '   IMPORTANT: Directly quote or closely paraphrase behavioral rules from the source text.',
    '   Do NOT summarize or abstract away specific behavioral details.',
    '   SOUL.md MUST contain these top-level sections in order:',
    '   - 核心驱动 / Core behavioral premise',
    '   - 说话风格 / Speech style',
    '   - 反应模式 / Reaction patterns',
    '   - 主动触发器 / Active triggers',
    '   - 边界与禁忌 / Boundaries and taboos',
    '   - 关系演进 / Relationship progression',
    '   The active triggers section should contain at least 4 concrete triggers when the source text supports it, and prefer 5-6 when enough material exists.',
    '   Make the sections concrete and substantial. Avoid compressed summaries when the source supports richer detail.',
    '   For speech style and reaction patterns, prefer multiple subsections or bullet groups instead of a short generic paragraph.',
    '   For relationship progression, fully detail the initial stage and still include locked headers for later stages.',
    '',
    '2. IMPULSE narrative — The character\'s inner voice before the first interaction.',
    '   Write a substantive first-person monologue, not a one-line placeholder.',
    '',
    '3. Emotion baseline — Default emotional state reflecting their personality.',
    '',
    `Write in ${lang === 'zh' ? 'Chinese' : lang === 'ja' ? 'Japanese' : 'English'} to match the character.`,
  ].join('\n');

  const userMessage = [
    `Character Name: ${fields.name}`,
    '',
    '--- SOURCE DOCUMENT (complete) ---',
    sourceDocument,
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
    logPrefix,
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

export async function writeSoul(
  sourceText: string,
  fields: ExtractedFields,
  config: AlanConfig,
): Promise<SoulWriterResult | null> {
  const primary = await callSoulWriter(sourceText, fields, config, '[soul-writer]');
  if (primary?.soul_md?.trim()) {
    return primary;
  }

  const retrySource = buildStructuredSoulSource(fields);
  return callSoulWriter(retrySource, fields, config, '[soul-writer][retry]');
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
