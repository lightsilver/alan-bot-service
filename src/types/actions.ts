// Types continued — Actions, Triggers, Config

import type { EmotionDimension, EmotionState } from './index.js';
import type { CharacterPackageClass, ExternalAgentIdentity } from '../character-compilation/types.js';
import type { DomainProfile } from '../behavior/state/types.js';

// ============================================================
// Trigger Types
// ============================================================

export type TriggerType =
  | 'user_message'
  | 'proactive_authorized'
  | 'heartbeat'
  | 'cron'
  | 'direct_message'
  | 'social_notification'
  | 'fact_sync'
  | 'system_event'
  | 'monetization_event';

export type SystemEventSubtype = 'state_update' | 'context_refresh' | 'admin_command';
export type SocialNotificationVisibility = 'internal' | 'visible';
export type SocialNotificationDeliveryScope = 'single' | 'minimal';
export type MonetizationEventSubtype =
  | 'subscription_change'
  | 'gift_received'
  | 'tip_received'
  | 'purchase_completed';

// ============================================================
// Delivery Modes
// ============================================================

export type DeliveryMode = 'burst' | 'fragmented' | 'minimal' | 'single';

// ============================================================
// Action System (8.3)
// ============================================================


export type ArtifactType = 'image' | 'voice_note' | 'link';

export interface ArtifactDescriptor {
  type: ArtifactType;
  intent: string;
  source_mode: 'asset_library' | 'tool_result' | 'external_link';
}

export interface ArtifactBundle {
  presentation: 'in_character_message';
  artifacts: ArtifactDescriptor[];
}

export type Action =
  | { type: 'reply'; content: string; delay?: number; delivery_mode?: DeliveryMode; artifact_bundle?: ArtifactBundle | null }
  | { type: 'hesitate' }
  | { type: 'suppress' }
  | { type: 'post_moment'; content: string; mood: string }
  | { type: 'notify_agent'; target: string; fact: string }
  | { type: 'update_memory'; content: string }
  | { type: 'like'; target: string }
  | { type: 'comment'; target: string; content: string }
  | { type: 'learn_skill'; skill: string; source: string }
  | { type: 'retract_hesitation'; message_id: string };

// ============================================================
// Behavior Decision (6.3.1)
// ============================================================

export type BehaviorDecision = 'reply' | 'suppress' | 'hesitate';

// ============================================================
// Coordinator Metrics (9.3)
// ============================================================

export interface CoordinatorMetrics {
  timestamp: string;
  trigger: TriggerType;
  duration_ms: number;
  system1_ms: number;
  system2_ms: number | null;
  emotion_delta: Partial<Record<EmotionDimension, number>>;
  wi_activated: number;
  wi_total: number;
  actions: string[];
  token_usage: {
    s1_in: number;
    s1_out: number;
    s2_in: number | null;
    s2_out: number | null;
  };
  degraded: boolean;
  extraction_fallback?: boolean;
  // Quality layer metrics (PRD §2.3.2)
  quality_layer_tokens?: number;
  quality_layer_degraded?: boolean;
  write_directive?: string;
  write_directive_pattern?: string;
  output_style?: string;
  banned_word_hits?: number;
  banned_words_found?: string[];
  s1_banned_word_sanitized?: boolean;
  write_directive_debug?: {
    guard_fired: string | null;
    candidates: string[];
    tie_break: string | null;
    variant_index: number;
    suppression_skipped: boolean;
  };
  fault_injection?: {
    enabled: boolean;
    applied: string[];
  };
  s2_finish_reason?: string;
  /** First visible assistant token/chunk time in ms on the active transport path */
  first_visible_token_ms?: number;
}

// ============================================================
// World Info (4.5)
// ============================================================

export interface WIEntry {
  id: string;
  keys: string[];
  secondary_keys?: string[];
  content: string;
  comment?: string;
  selective_logic?: 'AND_ANY' | 'AND_ALL' | 'NOT_ANY' | 'NOT_ALL';
  constant?: boolean;
  enabled?: boolean;
  position?: number; // 0-7
  depth?: number;
  order?: number;
  weight?: number;
  probability?: number;
  sticky?: number;
  cooldown?: number;
  delay?: number;
  group?: string;
  scan_depth?: number;
  case_sensitive?: boolean;
  whole_words?: boolean;
  regex?: boolean;
  // Alan extensions
  state_conditions?: Record<string, { min?: number; max?: number }>;
  temporal_conditions?: { after?: string; before?: string; day_of_week?: number[] };
  embedding?: number[] | 'pending';
  embedding_priority?: 'high' | 'normal';
}

// ============================================================
// WI Signal Weights (3.5)
// ============================================================

export interface WISignalWeights {
  text_scanner: number;    // default 0.4
  semantic_scorer: number; // default 0.3
  state_evaluator: number; // default 0.2
  temporal_evaluator: number; // default 0.1
}

export const DEFAULT_WI_WEIGHTS: WISignalWeights = {
  text_scanner: 0.4,
  semantic_scorer: 0.3,
  state_evaluator: 0.2,
  temporal_evaluator: 0.1,
};

export const DEFAULT_WI_ACTIVATION_THRESHOLD = 0.5;

// ============================================================
// Alan Engine Config
// ============================================================

export interface AlanConfig {
  /** Port for the Anthropic-compatible API server */
  port: number;
  /** Path to workspace directory (bind-mounted) */
  workspace_path: string;
  /** LLM Gateway base URL for System 1 */
  system1_base_url: string;
  /** LLM Gateway base URL for System 2 */
  system2_base_url: string;
  /** System 1 model name */
  system1_model: string;
  /** System 2 model name */
  system2_model: string;
  /** Embedding proxy URL */
  embedding_url: string;
  /** Embedding API key (optional — omit if proxy handles auth) */
  embedding_api_key?: string;
  /** Embedding model name (default 'BAAI/bge-m3') */
  embedding_model?: string;
  /** Event Bus URL */
  event_bus_url: string;
  /** Event Bus API key for this agent */
  event_bus_key: string;
  /** Agent ID */
  agent_id: string;
  /** Fire threshold for impulse (default 0.6) */
  fire_threshold: number;
  /** User message impulse increment (default 0.1) */
  user_message_increment: number;
  /** Session timeout in hours (default 4) */
  session_timeout_hours: number;
  /** Max chat history messages for pipeline context (default 50, max 200) */
  history_limit?: number;
  /** Structured memory snapshot limits (overrides internal defaults) */
  memory_limits?: {
    facts?: number;       // default 6
    episodes?: number;    // default 4
    affective?: number;   // default 3
    commitments?: number; // default 3
  };
  /** WI signal weights */
  wi_weights: WISignalWeights;
  /** WI activation threshold */
  wi_activation_threshold: number;
  /** API key for System 1 LLM (optional — omit to rely on proxy auth) */
  s1_api_key?: string;
  /** Timeout (ms) for System 1 LLM call before degrade fallback (default 20000) */
  s1_timeout_ms?: number;
  /** API key for System 2 LLM (optional — omit to rely on proxy auth) */
  s2_api_key?: string;
  /** Timeout (ms) for a single System 2 LLM attempt before retry/degrade fallback (default 20000) */
  s2_timeout_ms?: number;
  /** S2 degrade style: legacy returns "..."; set ALAN_S2_DEGRADE_STYLE=kaomoji to opt in */
  s2_degrade_style?: 'legacy' | 'kaomoji';
  /** Max tokens for System 2 response (default 4000) */
  s2_max_tokens: number;
  /** Character language for impulse narrative (default 'zh') */
  character_language: 'zh' | 'en' | 'ja';
  /** LLM base URL for card import (falls back to system1_base_url) */
  import_llm_base_url?: string;
  /** LLM model for card import (falls back to system1_model) */
  import_llm_model?: string;
  /** API key for card import LLM (falls back to s1_api_key) */
  import_llm_api_key?: string;
  /** API format for card import LLM (falls back to system1_api_format) */
  import_llm_api_format?: 'anthropic' | 'openai';
  /** Timeout (ms) for a single import LLM attempt (default 60000) */
  import_llm_timeout_ms?: number;
  /** Fallback LLM base URL — tried once when primary returns null */
  import_llm_fallback_base_url?: string;
  /** Fallback LLM model */
  import_llm_fallback_model?: string;
  /** Fallback LLM API key */
  import_llm_fallback_api_key?: string;
  /** Fallback LLM API format */
  import_llm_fallback_api_format?: 'anthropic' | 'openai';
  /** Delay (ms) before racing fallback alongside a still-pending primary */
  import_llm_fallback_delay_ms?: number;
  /** Writing quality output style — 'default' injects quality rules, 'casual' skips them (PRD §2.1.3) */
  output_style?: 'default' | 'casual';
  /** Companion mode relaxes non-safety writing guards for intimacy-focused experience */
  companion_mode?: boolean;
  /** Optional package class for the public-profile read path */
  public_profile_package_class?: CharacterPackageClass;
  /** Optional domain profile for the public-profile read path */
  public_profile_domain_profile?: DomainProfile;
  /** Optional creator-twin external identity for the public-profile read path */
  public_profile_external_agent_identity?: ExternalAgentIdentity;
  /** Controls which admission mode the behavior kernel may use for private-chat entry */
  behavior_kernel_entry_mode?: 'off' | 'canary' | 'primary';
  /** Controls whether public-life side effects inherit from entry mode, stay off, or stay on */
  behavior_public_life_side_effects_mode?: 'inherit' | 'off' | 'on';
  /** Guard IDs to disable (PRD §2.2.1) */
  disabled_guards?: string[];
  /** Sampling preset for S2 (PRD §2.3.1) */
  sampling_preset?: 'balanced' | 'creative' | 'controlled';
  /** API format for System 1 (default: 'anthropic') */
  system1_api_format?: 'anthropic' | 'openai';
  /** API format for System 2 (default: 'anthropic') */
  system2_api_format?: 'anthropic' | 'openai';
  /** LLM for parsing pasted config text */
  parse_llm_base_url?: string;
  parse_llm_api_key?: string;
  parse_llm_model?: string;
  /** Enables debug-only endpoints like fault injection/export bundle, or sets an explicit capability level */
  debug_mode?: boolean | 0 | 1 | 2 | 3;
  /** Env-gated per-field audit instrumentation mode */
  field_audit_mode?: 'off' | 'summary' | 'verbose';
  /** When true, emit per-field audit lines to stdout in addition to persisted trace evidence */
  field_audit_log_to_stdout?: boolean;
  /** Message merge window in ms for batching rapid-fire messages (default 2000) */
  merge_window_ms?: number;
  /** Proactive scheduler: base interval in minutes (default 5) */
  proactive_base_minutes?: number;
  /** Proactive scheduler: user timezone offset from UTC in hours */
  proactive_timezone_offset_hours?: number;
  /** Proactive scheduler: minimum interval in minutes (default 1) */
  proactive_min_minutes?: number;
  /** Proactive scheduler: maximum interval in minutes (default 480) */
  proactive_max_minutes?: number;
  /** Trigger cooldown override: emotion trigger cooldown hours */
  proactive_cooldown_emotion_hours?: number;
  /** Trigger cooldown override: idle trigger cooldown hours */
  proactive_cooldown_idle_hours?: number;
  /** Trigger cooldown override: night_checkin trigger cooldown hours */
  proactive_cooldown_night_checkin_hours?: number;
  /** Trigger cooldown override: commitment_due trigger cooldown hours */
  proactive_cooldown_commitment_due_hours?: number;
  /** Minimum longing required for emotion proactive trigger */
  proactive_trigger_emotion_min_longing?: number;
  /** Minimum gap in hours before emotion proactive can trigger */
  proactive_trigger_emotion_min_gap_hours?: number;
  /** Minimum longing required for emotion proactive to send a message */
  proactive_trigger_emotion_message_min_longing?: number;
  /** Minimum gap in hours before idle proactive can trigger */
  proactive_trigger_idle_min_gap_hours?: number;
  /** Minimum gap in hours before idle proactive can send a message */
  proactive_trigger_idle_message_min_gap_hours?: number;
  /** Quiet hours policy start (0-23, default 23) */
  proactive_quiet_hours_start?: number;
  /** Quiet hours policy end (0-23, default 7) */
  proactive_quiet_hours_end?: number;
  /** Quiet-hours urgent confidence threshold (default 0.92) */
  proactive_quiet_hours_urgent_confidence?: number;
  /** When true, inject behavior runtime context into the full-path L1 runtime contract (default false) */
  full_path_behavior_context_view?: boolean;
  /** When true, pipeline produces canonical display_segments instead of leaving segmentation to routes (default false) */
  explicit_segment_contract?: boolean;
}
