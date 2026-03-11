import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { BehaviorKernelEntryAudit } from '../behavior/entry-guard.js';
import type { FailureNode, FailurePolicyDecision } from '../behavior/failure-policy/index.js';
import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';

export type KernelOwnershipStage = NonNullable<BehaviorKernelEntryAudit['ownership_audit']>['stages'][number];
export type KernelDeliveryOutcome = NonNullable<BehaviorKernelEntryAudit['delivery_audit']>['outcome'];

export function buildKernelS1Audit(
  interpretation: EventInterpretationOutput,
  degraded: boolean,
): NonNullable<BehaviorKernelEntryAudit['s1_audit']> {
  return {
    degraded,
    interaction_read: interpretation.event_interpretation.interaction_read,
    primary_meaning: interpretation.event_interpretation.primary_meaning,
    significance: interpretation.event_interpretation.significance,
    signals: {
      warmth: interpretation.signals.warmth,
      engagement: interpretation.signals.engagement,
      repair: interpretation.signals.repair,
      boundary: interpretation.signals.boundary,
    },
  };
}

export function buildKernelFailurePolicyAudit(
  failureNode: FailureNode,
  decision: FailurePolicyDecision,
  originStage?: NonNullable<BehaviorKernelEntryAudit['failure_policy']>['origin_stage'],
): NonNullable<BehaviorKernelEntryAudit['failure_policy']> {
  return {
    failure_node: failureNode,
    strategy: decision.strategy,
    origin_stage: originStage,
    audit_reason: decision.audit_reason,
    mark_degraded: decision.mark_degraded,
    allow_safe_template_fallback: decision.allow_safe_template_fallback,
    allow_graceful_degraded_continue: decision.allow_graceful_degraded_continue,
  };
}

export function buildKernelDeliveryAudit(
  outcome: KernelDeliveryOutcome,
): NonNullable<BehaviorKernelEntryAudit['delivery_audit']> {
  return {
    attempted: outcome !== 'not_attempted' && outcome !== 'dropped_before_delivery',
    committed: outcome === 'committed',
    outcome,
  };
}

export function buildKernelOwnershipAudit(
  stages: KernelOwnershipStage[],
  passed: boolean,
): NonNullable<BehaviorKernelEntryAudit['ownership_audit']> {
  return {
    asserted: stages.length > 0,
    passed,
    stages,
  };
}

export function buildKernelToolBlueprintAudit(
  plan: Pick<ReplyBehaviorPlan, 'tool_orchestration_blueprint'>,
): NonNullable<BehaviorKernelEntryAudit['tool_blueprint_audit']> {
  const blueprint = plan.tool_orchestration_blueprint;
  return {
    requested: blueprint.tool_needed,
    tool_family: blueprint.tool_needed ? blueprint.tool_family : null,
    goal_alignment: blueprint.tool_needed ? blueprint.goal_alignment : null,
    user_visible: blueprint.tool_needed ? blueprint.user_visible : false,
    blocking: blueprint.tool_needed ? blueprint.blocking : false,
    execution_status: blueprint.tool_needed ? 'planned_only_unsupported' : 'not_requested',
  };
}

export function buildKernelMediaBlueprintAudit(
  plan: Pick<ReplyBehaviorPlan, 'media_payload_blueprint'>,
  artifactBundleStaged: boolean,
): NonNullable<BehaviorKernelEntryAudit['media_blueprint_audit']> {
  const blueprint = plan.media_payload_blueprint;
  if (!blueprint.enabled) {
    return {
      enabled: false,
      artifact_type: null,
      source_mode: null,
      artifact_intent: null,
      caption_required: false,
      execution_status: 'disabled',
    };
  }
  return {
    enabled: true,
    artifact_type: blueprint.artifact_type,
    source_mode: blueprint.source_mode,
    artifact_intent: blueprint.artifact_intent,
    caption_required: blueprint.caption_required,
    execution_status: artifactBundleStaged ? 'artifact_bundle_staged' : 'planned_only',
  };
}
