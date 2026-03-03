/**
 * System 1 — LLM client with tool_use parsing and degradation chain.
 * PRD v6.0 §3.2
 *
 * Uses the dual-format LLM adapter to support both Anthropic and OpenAI providers.
 */

import type { System1Output, EmotionDimension, EventImportance } from '../../types/index.js';
import type { System1CallParams } from './types.js';
import { buildSystem1Prompt } from './prompt.js';
import { PROCESS_EVENT_TOOL } from './schema.js';
import { callLLM } from '../../llm/adapter.js';
import type { ApiFormat } from '../../llm/adapter.js';

const VALID_IMPORTANCES = new Set([0.0, 0.3, 0.6, 1.0]);
const EMOTION_DIMENSIONS: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
const DEFAULT_SYSTEM1_TIMEOUT_MS = 20_000;

function clamp(min: number, max: number, v: number): number {
  return Math.min(max, Math.max(min, v));
}

function nearestImportance(v: number): EventImportance {
  let best: EventImportance = 0.0;
  let bestDist = Infinity;
  for (const imp of [0.0, 0.3, 0.6, 1.0] as EventImportance[]) {
    const dist = Math.abs(v - imp);
    if (dist < bestDist) { bestDist = dist; best = imp; }
  }
  return best;
}

/** Validate and clamp raw tool output into a clean System1Output. */
export function sanitizeOutput(raw: Record<string, unknown>): System1Output {
  const ec = (raw.event_classification ?? {}) as Record<string, unknown>;
  const rawImportance = typeof ec.importance === 'number' ? ec.importance : 0.0;

  const emotionalRaw = (raw.emotional_interpretation ?? {}) as Record<string, number>;
  const emotional: Partial<Record<EmotionDimension, number>> = {};
  for (const d of EMOTION_DIMENSIONS) {
    if (typeof emotionalRaw[d] === 'number') {
      emotional[d] = clamp(-0.3, 0.3, emotionalRaw[d]);
    }
  }

  const mc = (raw.memory_consolidation ?? {}) as Record<string, unknown>;
  const rawCustomDeltas = (raw.custom_deltas ?? {}) as Record<string, unknown>;
  const customDeltas: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawCustomDeltas)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      customDeltas[k] = clamp(-0.5, 0.5, v);
    }
  }

  const rawSocial = (raw.social_actions ?? {}) as Record<string, unknown>;
  const socialActions: NonNullable<System1Output['social_actions']> = {};
  if (typeof rawSocial.should_post === 'boolean') socialActions.should_post = rawSocial.should_post;
  if (typeof rawSocial.post_content === 'string') socialActions.post_content = rawSocial.post_content;
  if (typeof rawSocial.post_mood === 'string') socialActions.post_mood = rawSocial.post_mood;
  if (typeof rawSocial.should_react === 'boolean') socialActions.should_react = rawSocial.should_react;
  if (typeof rawSocial.react_target === 'string') socialActions.react_target = rawSocial.react_target;
  if (rawSocial.react_type === 'like' || rawSocial.react_type === 'comment') {
    socialActions.react_type = rawSocial.react_type;
  }
  if (typeof rawSocial.react_content === 'string') socialActions.react_content = rawSocial.react_content;

  return {
    event_classification: {
      type: typeof ec.type === 'string' ? ec.type : 'system',
      importance: VALID_IMPORTANCES.has(rawImportance) ? rawImportance as EventImportance : nearestImportance(rawImportance),
    },
    emotional_interpretation: emotional,
    cognitive_projection: typeof raw.cognitive_projection === 'string' ? raw.cognitive_projection : '',
    wi_expansion: Array.isArray(raw.wi_expansion) ? raw.wi_expansion.filter((x): x is string => typeof x === 'string') : [],
    impulse_narrative: typeof raw.impulse_narrative === 'string' ? raw.impulse_narrative : '',
    memory_consolidation: {
      should_save: typeof mc.should_save === 'boolean' ? mc.should_save : false,
      summary: typeof mc.summary === 'string' ? mc.summary : '',
    },
    custom_deltas: Object.keys(customDeltas).length > 0 ? customDeltas : undefined,
    social_actions: Object.keys(socialActions).length > 0 ? socialActions : undefined,
  };
}

/** Try to extract JSON from text output via regex (degradation path b). */
function tryRegexParse(text: string): Record<string, unknown> | null {
  // Look for JSON object in the text
  const match = text.match(/\{[\s\S]*"event_classification"[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface System1Config {
  baseUrl: string;
  model: string;
  apiKey?: string;
  apiFormat?: ApiFormat;
  timeoutMs?: number;
}

/**
 * Call System 1 LLM with tool_use and parse the response.
 *
 * Degradation chain:
 *   a. tool_use response → parse directly
 *   b. tool_use fails → try regex parsing from text
 *   c. regex fails → return null
 */
export async function callSystem1(
  params: System1CallParams,
  config: System1Config,
): Promise<System1Output | null> {
  try {
  const promptParams = { ...params, previousImpulse: params.oldImpulse ?? params.previousImpulse };
  const { system, messages } = buildSystem1Prompt(promptParams);

  const format = config.apiFormat ?? 'anthropic';

  const result = await callLLM({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    format,
    system,
    messages,
    maxTokens: 2048,
    tools: [PROCESS_EVENT_TOOL as unknown as { name: string; description: string; input_schema: Record<string, unknown> }],
    toolChoice: { type: 'auto' },
    timeoutMs: config.timeoutMs ?? DEFAULT_SYSTEM1_TIMEOUT_MS,
  });

  if (!result || !result.content || result.content.length === 0) return null;

  // Path a: look for tool_use block
  const toolBlock = result.content.find(b => b.type === 'tool_use' && b.name === 'process_event');
  if (toolBlock && toolBlock.type === 'tool_use') {
    return sanitizeOutput(toolBlock.input);
  }

  // Path b: try regex from text blocks
  const textContent = result.content
    .filter(b => b.type === 'text' && 'text' in b)
    .map(b => (b as { type: 'text'; text: string }).text)
    .join('\n');

  if (textContent) {
    const parsed = tryRegexParse(textContent);
    if (parsed) return sanitizeOutput(parsed);
  }

  // Path c: total failure
  return null;
  } catch {
    return null;
  }
}
