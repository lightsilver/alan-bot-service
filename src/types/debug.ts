import type { RuntimeState } from '../behavior/state/types.js';

export type DebugRunKind = 'real' | 'synthetic' | 'debug';

export type DebugCapabilityLevel = 0 | 1;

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

export interface TraceStageEnvelope {
  stage: 'full' | 's1' | 'planner' | 's2';
  t0_state?: unknown;
  t1_time_sync?: unknown;
  t2_event_context?: unknown;
  t3_s1_output?: unknown;
  t4_planner_output?: unknown;
  t5_tool_orchestration?: unknown;
  t6_s2_execution?: unknown;
  t7_delivery?: unknown;
  t8_final_state?: unknown;
}

export function resolveDebugCapabilityLevel(debugMode: boolean | undefined): DebugCapabilityLevel {
  return debugMode === true ? 1 : 0;
}

export function resolveDebugRunKind(metadata: Record<string, unknown> | undefined): DebugRunKind {
  const value = metadata?.__debug_run_kind;
  return value === 'synthetic' || value === 'debug' ? value : 'real';
}
