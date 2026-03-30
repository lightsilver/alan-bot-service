import type { ActionList, CoordinatorEvent } from '../coordinator/types.js';
import { runTimeSync } from '../behavior/time-sync/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { FullPathEvidenceSnapshot, TraceStageEnvelope } from '../types/debug.js';

export interface LimitedPlanTraceShape {
  rule_id: string;
  rule_summary: string;
  plan: {
    speech_act_blueprint: {
      act_type: string;
    };
    tool_orchestration_blueprint?: {
      tool_needed: boolean;
      tool_family: string | null;
      goal_alignment: string | null;
      user_visible: boolean;
      blocking: boolean;
    };
  };
}

export interface BehaviorTraceStageContext {
  pre_event_state?: RuntimeState | null;
  time_sync?: unknown;
  event_context?: unknown;
  s1_output?: unknown;
  tool_orchestration?: unknown;
}

function buildPlannerOutput(
  result: ActionList,
  limitedPlan: LimitedPlanTraceShape | null,
): TraceStageEnvelope['t4_planner_output'] {
  if (limitedPlan) {
    return {
      rule_id: limitedPlan.rule_id,
      rule_summary: limitedPlan.rule_summary,
      act_type: limitedPlan.plan.speech_act_blueprint.act_type,
      plan: limitedPlan.plan,
    };
  }

  if (!result.kernel_entry?.limited_rule_id) {
    return undefined;
  }

  return {
    rule_id: result.kernel_entry.limited_rule_id,
    rule_summary: result.kernel_entry.limited_rule_summary ?? null,
    act_type: result.kernel_entry.limited_act_type ?? null,
  };
}

function buildFallbackEventContext(
  enrichedEvent: CoordinatorEvent,
): NonNullable<TraceStageEnvelope['t2_event_context']> {
  return {
    event: {
      type: enrichedEvent.trigger,
      content: enrichedEvent.content,
      timestamp: enrichedEvent.timestamp,
    },
    metadata: enrichedEvent.metadata ?? undefined,
  };
}

function buildFallbackS1Output(
  result: ActionList,
): TraceStageEnvelope['t3_s1_output'] {
  if (!result.system1 && !result.kernel_entry?.s1_audit) {
    return undefined;
  }

  return {
    raw: result.system1,
    interpretation: result.kernel_entry?.s1_audit
      ? {
          event_interpretation: {
            interaction_read: result.kernel_entry.s1_audit.interaction_read,
            primary_meaning: result.kernel_entry.s1_audit.primary_meaning,
            significance: result.kernel_entry.s1_audit.significance,
          },
          signals: result.kernel_entry.s1_audit.signals,
        }
      : undefined,
    source: 'runtime_result',
  };
}

function buildFallbackToolOrchestration(
  result: ActionList,
  limitedPlan: LimitedPlanTraceShape | null,
): TraceStageEnvelope['t5_tool_orchestration'] {
  const audit = result.kernel_entry?.tool_blueprint_audit;
  const blueprint = limitedPlan?.plan.tool_orchestration_blueprint;

  if (!audit?.requested && blueprint?.tool_needed !== true) {
    return undefined;
  }

  return {
    request: {
      tool_needed: blueprint?.tool_needed ?? audit?.requested ?? false,
      tool_family: blueprint?.tool_family ?? audit?.tool_family ?? null,
      goal_alignment: blueprint?.goal_alignment ?? audit?.goal_alignment ?? null,
      user_visible: blueprint?.user_visible ?? audit?.user_visible ?? false,
      blocking: blueprint?.blocking ?? audit?.blocking ?? false,
    },
    result: null,
    execution_status: audit?.execution_status ?? null,
  };
}

export function buildBehaviorTraceStageEnvelope(input: {
  result: ActionList;
  enrichedEvent: CoordinatorEvent;
  limitedPlan: LimitedPlanTraceShape | null;
  traceContext?: BehaviorTraceStageContext;
  fullPathEvidence?: FullPathEvidenceSnapshot;
}): TraceStageEnvelope {
  const preEventState = input.traceContext?.pre_event_state ?? null;

  return {
    stage: 'full',
    t0_state: preEventState ?? undefined,
    t1_time_sync: input.traceContext?.time_sync
      ?? (preEventState ? runTimeSync(preEventState, { now: input.enrichedEvent.timestamp }).debug : undefined),
    t2_event_context: input.traceContext?.event_context ?? buildFallbackEventContext(input.enrichedEvent),
    t3_s1_output: input.traceContext?.s1_output ?? buildFallbackS1Output(input.result),
    t4_planner_output: buildPlannerOutput(input.result, input.limitedPlan),
    t5_tool_orchestration: input.traceContext?.tool_orchestration
      ?? buildFallbackToolOrchestration(input.result, input.limitedPlan),
    t6_s2_execution: input.result.kernel_entry
      ? {
          attempted: input.result.kernel_entry.limited_s2_attempted ?? false,
          eligible: input.result.kernel_entry.limited_s2_act_eligible ?? false,
          source: input.result.kernel_entry.limited_s2_source ?? null,
          validation_errors: input.result.kernel_entry.limited_reply_validation_errors ?? [],
        }
      : undefined,
    t7_delivery: {
      delivery_audit: input.result.kernel_entry?.delivery_audit ?? null,
      delivery_mode: input.result.delivery_mode ?? null,
      segment_count: input.result.segments?.length ?? 0,
      artifact_bundle: input.result.artifact_bundle ?? null,
    },
    t8_final_state: {
      decision: input.result.decision,
      reply: input.result.reply ?? null,
    },
    full_path_evidence: input.fullPathEvidence ?? undefined,
  };
}
