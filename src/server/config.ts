import fs from 'node:fs';
import path from 'node:path';
import type { AlanConfig, WISignalWeights } from '../types/actions.js';
import { splitRuntimeConfig } from '../llm/runtime-config.js';

const DEFAULT_WI_WEIGHTS: WISignalWeights = {
  text_scanner: 0.4,
  semantic_scorer: 0.3,
  state_evaluator: 0.2,
  temporal_evaluator: 0.1,
};

function env(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function envInt(key: string, fallback: number): number {
  const v = process.env[key];
  return v ? parseInt(v, 10) : fallback;
}

function envFloat(key: string, fallback: number): number {
  const v = process.env[key];
  return v ? parseFloat(v) : fallback;
}

function envOptionalFloat(key: string): number | undefined {
  const v = process.env[key];
  if (!v) return undefined;
  const parsed = parseFloat(v);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function envS2DegradeStyle(): 'legacy' | 'kaomoji' {
  return env('ALAN_S2_DEGRADE_STYLE', 'legacy') === 'kaomoji'
    ? 'kaomoji'
    : 'legacy';
}

function resolveWorkspacePath(): string {
  const fromEnv = process.env.ALAN_WORKSPACE_ROOT?.trim()
    || process.env.ALAN_WORKSPACE?.trim();
  if (fromEnv) return fromEnv;

  const dockerDefault = '/home/node/.openclaw/workspace';
  try {
    fs.mkdirSync(path.join(dockerDefault, 'internal'), { recursive: true });
    return dockerDefault;
  } catch {
    const localFallback = path.resolve(
      process.cwd(),
      'test-workspace/manual-run',
    );
    fs.mkdirSync(path.join(localFallback, 'internal'), { recursive: true });
    return localFallback;
  }
}

function resolveS2MaxTokens(): number {
  const requested = envInt('ALAN_S2_MAX_TOKENS', 4000);
  const model = env('ALAN_S2_MODEL', 'gpt-5.4');
  const apiFormat = env('ALAN_S2_API_FORMAT', 'anthropic');
  if (apiFormat === 'openai' && /^gpt-5(?:[.-]|$)/i.test(model)) {
    return Math.max(requested, 4000);
  }
  return requested;
}

export function loadConfig(): AlanConfig {
  return {
    port: envInt('ALAN_PORT', 7088),
    workspace_path: resolveWorkspacePath(),
    system1_base_url: env('ALAN_S1_BASE_URL', 'http://127.0.0.1:8080'),
    system2_base_url: env('ALAN_S2_BASE_URL', 'http://127.0.0.1:8080'),
    system1_model: env('ALAN_S1_MODEL', 'gpt-5.4'),
    system2_model: env('ALAN_S2_MODEL', 'gpt-5.4'),
    embedding_url: env('ALAN_EMBEDDING_URL', 'http://127.0.0.1:8098'),
    embedding_api_key: process.env.ALAN_EMBEDDING_API_KEY || undefined,
    embedding_model: process.env.ALAN_EMBEDDING_MODEL || undefined,
    event_bus_url: env('ALAN_EVENT_BUS_URL', ''),
    event_bus_key: env('ALAN_EVENT_BUS_KEY', ''),
    agent_id: env('ALAN_AGENT_ID', 'alan-default'),
    fire_threshold: envFloat('ALAN_FIRE_THRESHOLD', 0.15),
    user_message_increment: envFloat('ALAN_USER_MSG_INCREMENT', 0.1),
    session_timeout_hours: envInt('ALAN_SESSION_TIMEOUT_HOURS', 4),
    history_limit: process.env.ALAN_HISTORY_LIMIT
      ? envInt('ALAN_HISTORY_LIMIT', 50)
      : undefined,
    memory_limits: (() => {
      const facts = process.env.ALAN_MEMORY_LIMIT_FACTS;
      const episodes = process.env.ALAN_MEMORY_LIMIT_EPISODES;
      const affective = process.env.ALAN_MEMORY_LIMIT_AFFECTIVE;
      const commitments = process.env.ALAN_MEMORY_LIMIT_COMMITMENTS;
      if (!facts && !episodes && !affective && !commitments) return undefined;
      return {
        ...(facts ? { facts: parseInt(facts, 10) } : {}),
        ...(episodes ? { episodes: parseInt(episodes, 10) } : {}),
        ...(affective ? { affective: parseInt(affective, 10) } : {}),
        ...(commitments ? { commitments: parseInt(commitments, 10) } : {}),
      };
    })(),
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: envFloat('ALAN_WI_THRESHOLD', 0.5),
    s1_api_key: process.env.ALAN_S1_API_KEY || undefined,
    s1_timeout_ms: envInt('ALAN_S1_TIMEOUT_MS', 20_000),
    s2_api_key: process.env.ALAN_S2_API_KEY || undefined,
    s2_timeout_ms: envInt('ALAN_S2_TIMEOUT_MS', 60_000),
    s2_degrade_style: envS2DegradeStyle(),
    s2_max_tokens: resolveS2MaxTokens(),
    character_language: (env('ALAN_CHARACTER_LANGUAGE', 'zh') as 'zh' | 'en' | 'ja'),
    import_llm_base_url: process.env.ALAN_IMPORT_LLM_BASE_URL
      || env('ALAN_S1_BASE_URL', 'http://127.0.0.1:8080'),
    import_llm_model: process.env.ALAN_IMPORT_LLM_MODEL
      || env('ALAN_S1_MODEL', 'gpt-5.4'),
    import_llm_api_key: process.env.ALAN_IMPORT_LLM_API_KEY
      || process.env.ALAN_S1_API_KEY || undefined,
    import_llm_api_format: (process.env.ALAN_IMPORT_LLM_API_FORMAT as 'anthropic' | 'openai' | undefined)
      ?? (env('ALAN_S1_API_FORMAT', 'anthropic') as 'anthropic' | 'openai'),
    import_llm_timeout_ms: envInt('ALAN_IMPORT_LLM_TIMEOUT_MS', 60_000),
    import_llm_fallback_base_url: process.env.ALAN_IMPORT_LLM_FALLBACK_BASE_URL || undefined,
    import_llm_fallback_model: process.env.ALAN_IMPORT_LLM_FALLBACK_MODEL || undefined,
    import_llm_fallback_api_key: process.env.ALAN_IMPORT_LLM_FALLBACK_API_KEY || undefined,
    import_llm_fallback_api_format: (process.env.ALAN_IMPORT_LLM_FALLBACK_API_FORMAT as 'anthropic' | 'openai' | undefined) ?? undefined,
    import_llm_fallback_delay_ms: envInt('ALAN_IMPORT_LLM_FALLBACK_DELAY_MS', 10_000),
    output_style: (process.env.ALAN_OUTPUT_STYLE as 'default' | 'casual' | undefined) ?? undefined,
    companion_mode: env('ALAN_COMPANION_MODE', 'false') === 'true',
    disabled_guards: process.env.ALAN_DISABLED_GUARDS
      ? process.env.ALAN_DISABLED_GUARDS.split(',').map(s => s.trim()).filter(Boolean)
      : undefined,
    sampling_preset: (process.env.ALAN_SAMPLING_PRESET as 'balanced' | 'creative' | 'controlled' | undefined) ?? undefined,
    system1_api_format: (env('ALAN_S1_API_FORMAT', 'anthropic') as 'anthropic' | 'openai'),
    system2_api_format: (env('ALAN_S2_API_FORMAT', 'anthropic') as 'anthropic' | 'openai'),
    parse_llm_base_url: env('ALAN_PARSE_LLM_BASE_URL', 'https://api.siliconflow.cn'),
    parse_llm_api_key: process.env.ALAN_PARSE_LLM_API_KEY || undefined,
    parse_llm_model: env('ALAN_PARSE_LLM_MODEL', 'Pro/moonshotai/Kimi-K2.5'),
    debug_mode: (() => {
      const raw = env('ALAN_DEBUG_MODE', 'false').trim();
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      const parsed = Number.parseInt(raw, 10);
      return parsed === 0 || parsed === 1 || parsed === 2 || parsed === 3
        ? parsed
        : false;
    })(),
    field_audit_mode: (() => {
      const raw = env('ALAN_FIELD_AUDIT_MODE', 'off').trim().toLowerCase();
      return raw === 'summary' || raw === 'verbose' ? raw : 'off';
    })(),
    field_audit_log_to_stdout: env('ALAN_FIELD_AUDIT_LOG_TO_STDOUT', 'false') === 'true',
    behavior_kernel_entry_mode: (process.env.ALAN_BEHAVIOR_KERNEL_ENTRY_MODE as 'off' | 'canary' | 'primary' | undefined)
      ?? 'off',
    behavior_public_life_side_effects_mode: (
      process.env.ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE as 'inherit' | 'off' | 'on' | undefined
    ) ?? 'inherit',
    proactive_cooldown_emotion_hours: envOptionalFloat('ALAN_PROACTIVE_COOLDOWN_EMOTION_HOURS'),
    proactive_cooldown_idle_hours: envOptionalFloat('ALAN_PROACTIVE_COOLDOWN_IDLE_HOURS'),
    proactive_cooldown_night_checkin_hours: envOptionalFloat('ALAN_PROACTIVE_COOLDOWN_NIGHT_CHECKIN_HOURS'),
    proactive_cooldown_commitment_due_hours: envOptionalFloat('ALAN_PROACTIVE_COOLDOWN_COMMITMENT_DUE_HOURS'),
    proactive_trigger_emotion_min_longing: envOptionalFloat('ALAN_PROACTIVE_TRIGGER_EMOTION_MIN_LONGING'),
    proactive_trigger_emotion_min_gap_hours: envOptionalFloat('ALAN_PROACTIVE_TRIGGER_EMOTION_MIN_GAP_HOURS'),
    proactive_trigger_emotion_message_min_longing: envOptionalFloat('ALAN_PROACTIVE_TRIGGER_EMOTION_MESSAGE_MIN_LONGING'),
    proactive_trigger_idle_min_gap_hours: envOptionalFloat('ALAN_PROACTIVE_TRIGGER_IDLE_MIN_GAP_HOURS'),
    proactive_trigger_idle_message_min_gap_hours: envOptionalFloat('ALAN_PROACTIVE_TRIGGER_IDLE_MESSAGE_MIN_GAP_HOURS'),
    proactive_quiet_hours_start: envOptionalFloat('ALAN_PROACTIVE_QUIET_HOURS_START'),
    proactive_quiet_hours_end: envOptionalFloat('ALAN_PROACTIVE_QUIET_HOURS_END'),
    proactive_quiet_hours_urgent_confidence: envOptionalFloat('ALAN_PROACTIVE_QUIET_HOURS_URGENT_CONFIDENCE'),
    full_path_behavior_context_view: env('ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW', 'false') === 'true',
    explicit_segment_contract: env('ALAN_EXPLICIT_SEGMENT_CONTRACT', 'true') === 'true',
  };
}

export function loadRuntimeConfig() {
  return splitRuntimeConfig(loadConfig());
}
