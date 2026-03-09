/**
 * Coordinator types — events, pipeline context, action list.
 */

import type { TriggerType, Action, ArtifactBundle, BehaviorDecision, CoordinatorMetrics, DeliveryMode } from '../types/actions.js';
import type { EmotionSnapshot, ImpulseResult, System1Output } from '../types/index.js';
import type { System2StreamChunk } from './system2/types.js';
import type { Segment } from '../action/adapters/message-splitter.js';
import type { GoalAuditEntry, GoalStack } from '../goals/runtime.js';

export interface CoordinatorEvent {
  trigger: TriggerType;
  content: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface ActionList {
  trace_id: string;
  decision: BehaviorDecision;
  actions: Action[];
  metrics: CoordinatorMetrics;
  impulse: ImpulseResult;
  emotion: EmotionSnapshot;
  system1: System1Output;
  reply?: string;
  stream?: AsyncIterable<System2StreamChunk>;
  /** Structured message segments with staggered delays */
  segments?: Segment[];
  /** Active delivery mode for this reply */
  delivery_mode?: DeliveryMode;
  /** Number of user messages merged into this pipeline run (Feature 2) */
  merged_messages?: number;
  /** Optional committed artifact bundle for transport/client handoff */
  artifact_bundle?: ArtifactBundle | null;
  /** Behavior-kernel entry guard audit summary */
  kernel_entry?: {
    accepted: boolean;
    entry_mode: 'full' | 'limited' | 'reject';
    reject_reasons: string[];
    capabilities?: {
      state_update_allowed: boolean;
      planner_allowed: boolean;
      s2_execution_allowed: boolean;
      public_life_side_effects_allowed: boolean;
      tool_side_effects_allowed: boolean;
      media_side_effects_allowed: boolean;
    };
    limited_reply_enforcement?: 'validated_passthrough' | 'safe_fallback';
    limited_reply_validation_errors?: string[];
  };

  /** Goal runtime transition summary for auditability */
  goal_runtime?: {
    user_id: string;
    before: GoalStack;
    after: GoalStack;
    switched_to_baseline: boolean;
    secondary_disabled: boolean;
    transition?: GoalAuditEntry;
  };
}

export interface PipelineRunHooks {
  /**
   * Called for each System2 stream chunk while pipeline is executing.
   * Use this to forward true streaming deltas to transport layers (SSE/WebSocket).
   */
  onSystem2Chunk?: (
    chunk: System2StreamChunk
  ) => Promise<void> | void;
}

export interface PipelineContext {
  event: CoordinatorEvent;
  elapsedHours: number;
  sessionId: string;
  emotionBefore: EmotionSnapshot;
  system1Output: System1Output;
  impulse: ImpulseResult;
  decision: BehaviorDecision;
  emotionAfter: EmotionSnapshot;
  emotionNarrative: string;
}
