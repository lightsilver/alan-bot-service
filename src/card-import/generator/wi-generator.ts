/**
 * WI Generator — LLM tool call to generate World Info entries from character fields.
 * Non-fatal: returns null on failure (card is created without WI).
 */

import type { AlanConfig } from '../../types/actions.js';
import type { ExtractedFields, GeneratedWIEntry, LLMStats } from './types.js';

function buildToolDefinition(lang: string) {
  const descriptions = lang === 'zh' ? {
    tool: '分析角色的描述、性格、场景，提取值得记录的知识单元生成 World Info 条目。每个条目应覆盖一个独立概念（角色、地点、物品、关系、事件）。',
    entries: '生成的 World Info 条目列表。数量取决于原文复杂度，通常 5-20 条。',
    keys: '触发关键词列表。每个关键词应是对话中可能出现的词。包含主要名称和别名。',
    secondary_keys: '辅助关键词（AND 逻辑）。用于精确匹配。',
    content: '条目正文。以客观第三人称描述，包含足够上下文使 AI 能正确引用此知识。',
    group: '分组名。同类条目用相同 group。',
    selective_logic: 'secondary_keys 的匹配逻辑。默认 AND_ANY。',
  } : lang === 'ja' ? {
    tool: 'キャラクターの説明、性格、シナリオを分析し、World Info エントリーを生成します。',
    entries: '生成された World Info エントリーリスト。',
    keys: 'トリガーキーワードリスト。会話に出現する可能性のある単語を含む。',
    secondary_keys: '補助キーワード（AND ロジック）。',
    content: 'エントリー本文。客観的な三人称で記述。',
    group: 'グループ名。同類のエントリーは同じグループ。',
    selective_logic: 'secondary_keys のマッチングロジック。デフォルト AND_ANY。',
  } : {
    tool: 'Analyze the character description, personality, and scenario to generate World Info entries. Each entry covers one independent concept (character, location, item, relationship, event).',
    entries: 'List of generated World Info entries. Count depends on source complexity, typically 5-20.',
    keys: 'Trigger keyword list. Each keyword should be a word likely to appear in conversation. Include main names and aliases.',
    secondary_keys: 'Secondary keywords (AND logic). For precise matching.',
    content: 'Entry body. Objective third-person description with enough context for AI to reference correctly.',
    group: 'Group name. Related entries share the same group.',
    selective_logic: 'Matching logic for secondary_keys. Default AND_ANY.',
  };

  return {
    name: 'generate_world_info',
    description: descriptions.tool,
    input_schema: {
      type: 'object' as const,
      required: ['entries'],
      properties: {
        entries: {
          type: 'array',
          items: {
            type: 'object',
            required: ['keys', 'content'],
            properties: {
              keys: { type: 'array', items: { type: 'string' }, description: descriptions.keys },
              secondary_keys: { type: 'array', items: { type: 'string' }, description: descriptions.secondary_keys },
              content: { type: 'string', description: descriptions.content },
              group: { type: 'string', description: descriptions.group },
              selective_logic: { type: 'string', enum: ['AND_ANY', 'AND_ALL', 'NOT_ANY', 'NOT_ALL'], description: descriptions.selective_logic },
            },
          },
          description: descriptions.entries,
        },
      },
    },
  };
}

export interface WIGenerateResult {
  entries: GeneratedWIEntry[];
  stats: LLMStats;
}

/**
 * Generate World Info entries from extracted character fields.
 * Returns null if the LLM call fails.
 */
export async function generateWorldInfo(
  fields: ExtractedFields,
  config: AlanConfig,
): Promise<WIGenerateResult | null> {
  const baseUrl = config.import_llm_base_url ?? config.system1_base_url;
  const model = config.import_llm_model ?? config.system1_model;
  const apiKey = config.import_llm_api_key ?? config.s1_api_key;

  const lang = fields.detected_language;
  const tool = buildToolDefinition(lang);

  const systemPrompt = [
    'You are a World Info generator for a character roleplay system.',
    'Given a character\'s structured fields, generate World Info entries that capture important',
    'knowledge units: characters, locations, items, relationships, events, lore.',
    '',
    'Guidelines:',
    '- Each entry should cover ONE independent concept.',
    '- keys: words that would naturally appear in conversation to trigger this entry.',
    '- content: concise, objective, third-person. Include enough context for the AI to use.',
    '- Group related entries (e.g., entries about the same faction).',
    '- Generate 5-20 entries depending on the richness of the source material.',
  ].join('\n');

  const userMessage = [
    `Name: ${fields.name}`,
    '',
    `Description: ${fields.description}`,
    '',
    `Personality: ${fields.personality}`,
    '',
    `Scenario: ${fields.scenario}`,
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
    messages: [{ role: 'user', content: userMessage }],
    tools: [tool],
    tool_choice: { type: 'tool', name: 'generate_world_info' },
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      console.error(`[wi-generator] LLM returned ${response.status}`);
      return null;
    }

    const data = await response.json() as {
      content?: Array<{ type: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    if (!data.content || !Array.isArray(data.content)) return null;

    const toolBlock = data.content.find(
      b => b.type === 'tool_use' && b.name === 'generate_world_info',
    );
    if (!toolBlock?.input) return null;

    const entries = sanitizeWIEntries(toolBlock.input);

    return {
      entries,
      stats: {
        calls: 1,
        total_input_tokens: data.usage?.input_tokens ?? 0,
        total_output_tokens: data.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[wi-generator] LLM call failed:', err);
    return null;
  }
}

function sanitizeWIEntries(raw: Record<string, unknown>): GeneratedWIEntry[] {
  const rawEntries = raw.entries;
  if (!Array.isArray(rawEntries)) return [];

  const validLogics = ['AND_ANY', 'AND_ALL', 'NOT_ANY', 'NOT_ALL'];

  return rawEntries
    .filter((e): e is Record<string, unknown> => e != null && typeof e === 'object')
    .map(e => {
      const keys = Array.isArray(e.keys)
        ? e.keys.filter((k): k is string => typeof k === 'string' && k.trim() !== '')
        : [];
      const content = typeof e.content === 'string' ? e.content.trim() : '';
      if (keys.length === 0 || !content) return null;

      const entry: GeneratedWIEntry = { keys, content };

      if (Array.isArray(e.secondary_keys)) {
        const sk = e.secondary_keys.filter((k): k is string => typeof k === 'string' && k.trim() !== '');
        if (sk.length > 0) entry.secondary_keys = sk;
      }
      if (typeof e.group === 'string' && e.group.trim()) {
        entry.group = e.group.trim();
      }
      if (typeof e.selective_logic === 'string' && validLogics.includes(e.selective_logic)) {
        entry.selective_logic = e.selective_logic as GeneratedWIEntry['selective_logic'];
      }

      return entry;
    })
    .filter((e): e is GeneratedWIEntry => e !== null);
}
