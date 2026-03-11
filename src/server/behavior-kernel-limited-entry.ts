import type { RuntimeStateStore } from '../behavior/state/store.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { planReplyBehavior, resolveActRule, type ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { DomainProfile, RuntimeState } from '../behavior/state/types.js';
import type { BehaviorKernelLimitedDecisionBasis } from '../behavior/entry-guard.js';
import type { System1Output } from '../types/index.js';
import { buildLimitedDecisionBasis } from './behavior-kernel-limited-decision-basis.js';
import {
  applyLimitedEntryPlanOverrides,
  applyReciprocityGuardToLowPressureWarmth,
  applyRetellingUserReturnAdjustments,
} from './behavior-kernel-limited-plan-adjustments.js';
import { mapLegacySystem1ToBehaviorInterpretation } from './behavior-kernel-limited-s1-adapter.js';
import {
  loadLimitedPendingRetellingHook,
  recordLimitedRetellingHookConsumption,
} from './behavior-kernel-limited-retelling-hook-flow.js';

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
  };
  system1: System1Output;
}): Promise<{ plan: ReplyBehaviorPlan; base_state: RuntimeState; behavior_stance: EventInterpretationOutput['behavior_hint']['stance']; rule_id: string; rule_summary: string; decision_basis: BehaviorKernelLimitedDecisionBasis }> {
  const state = await input.runtimeStore.getOrCreateState({
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    user_id: input.user_id,
    session_id: input.session_id,
    domain_profile: input.domain_profile,
  });

  const mergedTurn = mergeUserTurnBatch([
    {
      type: input.event.type,
      content: input.event.content,
      timestamp: input.event.timestamp,
    },
  ]);
  const ingested = ingestMergedUserTurn({
    state,
    turn: mergedTurn,
  });
  const interpretation = mapLegacySystem1ToBehaviorInterpretation({
    trigger: input.event.type,
    system1: input.system1,
  });
  const processed = processIncomingEvent({
    state: ingested.next_state,
    event: input.event,
    s1Output: interpretation,
  });
  processed.next_state.temporal_context.last_state_settled_at = input.event.timestamp;
  await input.runtimeStore.saveState(processed.next_state);

  const pendingRetellingHook = await loadLimitedPendingRetellingHook({
    store: input.publicLifeStore,
    character_id: processed.next_state.identity.character_id,
    user_id: processed.next_state.identity.user_id,
  });

  const rule = resolveActRule({
    state: processed.next_state,
    trigger: input.event.type,
    interpretation,
    retelling_hook: pendingRetellingHook,
  });
  const basePlan = planReplyBehavior({
    state: processed.next_state,
    trigger: input.event.type,
    interpretation,
    retelling_hook: pendingRetellingHook,
    preResolvedActType: rule.act_type,
  });
  const decisionBasis = buildLimitedDecisionBasis({
    pre_state: state,
    next_state: processed.next_state,
    trigger: input.event.type,
    interpretation,
    rule_act_type: rule.act_type,
    retelling_hook: pendingRetellingHook,
  });
  const plan = applyReciprocityGuardToLowPressureWarmth({
    plan: applyRetellingUserReturnAdjustments({
      plan: applyLimitedEntryPlanOverrides(basePlan),
      hook: pendingRetellingHook
        ? { source_type: pendingRetellingHook.source_type, retelling_pressure: pendingRetellingHook.retelling_pressure }
        : null,
      userInitiatedRetellingReturnWindow: decisionBasis.user_initiated_retelling_return_window,
      socialRetellingReturnBuffer: decisionBasis.social_retelling_return_buffer,
    }),
    relationshipReturnWindow: decisionBasis.reciprocal_response_window || decisionBasis.user_initiated_return_window,
  });

  await recordLimitedRetellingHookConsumption({
    store: input.publicLifeStore,
    hook: pendingRetellingHook,
    retelling_hook_consumed: plan.retelling_hook_consumed,
  });

  return {
    plan,
    base_state: processed.next_state,
    behavior_stance: interpretation.behavior_hint.stance,
    rule_id: rule.id,
    rule_summary: rule.summary,
    decision_basis: decisionBasis,
  };
}
