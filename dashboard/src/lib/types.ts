// API response types — mirrors backend models

export type ApiFormat = 'anthropic' | 'openai';

export interface ModelEntry {
  id: string;
  label: string;
  base_url: string;
  api_key?: string;
  model_id: string;
  role: 's1' | 's2';
  api_format: ApiFormat;
  added_at: string;
}

export interface ProbeResult {
  status: 'ok' | 'error';
  detected_format: ApiFormat | 'unknown';
  models?: string[];
  test_reply?: string;
  error?: string;
}

export interface ParseResult {
  status: 'ok' | 'error';
  base_url: string | null;
  api_key: string | null;
  model: string | null;
  api_format: ApiFormat;
  error?: string;
}

export interface ModelRegistry {
  models: ModelEntry[];
  active: { s1?: string; s2?: string };
}

export interface CardManifestEntry {
  id: string;
  name: string;
  file: string;
  detected_language: string;
  wi_count: number;
  active: boolean;
  imported_at: string;
}

export interface CardDetailFiles {
  identity: string | null;
  soul: string | null;
  memory: string | null;
  impulse: string | null;
  emotion_state: string | null;
  card_data: {
    character_name: string;
    detected_language: string;
    system_prompt: string;
    post_history_instructions: string;
    mes_example: string;
  } | null;
  greetings: string[];
}

export interface CardDetail extends CardManifestEntry {
  identity: string | null;
  soul: string | null;
  memory: string | null;
  card_data: {
    character_name: string;
    detected_language: string;
    system_prompt: string;
    post_history_instructions: string;
    mes_example: string;
  } | null;
  files?: CardDetailFiles;
}

export interface PresetManifestEntry {
  id: string;
  source_name: string;
  file: string;
  active: boolean;
  enabled: boolean;
  imported_at: string;
}

export interface WorldbookManifestEntry {
  id: string;
  name: string;
  file: string;
  active: boolean;
  enabled: boolean;
  imported_at: string;
  entry_count: number;
}

export interface EmotionState {
  joy: number;
  sadness: number;
  anger: number;
  anxiety: number;
  longing: number;
  trust: number;
}

export interface EmotionSnapshot {
  current: EmotionState;
  baseline: EmotionState;
  memory_pools?: {
    attachment_pool: number;
    stress_pool: number;
  };
  custom_state?: Record<string, number>;
  suppression: {
    count: number;
    consecutive_hesitate: number;
    accumulated: number;
    last_suppress: string | null;
  };
  last_interaction: string;
  session_start: string;
}

export interface ChatMessage {
  id: number;
  session_id: string;
  role: string;
  content: string;
  timestamp: string;
  metadata?: string;
}

export interface SessionInfo {
  session_id: string;
  last_message: string;
  message_count: number;
}

export interface DebugState {
  emotion: EmotionSnapshot | null;
  impulse: string | null;
  wi: { total: number };
  card: {
    character_name: string;
    detected_language: string;
    behavioral_engine?: {
      custom_emotions?: Record<string, {
        range: [number, number];
        baseline: number;
        projection?: Partial<EmotionState>;
      }>;
    };
  } | null;
  preset: {
    source_name: string;
    sampler: Record<string, number>;
  } | null;
  session: SessionInfo | null;
  models: {
    s1: { base_url: string; model: string };
    s2: { base_url: string; model: string };
    registry: ModelRegistry | null;
  };
  agent_id: string;
  uptime_s: number;
}

export type TriggerType =
  | 'user_message'
  | 'heartbeat'
  | 'cron'
  | 'direct_message'
  | 'social_notification'
  | 'fact_sync'
  | 'system_event';

export interface CoordinatorMetric {
  timestamp: string;
  trigger: TriggerType;
  duration_ms: number;
  decision?: string;
  actions: string[];
  degraded: boolean;
}

export interface SimulateResponse {
  status: 'ok';
  trace_id: string;
  decision: 'reply' | 'hesitate' | 'suppress';
  action_types: string[];
  actions: Array<{ type: string } & Record<string, unknown>>;
  impulse: {
    value: number;
    fire_threshold: number;
    fired: boolean;
    components: Record<string, number>;
  };
  emotion: {
    current: EmotionState;
    baseline: EmotionState;
    suppression: {
      count: number;
      consecutive_hesitate: number;
      accumulated: number;
      last_suppress: string | null;
    };
    last_interaction: string;
    session_start: string;
  };
  metrics: Record<string, unknown>;
  reply: string | null;
}

export interface DebugTraceRecord {
  trace_id: string;
  timestamp: string;
  event: {
    trigger: TriggerType;
    content: string;
    metadata?: Record<string, unknown>;
  };
  decision: 'reply' | 'hesitate' | 'suppress';
  action_types: string[];
  actions: Array<{ type: string } & Record<string, unknown>>;
  impulse: Record<string, unknown>;
  emotion_before: Record<string, unknown>;
  emotion_after: Record<string, unknown>;
  system1_output_raw: Record<string, unknown>;
  wi: {
    total_entries: number;
    candidate_ids: string[];
    activated_ids: string[];
    candidate_scores: Array<{
      id: string;
      text: number;
      semantic: number;
      state: number;
      temporal: number;
      combined: number;
    }>;
  };
  fault_injection?: {
    enabled: boolean;
    applied: string[];
  };
  metrics: Record<string, unknown>;
  reply: string | null;
}

export interface WIExplainCandidate {
  id: string;
  keys: string[];
  secondary_keys: string[];
  group: string | null;
  enabled: boolean;
  constant: boolean;
  probability: number;
  has_embedding: boolean;
  text: number;
  semantic: number;
  state: number;
  temporal: number;
  combined: number;
  above_threshold: boolean;
  activated: boolean;
  reasons: string[];
}

export interface WIExplainResponse {
  event: {
    content: string;
    timestamp: string;
  };
  embedding: {
    available: boolean;
    dimension: number | null;
  };
  threshold: number;
  weights: {
    text_scanner: number;
    semantic_scorer: number;
    state_evaluator: number;
    temporal_evaluator: number;
  };
  total_entries: number;
  candidate_count: number;
  activated_count: number;
  activated_ids: string[];
  candidates: WIExplainCandidate[];
}

export interface FaultInjectionState {
  enabled: boolean;
  force_s1_degraded: boolean;
  force_s2_degraded: boolean;
  disable_wi: boolean;
  extra_latency_ms: number;
  force_decision: 'reply' | 'hesitate' | 'suppress' | null;
  force_reply_text: string | null;
}

export interface FaultInjectionUpdateResponse {
  status: 'ok';
  debug_mode: boolean;
  faults: FaultInjectionState;
}

export interface FaultPreset {
  id: string;
  name: string;
  description: string;
  expected: string[];
  checks: {
    require_applied_faults?: string[];
    expect_decision?: 'reply' | 'hesitate' | 'suppress';
    expect_reply_equals?: string;
    expect_metrics_degraded?: boolean;
    expect_wi_candidates_max?: number;
  };
  patch: Partial<FaultInjectionState>;
}

export interface FaultPresetListResponse {
  presets: FaultPreset[];
}

export interface FaultPresetApplyResponse {
  status: 'ok';
  debug_mode: boolean;
  preset: {
    id: string;
    name: string;
    description: string;
    expected: string[];
    checks: FaultPreset['checks'];
  };
  faults: FaultInjectionState;
}

export interface DebugExportBundle {
  generated_at: string;
  agent_id: string;
  debug_mode: boolean;
  fault_injection: FaultInjectionState;
  config: Record<string, unknown>;
  runtime: Record<string, unknown>;
  state: Record<string, unknown>;
  manifests: Record<string, unknown>;
  sessions: unknown[];
  chat_messages: unknown[];
  metrics: unknown[];
  traces: unknown[];
}

export interface ProactiveMessage {
  id: string;
  characterId: string;
  content: string;
  createdAt: string;
  isRead: boolean;
  isMuted: boolean;
  triggerReason?: string;
  triggerType?: string;
}

export interface ProactiveStatus {
  isTyping: boolean;
  lastMessageTime?: string;
  unreadCount: number;
}

export type ReplyTestMode = 'normal' | 'force_reply' | 'force_canned';

export interface ReplyTestModeState {
  status: 'ok';
  mode: ReplyTestMode;
  canned_text: string | null;
  faults: {
    enabled: boolean;
    force_decision: 'reply' | 'hesitate' | 'suppress' | null;
    force_reply_text: string | null;
  };
}

export type GoalSource = 'baseline' | 'mission';

export interface GoalStack {
  source: GoalSource;
  primary_goal_id: string;
  secondary_goal_id?: string;
}

export interface GoalProgress {
  counts: Record<string, number>;
  last_purchase_at?: string;
  confidence: number;
  completed: boolean;
  updated_at: string;
}

export interface GoalRuntimeState {
  user_id: string;
  active: GoalStack;
  mission?: {
    primary_goal_id: string;
    secondary_goal_id?: string;
  };
  progress: Record<string, GoalProgress>;
}

export type GoalPromptGuidance = string | {
  default?: string;
  zh?: string;
  en?: string;
  ja?: string;
};

export interface GoalDefinition {
  id: string;
  enabled?: boolean;
  confidence_threshold?: number;
  prompt_guidance?: GoalPromptGuidance;
  proactive?: {
    priority_bias_by_type?: Partial<Record<
      'emotion' | 'idle' | 'night_checkin' | 'commitment_due',
      number
    >>;
    suppress_types?: Array<'emotion' | 'idle' | 'night_checkin' | 'commitment_due'>;
  };
  completion?: Array<Record<string, unknown>>;
  on_complete?: {
    action?: 'switch_to_baseline' | 'disable_secondary' | 'none';
  };
}

export interface GoalConfig {
  purchase_window_days?: number;
  baseline?: {
    primary_goal_id?: string;
    secondary_goal_id?: string;
  };
  goals?: Record<string, GoalDefinition>;
}

export interface GoalConfigValidationResult {
  path: string;
  config: GoalConfig;
  warnings: string[];
}

export interface MemoryCommitment {
  id: number;
  content: string;
  due_at: string | null;
  status: 'open' | 'done' | 'cancelled';
  created_at: string;
  completed_at: string | null;
  source: string | null;
  last_reminded_at: string | null;
}

export interface MemoryExtractionRule {
  pattern: string;
  flags?: string;
  key?: string;
  valueGroup?: number;
  emotion?: string;
  intensity?: number;
  valence?: number;
}

export interface MemoryExtractionProfile {
  facts?: MemoryExtractionRule[];
  commitments?: MemoryExtractionRule[];
  affective?: MemoryExtractionRule[];
}

export interface CustomEmotionConfigItem {
  range: [number, number];
  baseline: number;
  projection?: Partial<EmotionState>;
}

export interface CustomEmotionProfileEntry {
  delta_gain: number;
  samples: number;
  updated_at: string;
  projection_bias?: Partial<EmotionState>;
}

export interface CustomEmotionProfile {
  version: number;
  updated_at: string;
  emotions: Record<string, CustomEmotionProfileEntry>;
}

export interface CustomEmotionConfigResponse {
  status: string;
  custom_emotions: Record<string, CustomEmotionConfigItem>;
  profile: CustomEmotionProfile;
  current_state: Record<string, number>;
}
