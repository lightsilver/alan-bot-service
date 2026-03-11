import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { FailureNode } from '../failure-policy/index.js';

export interface StructuredToolResultContext {
  tool_family: string;
  source: 'tool_result' | 'synthetic_debug' | 'override' | 'tool_broker';
  status: 'planned_only' | 'success' | 'absent' | 'failed';
  goal_alignment?: string | null;
  user_visible: boolean;
  result_summary: string;
  provenance_label?: string | null;
  broker_id?: string | null;
  failure_node?: FailureNode | null;
  failure_summary?: string | null;
  requested_at?: string | null;
  resolved_at?: string | null;
}

export interface MediaExecutionContextSummary {
  status: 'not_requested' | 'planned_only' | 'artifact_bundle_staged' | 'failed';
  artifact_type: ReplyBehaviorPlan['media_payload_blueprint']['artifact_type'] | null;
  source_mode: ReplyBehaviorPlan['media_payload_blueprint']['source_mode'] | null;
  artifact_intent: string | null;
  caption_required: boolean;
  summary: string;
}

export interface OutingExecutionContextSummary {
  status: 'not_requested' | 'planned_only' | 'offer_materialized' | 'failed';
  offer_type: ReplyBehaviorPlan['outing_offer_blueprint']['offer_type'] | null;
  dispatch_intent: string | null;
  tone_profile: ReplyBehaviorPlan['outing_offer_blueprint']['tone_profile'] | null;
  candidate_hubs: string[];
  summary: string;
}

export interface OptionalExecutionContext {
  tool_result_context: StructuredToolResultContext | null;
  media_execution_context: MediaExecutionContextSummary;
  outing_execution_context: OutingExecutionContextSummary;
}

export function compactStructuredToolResultContext(
  context: StructuredToolResultContext,
): string {
  return JSON.stringify({
    tool_family: context.tool_family,
    source: context.source,
    status: context.status,
    goal_alignment: context.goal_alignment ?? null,
    user_visible: context.user_visible,
    result_summary: context.result_summary,
    provenance_label: context.provenance_label ?? null,
    broker_id: context.broker_id ?? null,
    failure_node: context.failure_node ?? null,
    failure_summary: context.failure_summary ?? null,
    requested_at: context.requested_at ?? null,
    resolved_at: context.resolved_at ?? null,
  });
}

export function compactOptionalExecutionContext(context: OptionalExecutionContext): string {
  return JSON.stringify({
    tool_result_context: context.tool_result_context
      ? JSON.parse(compactStructuredToolResultContext(context.tool_result_context))
      : null,
    media_execution_context: context.media_execution_context,
    outing_execution_context: context.outing_execution_context,
  });
}

export function buildOptionalExecutionContext(input: {
  plan: Pick<
    ReplyBehaviorPlan,
    'tool_orchestration_blueprint' | 'media_payload_blueprint' | 'outing_offer_blueprint'
  >;
  tool_result_context?: StructuredToolResultContext | null;
  media_execution_context?: Partial<MediaExecutionContextSummary>;
  outing_execution_context?: Partial<OutingExecutionContextSummary>;
}): OptionalExecutionContext {
  const toolResultContext = input.tool_result_context ?? (
    input.plan.tool_orchestration_blueprint.tool_needed
      ? {
          tool_family: input.plan.tool_orchestration_blueprint.tool_family ?? 'unknown',
          source: 'tool_broker',
          status: 'planned_only',
          goal_alignment: input.plan.tool_orchestration_blueprint.goal_alignment ?? null,
          user_visible: input.plan.tool_orchestration_blueprint.user_visible,
          result_summary: 'Tool execution has not run yet in this runtime.',
          provenance_label: null,
          broker_id: null,
          failure_node: null,
          failure_summary: null,
          requested_at: null,
          resolved_at: null,
        }
      : null
  );

  const mediaExecutionContext: MediaExecutionContextSummary = input.plan.media_payload_blueprint.enabled
    ? {
        status: 'planned_only',
        artifact_type: input.plan.media_payload_blueprint.artifact_type,
        source_mode: input.plan.media_payload_blueprint.source_mode,
        artifact_intent: input.plan.media_payload_blueprint.artifact_intent,
        caption_required: input.plan.media_payload_blueprint.caption_required,
        summary: 'Media payload planned but not executed.',
        ...input.media_execution_context,
      }
    : {
        status: 'not_requested',
        artifact_type: null,
        source_mode: null,
        artifact_intent: null,
        caption_required: false,
        summary: 'No media payload is requested for this turn.',
        ...input.media_execution_context,
      };

  const outingExecutionContext: OutingExecutionContextSummary = input.plan.outing_offer_blueprint.enabled
    ? {
        status: 'planned_only',
        offer_type: input.plan.outing_offer_blueprint.offer_type,
        dispatch_intent: input.plan.outing_offer_blueprint.dispatch_intent,
        tone_profile: input.plan.outing_offer_blueprint.tone_profile,
        candidate_hubs: [...input.plan.outing_offer_blueprint.candidate_hubs],
        summary: 'Outing offer planned but not materialized.',
        ...input.outing_execution_context,
      }
    : {
        status: 'not_requested',
        offer_type: null,
        dispatch_intent: null,
        tone_profile: null,
        candidate_hubs: [],
        summary: 'No outing offer is requested for this turn.',
        ...input.outing_execution_context,
      };

  return {
    tool_result_context: toolResultContext,
    media_execution_context: mediaExecutionContext,
    outing_execution_context: outingExecutionContext,
  };
}
