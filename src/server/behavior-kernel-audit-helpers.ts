import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { BehaviorKernelEntryAudit } from '../behavior/entry-guard.js';
import type { FailureNode, FailurePolicyDecision } from '../behavior/failure-policy/index.js';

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
): NonNullable<BehaviorKernelEntryAudit['failure_policy']> {
  return {
    failure_node: failureNode,
    strategy: decision.strategy,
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
