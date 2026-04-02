import type { RuntimeState } from '../behavior/state/types.js';
import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { OptionalExecutionContext, StructuredToolResultContext } from '../behavior/s2-execution/tool-result-context.js';
import type { RetellingContextSummary } from '../server/behavior-kernel-retelling-context.js';
import type { System1Output } from './index.js';

export type DebugRunKind = 'real' | 'synthetic' | 'replay' | 'injected' | 'overridden';

export type DebugCapabilityLevel = 0 | 1 | 2 | 3;

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? U[]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export interface DebugTriggerEventInput {
  trigger: 'user_message' | 'direct_message';
  content: string;
  timestamp?: string;
}

export interface DebugStateOverrideRequest {
  user_id?: string;
  session_id?: string;
  domain_profile?: string;
  trigger_event: DebugTriggerEventInput;
  state_override: DeepPartial<RuntimeState>;
}

export interface DebugReplayRequest {
  workspace_id: string;
  state_snapshot: RuntimeState;
  trigger_event: DebugTriggerEventInput;
}

export type DebugReplayStage = 's1' | 'planner' | 's2';

export interface DebugStageReplayRequest {
  trace_id?: string;
  content?: string;
  trigger?: 'user_message' | 'direct_message' | 'proactive_authorized';
  timestamp?: string;
  user_id?: string;
  session_id?: string;
  domain_profile?: string;
  state?: RuntimeState;
  system1_output?: System1Output;
  override_s1_output?: System1Output;
  plan?: ReplyBehaviorPlan;
  override_planner_output?: ReplyBehaviorPlan;
  override_tool_result_context?: StructuredToolResultContext | null;
  situation_summary?: string;
  interpretation?: EventInterpretationOutput;
  optional_execution_context?: OptionalExecutionContext;
  retelling_context?: RetellingContextSummary | null;
}

export interface DebugPlannerRequest {
  state?: RuntimeState;
  trigger?: 'user_message' | 'direct_message' | 'proactive_authorized';
  system1_output?: System1Output;
  override_s1_output?: System1Output;
  event_content?: string;
}

export interface DebugS2Request {
  state?: RuntimeState;
  plan?: ReplyBehaviorPlan;
  override_planner_output?: ReplyBehaviorPlan;
  override_tool_result_context?: StructuredToolResultContext | null;
  situation_summary?: string;
  interpretation?: EventInterpretationOutput;
  optional_execution_context?: OptionalExecutionContext;
  retelling_context?: RetellingContextSummary | null;
}

export interface FullPathEvidenceSnapshot {
  request_overlay?: Record<string, unknown> | null;
  behavior_state_pre?: RuntimeState | null;
  behavior_state_post?: RuntimeState | null;
  card_authoring_metadata?: {
    behavior_profile?: Record<string, unknown> | null;
    custom_emotions?: Record<string, unknown> | null;
  } | null;
  prompt_context?: {
    behavior_runtime_context?: string | null;
    social_context?: string | null;
  } | null;
  delivery_projection?: {
    segment_source?: 'explicit' | 'parser_fallback' | null;
    display_segments?: unknown[] | null;
  } | null;
  consumed_fields?: string[];
  field_audit?: FieldAuditReport | null;
}

export type FieldAuditMode = 'off' | 'summary' | 'verbose';

export interface FieldAuditObservation {
  phase: 'read' | 'compute' | 'write' | 'consume';
  module: string;
  detail: string;
  value?: unknown;
}

export interface FieldAuditWitness {
  field: string;
  layer: 'card/package' | 'request-runtime' | 'behavior-state' | 'S1' | 'transport';
  source: string[];
  pre_value?: unknown;
  input_value?: unknown;
  computed_value?: unknown;
  post_value?: unknown;
  consumed_by: string[];
  observations: FieldAuditObservation[];
  verdict: 'verified' | 'expected_empty' | 'expected_static' | 'missing_evidence';
  notes: string[];
}

export interface FieldAuditReport {
  mode: Exclude<FieldAuditMode, 'off'>;
  generated_at: string;
  summary: {
    total_fields: number;
    verified: number;
    expected_empty: number;
    expected_static: number;
    missing_evidence: number;
  };
  witnesses: FieldAuditWitness[];
}

export interface TraceStageEnvelope {
  stage: 'full' | 's1' | 'planner' | 's2';
  replay_source?: 'trace_id' | 'explicit_inputs';
  t0_state?: unknown;
  t1_time_sync?: unknown;
  t2_event_context?: unknown;
  t3_s1_output?: unknown;
  t4_planner_output?: unknown;
  t5_tool_orchestration?: unknown;
  t6_s2_execution?: unknown;
  t7_delivery?: unknown;
  t8_final_state?: unknown;
  full_path_evidence?: FullPathEvidenceSnapshot;
}

export function resolveDebugCapabilityLevel(
  debugMode: boolean | DebugCapabilityLevel | undefined,
): DebugCapabilityLevel {
  if (debugMode === true) return 2;
  if (debugMode === false || debugMode === undefined) return 0;
  if (debugMode === 0 || debugMode === 1 || debugMode === 2 || debugMode === 3) {
    return debugMode;
  }
  return 0;
}

export function resolveDebugRunKind(metadata: Record<string, unknown> | undefined): DebugRunKind {
  const value = metadata?.__debug_run_kind;
  return value === 'synthetic'
    || value === 'replay'
    || value === 'injected'
    || value === 'overridden'
    ? value
    : 'real';
}
