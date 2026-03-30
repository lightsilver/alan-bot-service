import type { RuntimeStateStore } from '../behavior/state/store.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { resolveAwaitContractInState } from '../behavior/await-contract/manager.js';
import { isProactiveActTypeAllowed, planReplyBehavior, resolveActRule, type ReplyBehaviorPlan } from '../behavior/planner/index.js';
import {
  hardBoundaryPreCheck,
  type HardBoundaryPreCheckReason,
  type ResolvedDomainPolicy,
} from '../behavior/domain-policy/index.js';
import type { DomainProfile, RuntimeState } from '../behavior/state/types.js';
import type { BehaviorKernelLimitedDecisionBasis } from '../behavior/entry-guard.js';
import type { System1Output } from '../types/index.js';
import { runTimeSync } from '../behavior/time-sync/index.js';
import { buildLimitedDecisionBasis } from './behavior-kernel-limited-decision-basis.js';
import {
  applyEarlyContactRuntimeAdjustments,
  applyLimitedEntryPlanOverrides,
  applyReciprocityGuardToLowPressureWarmth,
  applyRetellingUserReturnAdjustments,
} from './behavior-kernel-limited-plan-adjustments.js';
import { mapLegacySystem1ToBehaviorInterpretation } from './behavior-kernel-limited-s1-adapter.js';
import {
  loadLimitedPendingRetellingHook,
  recordLimitedRetellingHookConsumption,
} from './behavior-kernel-limited-retelling-hook-flow.js';
import type { RetellingHook } from '../public-life/retelling-hook.js';
import { assertInvariants, assertOwnership } from '../behavior/state/ownership.js';
import type { KernelOwnershipStage } from './behavior-kernel-audit-helpers.js';
import { learnCadenceBaseline } from '../behavior/state/cadence-learner.js';
import { finalizeTurnGoals, refreshTurnGoals } from '../behavior/state/turn-goals.js';
import { refreshThresholdOverrides } from '../behavior/state/threshold-overrides.js';
import { materializeCognitiveModifierProposals } from '../behavior/state/cognitive-modifier-proposals.js';

type LimitedEntryReadyResult = {
  status: 'ready';
  plan: ReplyBehaviorPlan;
  base_state: RuntimeState;
  behavior_stance: EventInterpretationOutput['behavior_hint']['stance'];
  rule_id: string;
  rule_summary: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
  ownership_stages: KernelOwnershipStage[];
  pending_retelling_hook: RetellingHook | null;
};

type LimitedEntryDropResult = {
  status: 'drop';
  base_state: RuntimeState;
  behavior_stance: EventInterpretationOutput['behavior_hint']['stance'];
  rule_id: string;
  rule_summary: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
  drop_reason: 'HARD_BOUNDARY_VIOLATION';
  boundary_reason: HardBoundaryPreCheckReason;
  ownership_stages: KernelOwnershipStage[];
  pending_retelling_hook: RetellingHook | null;
};

export async function runBehaviorKernelLimitedEntry(input: {
  runtimeStore: RuntimeStateStore;
  publicLifeStore: PublicLifeStore;
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
  event: {
    type: 'user_message' | 'direct_message';
    content: string;
    timestamp: string;
    runtime_relationship_context?: Record<string, unknown>;
  };
  system1: System1Output;
  domain_policy?: ResolvedDomainPolicy;
}): Promise<LimitedEntryReadyResult | LimitedEntryDropResult> {
  const state = await input.runtimeStore.getOrCreateState({
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    user_id: input.user_id,
    session_id: input.session_id,
    domain_profile: input.domain_profile,
  });
  const cadenceLearned = learnCadenceBaseline(state, {
    actor: 'user',
    observed_at: input.event.timestamp,
  });
  assertOwnership(state, cadenceLearned.next_state, 'cadence_learner');
  assertInvariants(state, cadenceLearned.next_state, 'cadence_learner');

  const mergedTurn = mergeUserTurnBatch([
    {
      type: input.event.type,
      content: input.event.content,
      timestamp: input.event.timestamp,
    },
  ]);
  const ingested = ingestMergedUserTurn({
    state: cadenceLearned.next_state,
    turn: mergedTurn,
  });
  assertOwnership(cadenceLearned.next_state, ingested.next_state, 'event_ingestion');
  assertInvariants(cadenceLearned.next_state, ingested.next_state, 'event_ingestion');
  const ownershipStages: KernelOwnershipStage[] = ['event_ingestion'];
  const awaitContractSettled = resolveAwaitContractInState(ingested.next_state);
  assertOwnership(ingested.next_state, awaitContractSettled.next_state, 'await_contract_manager');
  assertInvariants(ingested.next_state, awaitContractSettled.next_state, 'await_contract_manager');
  const interpretation = mapLegacySystem1ToBehaviorInterpretation({
    trigger: input.event.type,
    system1: input.system1,
    domain_policy: input.domain_policy,
    eventContent: input.event.content,
  });
  const processed = processIncomingEvent({
    state: awaitContractSettled.next_state,
    event: input.event,
    s1Output: interpretation,
  });
  assertOwnership(awaitContractSettled.next_state, processed.next_state, 'event_processor');
  assertInvariants(awaitContractSettled.next_state, processed.next_state, 'event_processor');
  ownershipStages.push('event_processor');

  const thresholdRefreshed = refreshThresholdOverrides(processed.next_state);
  assertOwnership(processed.next_state, thresholdRefreshed.next_state, 'threshold_manager');
  assertInvariants(processed.next_state, thresholdRefreshed.next_state, 'threshold_manager');
  const turnGoalsRefreshed = refreshTurnGoals(thresholdRefreshed.next_state, {
    interpretation,
  });
  assertOwnership(thresholdRefreshed.next_state, turnGoalsRefreshed.next_state, 'goal_manager');
  assertInvariants(thresholdRefreshed.next_state, turnGoalsRefreshed.next_state, 'goal_manager');
  const settledState = structuredClone(turnGoalsRefreshed.next_state);
  settledState.temporal_context.last_state_settled_at = input.event.timestamp;
  assertOwnership(turnGoalsRefreshed.next_state, settledState, 'event_settlement');
  assertInvariants(turnGoalsRefreshed.next_state, settledState, 'event_settlement');
  ownershipStages.push('event_settlement');
  await input.runtimeStore.saveState(settledState);

  if (input.domain_policy) {
    const boundaryCheck = hardBoundaryPreCheck({
      domain_policy: input.domain_policy,
      trigger: input.event.type,
      interpretation,
    });
    if (boundaryCheck.blocked && boundaryCheck.reason) {
      return {
        status: 'drop',
        base_state: settledState,
        behavior_stance: interpretation.behavior_hint.stance,
        rule_id: 'hard_boundary_violation',
        rule_summary: `hard boundary blocked before planner: ${boundaryCheck.reason}`,
        decision_basis: buildLimitedDecisionBasis({
          pre_state: state,
          next_state: settledState,
          trigger: input.event.type,
          event_timestamp: input.event.timestamp,
          interpretation,
          rule_act_type: 'closure',
          retelling_hook: null,
          cognitive_modifier_audit: {
            proposed_count: 0,
            accepted_count: 0,
          },
        }),
        drop_reason: 'HARD_BOUNDARY_VIOLATION',
        boundary_reason: boundaryCheck.reason,
        ownership_stages: ownershipStages,
        pending_retelling_hook: null,
      };
    }
  }

  const pendingRetellingHook = await loadLimitedPendingRetellingHook({
    store: input.publicLifeStore,
    character_id: settledState.identity.character_id,
    user_id: settledState.identity.user_id,
  });

  const rule = resolveActRule({
    state: settledState,
    trigger: input.event.type,
    interpretation,
    retelling_hook: pendingRetellingHook,
  });
  const basePlan = planReplyBehavior({
    state: settledState,
    trigger: input.event.type,
    interpretation,
    retelling_hook: pendingRetellingHook,
    preResolvedActType: rule.act_type,
    domain_policy: input.domain_policy,
  });
  const cognitiveModifierAudit = materializeCognitiveModifierProposals(
    basePlan.cognitive_modifier_proposals,
  );
  const decisionBasis = buildLimitedDecisionBasis({
    pre_state: state,
    next_state: settledState,
    trigger: input.event.type,
    event_timestamp: input.event.timestamp,
    interpretation,
    rule_act_type: rule.act_type,
    retelling_hook: pendingRetellingHook,
    cognitive_modifier_audit: {
      proposed_count: cognitiveModifierAudit.accepted.length + cognitiveModifierAudit.rejected.length,
      accepted_count: cognitiveModifierAudit.accepted.length,
    },
  });
  const plan = applyReciprocityGuardToLowPressureWarmth({
    plan: applyEarlyContactRuntimeAdjustments({
      plan: applyRetellingUserReturnAdjustments({
        plan: applyLimitedEntryPlanOverrides(basePlan),
        hook: pendingRetellingHook
          ? { source_type: pendingRetellingHook.source_type, retelling_pressure: pendingRetellingHook.retelling_pressure }
          : null,
        userInitiatedRetellingReturnWindow: decisionBasis.user_initiated_retelling_return_window,
        socialRetellingReturnBuffer: decisionBasis.social_retelling_return_buffer,
      }),
      relationshipContext: input.event.runtime_relationship_context,
    }),
    relationshipReturnWindow: decisionBasis.reciprocal_response_window || decisionBasis.user_initiated_return_window,
  });
  console.info(
    `[behavior-kernel] plan: reply_length=${plan.interaction_constraints.reply_length} delivery=${plan.speech_act_blueprint.delivery_style} act=${plan.speech_act_blueprint.act_type} core="${plan.content_strategy.core_message.substring(0, 80)}"`,
  );
  const finalizedGoals = finalizeTurnGoals(settledState, { plan });
  assertOwnership(settledState, finalizedGoals.next_state, 'goal_manager');
  assertInvariants(settledState, finalizedGoals.next_state, 'goal_manager');
  await input.runtimeStore.saveState(finalizedGoals.next_state);

  decisionBasis.turn_goal_lifecycle_stage = finalizedGoals.debug.consumed.length > 0
    ? 'consumed'
    : turnGoalsRefreshed.debug.created.length > 0
      ? 'created'
      : (turnGoalsRefreshed.debug.expired.length > 0 || finalizedGoals.debug.expired.length > 0)
        ? 'expired'
        : 'none';

  await recordLimitedRetellingHookConsumption({
    store: input.publicLifeStore,
    hook: pendingRetellingHook,
    retelling_hook_consumed: plan.retelling_hook_consumed,
  });

  return {
    status: 'ready',
    plan,
    base_state: finalizedGoals.next_state,
    behavior_stance: interpretation.behavior_hint.stance,
    rule_id: rule.id,
    rule_summary: rule.summary,
    decision_basis: decisionBasis,
    ownership_stages: ownershipStages,
    pending_retelling_hook: pendingRetellingHook,
  };
}

export async function runBehaviorKernelLimitedProactiveEntry(input: {
  runtimeStore: RuntimeStateStore;
  publicLifeStore: PublicLifeStore;
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
  event: {
    type: 'proactive_authorized';
    timestamp: string;
  };
  interpretation: EventInterpretationOutput;
  test_override?: {
    preResolvedActType?: ReplyBehaviorPlan['speech_act_blueprint']['act_type'];
  };
  domain_policy?: ResolvedDomainPolicy;
}): Promise<
  | {
    status: 'ready';
    plan: ReplyBehaviorPlan;
    base_state: RuntimeState;
    behavior_stance: EventInterpretationOutput['behavior_hint']['stance'];
    rule_id: string;
    rule_summary: string;
    decision_basis: BehaviorKernelLimitedDecisionBasis;
    pending_retelling_hook: RetellingHook | null;
    retelling_hook_consumption_pending: boolean;
    ownership_stages: KernelOwnershipStage[];
  }
  | {
    status: 'drop';
    base_state: RuntimeState;
    behavior_stance: EventInterpretationOutput['behavior_hint']['stance'];
    rule_id: string;
    rule_summary: string;
    decision_basis: BehaviorKernelLimitedDecisionBasis;
    drop_reason: 'UNSUPPORTED_PROACTIVE_ACT' | 'HARD_BOUNDARY_VIOLATION';
    boundary_reason?: HardBoundaryPreCheckReason;
    pending_retelling_hook: RetellingHook | null;
    attempted_act_type: ReplyBehaviorPlan['speech_act_blueprint']['act_type'];
    retelling_hook_consumption_pending: false;
    ownership_stages: KernelOwnershipStage[];
  }
> {
  const state = await input.runtimeStore.getOrCreateState({
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    user_id: input.user_id,
    session_id: input.session_id,
    domain_profile: input.domain_profile,
  });

  const synced = runTimeSync(state, { now: input.event.timestamp });
  assertOwnership(state, synced.next_state, 'time_sync');
  assertInvariants(state, synced.next_state, 'time_sync');
  const ownershipStages: KernelOwnershipStage[] = ['time_sync'];
  await input.runtimeStore.saveState(synced.next_state);

  if (input.domain_policy) {
    const boundaryCheck = hardBoundaryPreCheck({
      domain_policy: input.domain_policy,
      trigger: input.event.type,
      interpretation: input.interpretation,
    });
    if (boundaryCheck.blocked && boundaryCheck.reason) {
      return {
        status: 'drop',
        base_state: synced.next_state,
        behavior_stance: input.interpretation.behavior_hint.stance,
        rule_id: 'hard_boundary_violation',
        rule_summary: `hard boundary blocked before planner: ${boundaryCheck.reason}`,
        decision_basis: buildLimitedDecisionBasis({
          pre_state: state,
          next_state: synced.next_state,
          trigger: input.event.type,
          event_timestamp: input.event.timestamp,
          interpretation: input.interpretation,
          rule_act_type: 'closure',
          retelling_hook: null,
          cognitive_modifier_audit: {
            proposed_count: 0,
            accepted_count: 0,
          },
        }),
        drop_reason: 'HARD_BOUNDARY_VIOLATION',
        boundary_reason: boundaryCheck.reason,
        pending_retelling_hook: null,
        attempted_act_type: 'closure',
        retelling_hook_consumption_pending: false,
        ownership_stages: ownershipStages,
      };
    }
  }

  const pendingRetellingHook = await loadLimitedPendingRetellingHook({
    store: input.publicLifeStore,
    character_id: synced.next_state.identity.character_id,
    user_id: synced.next_state.identity.user_id,
  });

  const resolvedRule = resolveActRule({
    state: synced.next_state,
    trigger: input.event.type,
    interpretation: input.interpretation,
    retelling_hook: pendingRetellingHook,
  });
  const actType = input.test_override?.preResolvedActType ?? resolvedRule.act_type;
  const rule = {
    ...resolvedRule,
    act_type: actType,
  };

  const plan = planReplyBehavior({
    state: synced.next_state,
    trigger: input.event.type,
    interpretation: input.interpretation,
    retelling_hook: pendingRetellingHook,
    preResolvedActType: rule.act_type,
    domain_policy: input.domain_policy,
  });
  const decisionBasis = buildLimitedDecisionBasis({
    pre_state: state,
    next_state: synced.next_state,
    trigger: input.event.type,
    event_timestamp: input.event.timestamp,
    interpretation: input.interpretation,
    rule_act_type: rule.act_type,
    retelling_hook: pendingRetellingHook,
    cognitive_modifier_audit: {
      proposed_count: plan.cognitive_modifier_proposals.length,
      accepted_count: materializeCognitiveModifierProposals(plan.cognitive_modifier_proposals).accepted.length,
    },
  });
  if (!isProactiveActTypeAllowed(rule.act_type) || (input.domain_policy && !input.domain_policy.capability_profile.proactive_allowed_act_types.includes(rule.act_type))) {
    return {
      status: 'drop',
      base_state: synced.next_state,
      behavior_stance: input.interpretation.behavior_hint.stance,
      rule_id: rule.id,
      rule_summary: rule.summary,
      decision_basis: decisionBasis,
      drop_reason: 'UNSUPPORTED_PROACTIVE_ACT',
      pending_retelling_hook: pendingRetellingHook,
      attempted_act_type: rule.act_type,
      retelling_hook_consumption_pending: false,
      ownership_stages: ownershipStages,
    };
  }

  return {
    status: 'ready',
    plan,
    base_state: synced.next_state,
    behavior_stance: input.interpretation.behavior_hint.stance,
    rule_id: rule.id,
    rule_summary: rule.summary,
    decision_basis: decisionBasis,
    pending_retelling_hook: pendingRetellingHook,
    retelling_hook_consumption_pending: plan.retelling_hook_consumed,
    ownership_stages: ownershipStages,
  };
}
