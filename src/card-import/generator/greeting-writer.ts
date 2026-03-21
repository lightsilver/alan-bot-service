/**
 * Greeting Writer — LLM tool call to generate first_mes, alternate_greetings, and mes_example.
 * Non-fatal: returns null on failure (card uses a default placeholder greeting).
 */

import type { AlanConfig } from '../../types/actions.js';
import type { ExtractedFields, GeneratedGreetings, LLMStats } from './types.js';
import { callGeneratorLLM } from './llm-client.js';
import type { ToolDefinition } from './llm-client.js';

function buildToolDefinition(lang: string): ToolDefinition {
  const descriptions = lang === 'zh' ? {
    tool: '为角色创作开场白和对话范例。开场白应展现角色性格和场景氛围，对话范例应展示角色的说话风格和互动模式。',
    first_mes: '主要开场白。角色向用户（{{user}}）打招呼或引入场景。应包含动作描写和对话。',
    alternate_greetings: '2-3 个替代开场白，展示不同场景或情绪状态下的开场。',
    mes_example: '对话范例，用 <START> 分隔多段示例。格式：`<START>\\n{{char}}: ...\\n{{user}}: ...\\n{{char}}: ...`',
  } : lang === 'ja' ? {
    tool: 'キャラクターの挨拶と会話例を作成します。挨拶はキャラクターの性格とシーンの雰囲気を反映すべきです。',
    first_mes: 'メインの挨拶。キャラクターが{{user}}に話しかける。動作描写と会話を含む。',
    alternate_greetings: '2-3個の代替挨拶。異なるシーンや感情状態での開始。',
    mes_example: '会話例。<START>で区切る。形式: `<START>\\n{{char}}: ...\\n{{user}}: ...\\n{{char}}: ...`',
  } : {
    tool: 'Write greetings and dialogue examples for the character. Greetings should showcase personality and scene atmosphere. Examples should demonstrate speech patterns and interaction style.',
    first_mes: 'Main greeting. The character addresses {{user}} or sets the scene. Include action descriptions and dialogue.',
    alternate_greetings: '2-3 alternate greetings showing different scenarios or emotional states.',
    mes_example: 'Dialogue examples separated by <START>. Format: `<START>\\n{{char}}: ...\\n{{user}}: ...\\n{{char}}: ...`',
  };

  return {
    name: 'write_greetings',
    description: descriptions.tool,
    input_schema: {
      type: 'object' as const,
      required: ['first_mes', 'alternate_greetings', 'mes_example'],
      properties: {
        first_mes: { type: 'string', description: descriptions.first_mes },
        alternate_greetings: { type: 'array', items: { type: 'string' }, description: descriptions.alternate_greetings },
        mes_example: { type: 'string', description: descriptions.mes_example },
      },
    },
  };
}

export interface GreetingResult {
  greetings: GeneratedGreetings;
  stats: LLMStats;
}

/**
 * Generate greetings and dialogue examples from extracted character fields.
 * Returns null if the LLM call fails.
 */
export async function writeGreetings(
  fields: ExtractedFields,
  config: AlanConfig,
  sourceText?: string,
): Promise<GreetingResult | null> {
  const baseUrl = config.import_llm_base_url ?? config.system1_base_url;
  const model = config.import_llm_model ?? config.system1_model;
  const apiKey = config.import_llm_api_key ?? config.s1_api_key;
  const format = config.import_llm_api_format ?? config.system1_api_format ?? 'anthropic';

  const lang = fields.detected_language;
  const toolDef = buildToolDefinition(lang);

  const systemPrompt = [
    'You are a character greeting writer for a roleplay system.',
    'Given a character\'s structured fields, write an engaging first greeting,',
    'alternate greetings, and dialogue examples that capture the character\'s voice.',
    '',
    'Guidelines:',
    '- first_mes: Set the scene. Include *action descriptions* and "dialogue". Use {{user}} for the user.',
    '- alternate_greetings: Different situations — a different time of day, mood, or context.',
    '- mes_example: Show realistic back-and-forth. Use {{char}} and {{user}} placeholders.',
    '  Separate examples with <START>.',
    `- Write in ${lang === 'zh' ? 'Chinese' : lang === 'ja' ? 'Japanese' : 'English'} to match the character.`,
  ].join('\n');

  const userMessage = [
    `Name: ${fields.name}`,
    '',
    `Description: ${fields.description}`,
    '',
    `Personality: ${fields.personality}`,
    '',
    `Scenario: ${fields.scenario}`,
    ...(sourceText ? ['', 'Source context:', '', sourceText] : []),
  ].join('\n');

  const result = await callGeneratorLLM({
    baseUrl,
    model,
    apiKey,
    format,
    systemPrompt,
    userMessage,
    toolName: 'write_greetings',
    toolDef,
    logPrefix: '[greeting-writer]',
  });

  if (!result) return null;

  return {
    greetings: sanitizeGreetings(result.input),
    stats: {
      calls: 1,
      total_input_tokens: result.usage.input_tokens,
      total_output_tokens: result.usage.output_tokens,
    },
  };
}

function sanitizeGreetings(raw: Record<string, unknown>): GeneratedGreetings {
  return {
    first_mes: typeof raw.first_mes === 'string' ? raw.first_mes : '',
    alternate_greetings: Array.isArray(raw.alternate_greetings)
      ? raw.alternate_greetings.filter((g): g is string => typeof g === 'string' && g.trim() !== '')
      : [],
    mes_example: typeof raw.mes_example === 'string' ? raw.mes_example : '',
  };
}
