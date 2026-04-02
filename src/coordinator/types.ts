/**
 * Coordinator types — events, pipeline context, action list.
 */

import type { TriggerType, Action, ArtifactBundle, BehaviorDecision, CoordinatorMetrics, DeliveryMode } from '../types/actions.js';
import type { EmotionSnapshot, ImpulseResult, System1Output } from '../types/index.js';
import type { System2StreamChunk } from './system2/types.js';
import type { Segment } from '../action/adapters/message-splitter.js';
import type { DisplaySegment } from '../action/adapters/display-segment-parser.js';
import type { IncrementalSegment, SegmentBoundaryEvent } from '../action/adapters/incremental-display-segment-parser.js';
import type { BehaviorKernelEntryAudit } from '../behavior/entry-guard.js';

export type { IncrementalSegment, SegmentBoundaryEvent };
import type { GoalAuditEntry, GoalStack } from '../goals/runtime.js';
import type { BehaviorPublicLifeBridgeResult } from '../server/behavior-public-life-bridge.js';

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
  /** Canonical display segments from Alan-owned projection point (when explicit_segment_contract is enabled) */
  display_segments?: DisplaySegment[];
  /** Provenance for display_segments when present */
  display_segment_source?: 'explicit' | 'parser_fallback';
  /** Active delivery mode for this reply */
  delivery_mode?: DeliveryMode;
  /** Number of user messages merged into this pipeline run (Feature 2) */
  merged_messages?: number;
  /** Optional committed artifact bundle for transport/client handoff */
  artifact_bundle?: ArtifactBundle | null;
  /** Behavior-kernel entry guard audit summary */
  kernel_entry?: BehaviorKernelEntryAudit;

  /** Goal runtime transition summary for auditability */
  goal_runtime?: {
    user_id: string;
    before: GoalStack;
    after: GoalStack;
    switched_to_baseline: boolean;
    secondary_disabled: boolean;
    transition?: GoalAuditEntry;
  };

  /** Public-life bridge result when the current kernel entry permits side effects */
  public_life_bridge?: BehaviorPublicLifeBridgeResult;

  /** S1 planner observability audit — surfaced via SSE for debugging */
  planner_audit?: {
    reply_length: string;
    delivery_style: string;
    act_type: string;
    question_budget: number;
    may_ask_question: boolean;
    max_new_info_units: number;
    emotional_tone: string;
    core_message_preview: string;
    rule_id: string;
    behavior_stance: string;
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
