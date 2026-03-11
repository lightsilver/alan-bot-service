import type { RuntimeStateStore } from '../behavior/state/store.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { planReplyBehavior, resolveActRule, type ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { DomainProfile, RuntimeState } from '../behavior/state/types.js';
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
}): Promise<{ plan: ReplyBehaviorPlan; base_state: RuntimeState; behavior_stance: EventInterpretationOutput['behavior_hint']['stance']; rule_id: string; rule_summary: string; decision_basis: { interaction_read: string; signal_engagement: number; signal_repair: number; signal_boundary: number; delta_safety: number; delta_rupture_load: number; state_rupture_load: number; repair_window: boolean; high_boundary_pressure: boolean; high_rupture_state: boolean; relationship_fatigue_withdrawal: boolean; high_trust_repair_window: boolean; repair_significance_gate: boolean; warm_repair_buffer: boolean; user_initiated_repair_return_window: boolean; residual_hurt_guard: boolean; repair_cooldown_guard: boolean; cooling_repair_guard: boolean; warm_low_pressure_buffer: boolean; settled_soft_contact_buffer: boolean; reciprocal_response_window: boolean; user_initiated_return_window: boolean; reciprocity_missing_guard: boolean; sustained_momentum_buffer: boolean; cooling_momentum_guard: boolean; dismissive_signal: boolean; retelling_pending: boolean; user_initiated_retelling_return_window: boolean; warm_retelling_return_buffer: boolean; social_retelling_return_buffer: boolean; momentum_repair_window: boolean; repair_recovery_stage?: 'fragile' | 'settled'; bright_retelling_buffer: boolean; settled_retelling_buffer: boolean; cooling_retelling_guard: boolean; quiet_retelling_buffer: boolean; warmth_buffer_kind?: 'repair' | 'low_pressure' | 'retelling_bright' | 'retelling_quiet' | 'retelling_return' | 'retelling_social'; buffer_origin?: 'repair_depth_momentum' | 'low_pressure_depth_initiative_momentum' | 'retelling_intensity_depth_momentum' | 'retelling_ambient_lightness' | 'retelling_user_return' | 'retelling_social_user_return'; cooling_guard_kind?: 'repair' | 'low_pressure' | 'retelling'; retelling_source_type?: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return'; retelling_pressure?: 'low' | 'medium' | 'high'; curious_follow_up_intent: boolean } }> {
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
