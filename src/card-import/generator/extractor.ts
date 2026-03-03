/**
 * Extractor — LLM tool call to extract structured character fields from free-form text.
 * This is the only fatal LLM step in Path A; failure aborts the entire generation.
 */

import type { AlanConfig } from '../../types/actions.js';
import type { EmotionDimension } from '../../types/index.js';
import type { ExtractedFields, LLMStats } from './types.js';
import { detectLanguage } from '../index.js';

const EMOTION_DIMENSIONS: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];

function buildToolDefinition(lang: string) {
  const descriptions = lang === 'zh' ? {
    tool: '从用户提供的角色设定文档中提取结构化字段。仔细阅读全文，识别角色的核心属性。',
    name: '角色名称。如有多个名字/别名，取最常用的。',
    description: '角色的客观描述：外貌、身份、背景。不含性格。以第三人称书写。',
    personality: '角色的性格特质、行为倾向、说话方式。',
    scenario: '角色所处的场景/世界观背景。如无明确场景，描述默认互动环境。',
    system_prompt: '给 AI 的系统指令（如写作风格要求、禁止事项）。如原文无此类内容，返回空字符串。',
    tags: "分类标签，如 ['female', 'fantasy', 'romance']",
    creator_notes: '原作者的创作说明。如无，返回空字符串。',
    emotion_baseline: '基于性格描述推断的情感基线。开朗角色 joy 偏高，孤僻角色 trust 偏低。',
    detected_language: '原文的主要语言。',
  } : lang === 'ja' ? {
    tool: 'ユーザーが提供したキャラクター設定ドキュメントから構造化フィールドを抽出します。',
    name: 'キャラクター名。複数の名前がある場合、最もよく使われるものを選択。',
    description: 'キャラクターの客観的な説明：外見、アイデンティティ、背景。性格は含まない。三人称で。',
    personality: 'キャラクターの性格特性、行動傾向、話し方。',
    scenario: 'キャラクターの世界観・設定。明確なシナリオがない場合はデフォルトの対話環境を記述。',
    system_prompt: 'AIへのシステム指示。原文にない場合は空文字列を返す。',
    tags: "分類タグ、例: ['female', 'fantasy', 'romance']",
    creator_notes: '作者のクリエイターノート。ない場合は空文字列。',
    emotion_baseline: '性格から推測される感情ベースライン。明るいキャラはjoyが高く、孤独なキャラはtrustが低い。',
    detected_language: '原文の主な言語。',
  } : {
    tool: 'Extract structured fields from a character description document. Read the full text carefully and identify the core attributes.',
    name: 'Character name. If multiple names/aliases exist, pick the most commonly used one.',
    description: 'Objective description: appearance, identity, background. No personality traits. Third person.',
    personality: 'Personality traits, behavioral tendencies, speech patterns.',
    scenario: 'The world/setting the character lives in. If no explicit scenario, describe the default interaction context.',
    system_prompt: 'System instructions for the AI (writing style, restrictions). Return empty string if none found.',
    tags: "Classification tags, e.g. ['female', 'fantasy', 'romance']",
    creator_notes: "The original author's creator notes. Return empty string if none.",
    emotion_baseline: 'Inferred emotion baseline from personality. Cheerful characters have higher joy, isolated ones lower trust.',
    detected_language: 'The primary language of the source text.',
  };

  return {
    name: 'extract_character_fields',
    description: descriptions.tool,
    input_schema: {
      type: 'object' as const,
      required: ['name', 'description', 'personality', 'scenario', 'detected_language'],
      properties: {
        name: { type: 'string', description: descriptions.name },
        description: { type: 'string', description: descriptions.description },
        personality: { type: 'string', description: descriptions.personality },
        scenario: { type: 'string', description: descriptions.scenario },
        system_prompt: { type: 'string', description: descriptions.system_prompt },
        tags: { type: 'array', items: { type: 'string' }, description: descriptions.tags },
        creator_notes: { type: 'string', description: descriptions.creator_notes },
        emotion_baseline: {
          type: 'object',
          description: descriptions.emotion_baseline,
          properties: {
            joy: { type: 'number', minimum: 0, maximum: 1 },
            sadness: { type: 'number', minimum: 0, maximum: 1 },
            anger: { type: 'number', minimum: 0, maximum: 1 },
            anxiety: { type: 'number', minimum: 0, maximum: 1 },
            longing: { type: 'number', minimum: 0, maximum: 1 },
            trust: { type: 'number', minimum: 0, maximum: 1 },
          },
        },
        detected_language: { type: 'string', enum: ['zh', 'ja', 'en'], description: descriptions.detected_language },
      },
    },
  };
}

export interface ExtractResult {
  fields: ExtractedFields;
  stats: LLMStats;
}

/**
 * Extract structured character fields from free-form text via LLM.
 * Returns null if the LLM call fails.
 */
export async function extractCharacterFields(
  sourceText: string,
  config: AlanConfig,
): Promise<ExtractResult | null> {
  const baseUrl = config.import_llm_base_url ?? config.system1_base_url;
  const model = config.import_llm_model ?? config.system1_model;
  const apiKey = config.import_llm_api_key ?? config.s1_api_key;

  const lang = detectLanguage(sourceText);
  const tool = buildToolDefinition(lang);

  const systemPrompt = [
    'You are a character card extraction engine. Given a free-form character description document,',
    'extract structured fields using the extract_character_fields tool.',
    '',
    'Guidelines:',
    '- Read the entire document before extracting.',
    '- description: Objective facts only (appearance, background, identity). No personality.',
    '- personality: All behavioral/speech traits. Include quirks and habits.',
    '- scenario: The world setting. If absent, infer a reasonable default interaction context.',
    '- system_prompt: Only include if the source has explicit AI instructions. Otherwise empty string.',
    '- emotion_baseline: Values 0.1-0.7. Calibrate to the personality described.',
    '- detected_language: The primary language of the source text.',
  ].join('\n');

  const url = `${baseUrl.replace(/\/$/, '')}/v1/messages`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }

  const body = {
    model,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: 'user', content: sourceText }],
    tools: [tool],
    tool_choice: { type: 'tool', name: 'extract_character_fields' },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      console.error(`[extractor] LLM returned ${response.status}`);
      return null;
    }

    const data = await response.json() as {
      content?: Array<{ type: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    if (!data.content || !Array.isArray(data.content)) return null;

    const toolBlock = data.content.find(
      b => b.type === 'tool_use' && b.name === 'extract_character_fields',
    );
    if (!toolBlock?.input) return null;

    const fields = sanitizeExtractedFields(toolBlock.input);

    return {
      fields,
      stats: {
        calls: 1,
        total_input_tokens: data.usage?.input_tokens ?? 0,
        total_output_tokens: data.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[extractor] LLM call failed:', err);
    return null;
  }
}

function sanitizeExtractedFields(raw: Record<string, unknown>): ExtractedFields {
  const emotionRaw = (raw.emotion_baseline ?? {}) as Record<string, number>;
  const baseline: Partial<Record<EmotionDimension, number>> = {};
  for (const d of EMOTION_DIMENSIONS) {
    if (typeof emotionRaw[d] === 'number') {
      baseline[d] = Math.min(1, Math.max(0, emotionRaw[d]));
    }
  }

  const detectedLang = raw.detected_language;
  const validLangs = ['zh', 'ja', 'en'];
  const lang = (typeof detectedLang === 'string' && validLangs.includes(detectedLang)
    ? detectedLang : 'en') as 'zh' | 'ja' | 'en';

  return {
    name: typeof raw.name === 'string' ? raw.name : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    personality: typeof raw.personality === 'string' ? raw.personality : '',
    scenario: typeof raw.scenario === 'string' ? raw.scenario : '',
    system_prompt: typeof raw.system_prompt === 'string' ? raw.system_prompt : '',
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    creator_notes: typeof raw.creator_notes === 'string' ? raw.creator_notes : '',
    emotion_baseline: baseline,
    detected_language: lang,
  };
}
