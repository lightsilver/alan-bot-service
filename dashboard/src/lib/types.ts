// API response types — mirrors backend models

export interface ModelEntry {
  id: string;
  label: string;
  base_url: string;
  api_key?: string;
  model_id: string;
  role: 's1' | 's2';
  added_at: string;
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

export type ApiFormat = 'anthropic' | 'openai';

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
  system1_ms: number;
  system2_ms: number | null;
  emotion_delta: Record<string, number>;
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
}

export interface SimulateResponse {
  decision: 'reply' | 'hesitate' | 'suppress';
  reply: string;
  actions: Array<Record<string, unknown>>;
}

export interface DebugTraceRecord {
  trace_id: string;
  trigger: TriggerType;
  timestamp: string;
  decision: 'reply' | 'hesitate' | 'suppress';
  metrics?: CoordinatorMetric;
  event?: Record<string, unknown>;
}

export interface WIExplainResponse {
  query: string;
  activated: Array<{
    id: string;
    score: number;
    reason?: string;
  }>;
  total: number;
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
  state: FaultInjectionState;
}

export interface FaultPresetListResponse {
  presets: Array<{
    id: string;
    name: string;
    description: string;
  }>;
}

export interface FaultPresetApplyResponse {
  status: 'ok';
  preset: string;
  state: FaultInjectionState;
}

export interface DebugExportBundle {
  state: DebugState;
  metrics: CoordinatorMetric[];
  traces: DebugTraceRecord[];
  sessions: SessionInfo[];
  chat_history: ChatMessage[];
}

export interface ParseResult {
  ok: boolean;
  format?: string;
  parsed?: Record<string, unknown>;
  warnings?: string[];
  error?: string;
}

export interface ProbeResult {
  ok: boolean;
  models?: string[];
  error?: string;
}
