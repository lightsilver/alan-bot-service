import type { AlanConfig } from '../types/actions.js';

export type ParamType = 'number' | 'enum' | 'boolean' | 'string';

export interface SchemaParam {
  key: string;
  group: string;
  type: ParamType;
  description: string;
  default: unknown;
  current?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

const PARAM_DEFINITIONS: Omit<SchemaParam, 'current'>[] = [
  // ---- S1 ----
  {
    key: 'system1_base_url',
    group: 's1',
    type: 'string',
    description: 'LLM Gateway base URL for System 1',
    default: 'http://127.0.0.1:8080',
  },
  {
    key: 'system1_model',
    group: 's1',
    type: 'string',
    description: 'System 1 model name',
    default: 'gemini-2.5-flash',
  },
  {
    key: 'system1_api_format',
    group: 's1',
    type: 'enum',
    description: 'API format for System 1',
    default: 'anthropic',
    options: ['anthropic', 'openai'],
  },
  {
    key: 's1_timeout_ms',
    group: 's1',
    type: 'number',
    description: 'Timeout (ms) for System 1 LLM call before degrade fallback',
    default: 20000,
    min: 1000,
    max: 120000,
    step: 1000,
  },

  // ---- S2 ----
  {
    key: 'system2_base_url',
    group: 's2',
    type: 'string',
    description: 'LLM Gateway base URL for System 2',
    default: 'http://127.0.0.1:8080',
  },
  {
    key: 'system2_model',
    group: 's2',
    type: 'string',
    description: 'System 2 model name',
    default: 'claude-opus-4-6',
  },
  {
    key: 'system2_api_format',
    group: 's2',
    type: 'enum',
    description: 'API format for System 2',
    default: 'anthropic',
    options: ['anthropic', 'openai'],
  },
  {
    key: 's2_timeout_ms',
    group: 's2',
    type: 'number',
    description: 'Timeout (ms) for a single System 2 LLM attempt before retry/degrade fallback',
    default: 20000,
    min: 1000,
    max: 120000,
    step: 1000,
  },
  {
    key: 's2_max_tokens',
    group: 's2',
    type: 'number',
    description: 'Max tokens for System 2 response',
    default: 4000,
    min: 256,
    max: 32000,
    step: 256,
  },
  {
    key: 's2_degrade_style',
    group: 's2',
    type: 'enum',
    description: 'S2 degrade style: legacy returns "..."; kaomoji uses kaomoji fallback',
    default: 'legacy',
    options: ['legacy', 'kaomoji'],
  },

  // ---- Impulse ----
  {
    key: 'fire_threshold',
    group: 'impulse',
    type: 'number',
    description: 'Fire threshold for impulse — above this value the agent will reply',
    default: 0.15,
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'user_message_increment',
    group: 'impulse',
    type: 'number',
    description: 'Base impulse increment when a user message is received',
    default: 0.1,
    min: 0,
    max: 1,
    step: 0.01,
  },

  // ---- Emotion ----
  // (emotion params are mostly runtime; no direct config knobs yet)

  // ---- WI ----
  {
    key: 'wi_activation_threshold',
    group: 'wi',
    type: 'number',
    description: 'WI activation threshold — entries scoring above this are included in context',
    default: 0.5,
    min: 0,
    max: 1,
    step: 0.01,
  },

  // ---- Proactive ----
  {
    key: 'proactive_quiet_hours_start',
    group: 'proactive',
    type: 'number',
    description: 'Quiet hours start (0-23, hour of day)',
    default: 23,
    min: 0,
    max: 23,
    step: 1,
  },
  {
    key: 'proactive_quiet_hours_end',
    group: 'proactive',
    type: 'number',
    description: 'Quiet hours end (0-23, hour of day)',
    default: 7,
    min: 0,
    max: 23,
    step: 1,
  },
  {
    key: 'proactive_quiet_hours_urgent_confidence',
    group: 'proactive',
    type: 'number',
    description: 'Confidence threshold for urgent messages during quiet hours',
    default: 0.92,
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'proactive_cooldown_emotion_hours',
    group: 'proactive',
    type: 'number',
    description: 'Cooldown hours for emotion-triggered proactive messages',
    default: 2,
    min: 0,
    max: 48,
    step: 0.5,
  },
  {
    key: 'proactive_cooldown_idle_hours',
    group: 'proactive',
    type: 'number',
    description: 'Cooldown hours for idle-triggered proactive messages',
    default: 4,
    min: 0,
    max: 48,
    step: 0.5,
  },
  {
    key: 'proactive_cooldown_night_checkin_hours',
    group: 'proactive',
    type: 'number',
    description: 'Cooldown hours for night check-in proactive messages',
    default: 20,
    min: 0,
    max: 48,
    step: 0.5,
  },
  {
    key: 'proactive_cooldown_commitment_due_hours',
    group: 'proactive',
    type: 'number',
    description: 'Cooldown hours for commitment-due proactive messages',
    default: 12,
    min: 0,
    max: 48,
    step: 0.5,
  },
  {
    key: 'proactive_trigger_emotion_min_longing',
    group: 'proactive',
    type: 'number',
    description: 'Minimum longing needed before the emotion trigger can fire',
    default: 0.65,
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'proactive_trigger_emotion_min_gap_hours',
    group: 'proactive',
    type: 'number',
    description: 'Minimum idle gap in hours before the emotion trigger can fire',
    default: 0.5,
    min: 0,
    max: 24,
    step: 0.01,
  },
  {
    key: 'proactive_trigger_emotion_message_min_longing',
    group: 'proactive',
    type: 'number',
    description: 'Minimum longing needed before the emotion trigger sends a message',
    default: 0.7,
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'proactive_trigger_idle_min_gap_hours',
    group: 'proactive',
    type: 'number',
    description: 'Minimum idle gap in hours before the idle trigger can fire',
    default: 2,
    min: 0,
    max: 48,
    step: 0.01,
  },
  {
    key: 'proactive_trigger_idle_message_min_gap_hours',
    group: 'proactive',
    type: 'number',
    description: 'Minimum idle gap in hours before the idle trigger sends a message',
    default: 3,
    min: 0,
    max: 48,
    step: 0.01,
  },
  {
    key: 'proactive_base_minutes',
    group: 'proactive',
    type: 'number',
    description: 'Proactive scheduler base interval in minutes',
    default: 5,
    min: 1,
    max: 480,
    step: 1,
  },

  // ---- Output ----
  {
    key: 'output_style',
    group: 'output',
    type: 'enum',
    description: 'Writing quality output style',
    default: 'default',
    options: ['default', 'casual'],
  },
  {
    key: 'sampling_preset',
    group: 'output',
    type: 'enum',
    description: 'Sampling preset for S2 generation',
    default: 'balanced',
    options: ['balanced', 'creative', 'controlled'],
  },

  // ---- General ----
  {
    key: 'character_language',
    group: 'general',
    type: 'enum',
    description: 'Character language for impulse narrative and output',
    default: 'zh',
    options: ['zh', 'en', 'ja'],
  },
  {
    key: 'companion_mode',
    group: 'general',
    type: 'boolean',
    description: 'Companion mode relaxes non-safety writing guards for intimacy-focused experience',
    default: false,
  },
  {
    key: 'debug_mode',
    group: 'general',
    type: 'boolean',
    description: 'Enables debug-only endpoints like fault injection and export bundle',
    default: false,
  },
  {
    key: 'session_timeout_hours',
    group: 'general',
    type: 'number',
    description: 'Session timeout in hours',
    default: 4,
    min: 1,
    max: 168,
    step: 1,
  },
  {
    key: 'agent_id',
    group: 'general',
    type: 'string',
    description: 'Agent identifier',
    default: 'alan-default',
  },
];

export function buildSchema(config: AlanConfig): { groups: Record<string, SchemaParam[]> } {
  const groups: Record<string, SchemaParam[]> = {};
  const configRecord = config as unknown as Record<string, unknown>;

  for (const def of PARAM_DEFINITIONS) {
    const param: SchemaParam = {
      ...def,
      current: configRecord[def.key] ?? def.default,
    };
    if (!groups[def.group]) {
      groups[def.group] = [];
    }
    groups[def.group].push(param);
  }

  return { groups };
}
