import type { RuntimeStateStore } from '../behavior/state/store.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { recordRetellingConsumption } from '../public-life/retelling-consumption.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { planReplyBehavior, resolveActRule, type ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { DomainProfile, RuntimeState } from '../behavior/state/types.js';
import type { System1Output } from '../types/index.js';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function mapLegacySystem1ToBehaviorInterpretation(input: {
  trigger: 'user_message' | 'direct_message';
  system1: System1Output;
}): EventInterpretationOutput {
  const emotions = input.system1.emotional_interpretation ?? {};
  const joy = Number(emotions.joy ?? 0);
  const sadness = Number(emotions.sadness ?? 0);
  const anger = Number(emotions.anger ?? 0);
  const anxiety = Number(emotions.anxiety ?? 0);
  const longing = Number(emotions.longing ?? 0);
  const trust = Number(emotions.trust ?? 0);

  const hurtLoad = sadness + anger + anxiety;
  const stance = trust >= 0.12 && hurtLoad >= 0.18
    ? 'accept_repair_but_mark_hurt'
    : trust <= 0.08 && hurtLoad >= 0.24
      ? 'hurt_and_withdrawing'
      : 'soft_approach';
  // trust still present + hurt significant => accept repair but keep the pain visible.
  // trust nearly absent + hurt high => withdraw rather than re-open contact.
  const replyPressure = stance === 'soft_approach'
    ? 'low'
    : stance === 'accept_repair_but_mark_hurt'
      ? 'medium'
      : 'low';
  const deliveryBias = stance === 'hurt_and_withdrawing'
    ? 'minimal'
    : 'short_split';

  return {
    event_interpretation: {
      timing_read: input.trigger,
      interaction_read: input.system1.event_classification.type,
      primary_meaning: input.system1.cognitive_projection || input.system1.event_classification.type,
      significance: Number(input.system1.event_classification.importance ?? 0),
    },
    signals: {
      warmth: clamp((joy + trust) * 10, 0, 100),
      engagement: clamp((longing + joy) * 10, 0, 100),
      repair: clamp(trust * 10, 0, 100),
      boundary: clamp((anger + anxiety) * 10, 0, 100),
    },
    affect_delta_hint: {
      valence: clamp((joy + trust - sadness - anger - anxiety) * 20, -100, 100),
      arousal: clamp((Math.abs(anger) + Math.abs(anxiety) + Math.abs(longing) + Math.abs(joy)) * 20, 0, 100),
      tags: Object.fromEntries(
        Object.entries(emotions)
          .filter(([, value]) => typeof value === 'number' && value > 0)
          .map(([key, value]) => [key, clamp(Number(value) * 100, 0, 100)]),
      ),
    },
    relationship_delta_hint: {
      trust: clamp(trust * 10, -8, 8),
      safety: clamp((trust - anxiety - anger) * 10, -15, 15),
      rupture_load: clamp(-(trust * 5) + ((anger + sadness) * 10), -20, 20),
      interaction_momentum: input.trigger === 'user_message' ? 6 : 0,
      initiative_habit: 0,
    },
    behavior_hint: {
      stance,
      urgency: clamp(Number(input.system1.event_classification.importance ?? 0) * 100, 0, 100),
      reply_pressure: replyPressure,
      delivery_bias: deliveryBias,
      await_reply_from_user: input.trigger === 'user_message',
    },
  };
}



function applyReciprocityGuardToLowPressureWarmth(input: {
  plan: ReplyBehaviorPlan;
  reciprocalResponseWindow: boolean;
}): ReplyBehaviorPlan {
  if (input.plan.speech_act_blueprint.act_type !== 'low_pressure_checkin') return input.plan;
  if (input.reciprocalResponseWindow) return input.plan;
  if (input.plan.content_strategy.emotional_tone !== 'warm_reflective' && input.plan.speech_act_blueprint.delivery_style !== 'single') {
    return input.plan;
  }
  return {
    ...input.plan,
    speech_act_blueprint: {
      ...input.plan.speech_act_blueprint,
      delivery_style: 'short_split',
    },
    content_strategy: {
      ...input.plan.content_strategy,
      emotional_tone: 'shy_but_warm',
    },
  };
}

export function applyLimitedEntryPlanOverrides(basePlan: ReplyBehaviorPlan): ReplyBehaviorPlan {
  return {
    ...basePlan,
    interaction_constraints: {
      ...basePlan.interaction_constraints,
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      ending_shape: basePlan.interaction_constraints.ending_shape === 'await_reply'
        ? 'soft_close'
        : basePlan.interaction_constraints.ending_shape,
      reply_length: basePlan.interaction_constraints.reply_length === 'long'
        ? 'medium'
        : basePlan.interaction_constraints.reply_length,
    },
  };
}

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
}): Promise<{ plan: ReplyBehaviorPlan; base_state: RuntimeState; behavior_stance: EventInterpretationOutput['behavior_hint']['stance']; rule_id: string; rule_summary: string; decision_basis: { interaction_read: string; signal_repair: number; signal_boundary: number; delta_safety: number; delta_rupture_load: number; state_rupture_load: number; repair_window: boolean; high_boundary_pressure: boolean; high_rupture_state: boolean; high_trust_repair_window: boolean; repair_significance_gate: boolean; warm_repair_buffer: boolean; residual_hurt_guard: boolean; repair_cooldown_guard: boolean; cooling_repair_guard: boolean; warm_low_pressure_buffer: boolean; settled_soft_contact_buffer: boolean; reciprocal_response_window: boolean; reciprocity_missing_guard: boolean; sustained_momentum_buffer: boolean; cooling_momentum_guard: boolean; dismissive_signal: boolean; retelling_pending: boolean; momentum_repair_window: boolean; repair_recovery_stage?: 'fragile' | 'settled'; bright_retelling_buffer: boolean; settled_retelling_buffer: boolean; cooling_retelling_guard: boolean; quiet_retelling_buffer: boolean; warmth_buffer_kind?: 'repair' | 'low_pressure' | 'retelling_bright' | 'retelling_quiet'; buffer_origin?: 'repair_depth_momentum' | 'low_pressure_depth_initiative_momentum' | 'retelling_intensity_depth_momentum' | 'retelling_ambient_lightness'; cooling_guard_kind?: 'repair' | 'low_pressure' | 'retelling'; retelling_source_type?: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return'; retelling_pressure?: 'low' | 'medium' | 'high' } }> {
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

  const pendingRetellingHooks = await input.publicLifeStore.loadPendingRetellingHooks(
    processed.next_state.identity.character_id,
    processed.next_state.identity.user_id,
  );
  const pendingRetellingHook = pendingRetellingHooks[0] ?? null;
  const reciprocalResponseWindow = state.temporal_context.awaiting_reply_from === 'user'
    && input.event.type === 'user_message';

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
  const plan = applyReciprocityGuardToLowPressureWarmth({
    plan: applyLimitedEntryPlanOverrides(basePlan),
    reciprocalResponseWindow,
  });

  await recordRetellingConsumption({
    store: input.publicLifeStore,
    hook: pendingRetellingHook,
    planner_result: { retelling_hook_consumed: plan.retelling_hook_consumed },
  });

  return {
    plan,
    base_state: processed.next_state,
    behavior_stance: interpretation.behavior_hint.stance,
    rule_id: rule.id,
    rule_summary: rule.summary,
    decision_basis: {
      interaction_read: interpretation.event_interpretation.interaction_read,
      signal_repair: interpretation.signals.repair,
      signal_boundary: interpretation.signals.boundary,
      delta_safety: interpretation.relationship_delta_hint.safety,
      delta_rupture_load: interpretation.relationship_delta_hint.rupture_load,
      state_rupture_load: processed.next_state.relationship_profile.rupture_load,
      momentum_repair_window:
        interpretation.relationship_delta_hint.interaction_momentum >= 6
        && interpretation.relationship_delta_hint.safety >= 4
        && interpretation.relationship_delta_hint.rupture_load < 0,
      repair_recovery_stage:
        (processed.next_state.relationship_profile.trust_score >= 85
          && interpretation.relationship_delta_hint.safety >= 4
          && interpretation.relationship_delta_hint.rupture_load < 0)
        || (
          interpretation.relationship_delta_hint.interaction_momentum >= 6
          && interpretation.relationship_delta_hint.safety >= 4
          && interpretation.relationship_delta_hint.rupture_load < 0
        )
          ? 'settled'
          : (
            interpretation.behavior_hint.stance === 'accept_repair_but_mark_hurt'
            || interpretation.event_interpretation.interaction_read === 'delayed_repair'
            || (
              interpretation.relationship_delta_hint.rupture_load <= -2
              && interpretation.relationship_delta_hint.safety >= 4
            )
          )
            ? 'fragile'
            : undefined,
      high_trust_repair_window:
        processed.next_state.relationship_profile.trust_score >= 85
        && interpretation.relationship_delta_hint.safety >= 4
        && interpretation.relationship_delta_hint.rupture_load < 0,
      repair_significance_gate: interpretation.event_interpretation.significance >= 0.3,
      repair_window:
        interpretation.behavior_hint.stance === 'accept_repair_but_mark_hurt'
        || interpretation.event_interpretation.interaction_read === 'delayed_repair'
        || (
          interpretation.relationship_delta_hint.rupture_load <= -2
          && interpretation.relationship_delta_hint.safety >= 4
        )
        || (
          interpretation.relationship_delta_hint.interaction_momentum >= 6
          && interpretation.relationship_delta_hint.safety >= 4
          && interpretation.relationship_delta_hint.rupture_load < 0
        )
        || (
          processed.next_state.relationship_profile.trust_score >= 85
          && interpretation.relationship_delta_hint.safety >= 4
          && interpretation.relationship_delta_hint.rupture_load < 0
        ),
      high_boundary_pressure:
        interpretation.signals.boundary >= 4
        && interpretation.relationship_delta_hint.safety <= -4,
      high_rupture_state: processed.next_state.relationship_profile.rupture_load >= 30,
      warm_repair_buffer:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 20
        && (processed.next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
        && processed.next_state.temporal_context.interaction_momentum >= 20
        && interpretation.event_interpretation.significance >= 0.3
        && processed.next_state.relationship_profile.rupture_load >= 8,
      residual_hurt_guard:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 20
        && (processed.next_state.current_emotion_state.sparse_tags.hurt ?? 0) >= 40
        && interpretation.event_interpretation.significance >= 0.3,
      repair_cooldown_guard:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 8
        && (processed.next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
        && processed.next_state.temporal_context.interaction_momentum >= 20
        && interpretation.event_interpretation.significance >= 0.3
        && interpretation.relationship_delta_hint.rupture_load >= -2,
      cooling_repair_guard:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 20
        && processed.next_state.temporal_context.interaction_momentum < 20
        && interpretation.event_interpretation.significance >= 0.3,
      warm_low_pressure_buffer:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.initiative_habit >= 35
        && processed.next_state.temporal_context.interaction_momentum >= 30
        && interpretation.event_interpretation.significance >= 0.3
        && reciprocalResponseWindow,
      settled_soft_contact_buffer:
        processed.next_state.relationship_profile.trust_score >= 90
        && processed.next_state.relationship_profile.familiarity_score >= 85
        && processed.next_state.relationship_profile.safety_score >= 85
        && processed.next_state.relationship_profile.attachment_score >= 75
        && processed.next_state.relationship_profile.initiative_habit >= 45
        && processed.next_state.temporal_context.interaction_momentum >= 50
        && interpretation.event_interpretation.significance >= 0.3
        && reciprocalResponseWindow,
      reciprocal_response_window:
        state.temporal_context.awaiting_reply_from === 'user'
        && input.event.type === 'user_message',
      reciprocity_missing_guard:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.initiative_habit >= 35
        && processed.next_state.temporal_context.interaction_momentum >= 30
        && interpretation.event_interpretation.significance >= 0.3
        && !reciprocalResponseWindow,
      sustained_momentum_buffer: processed.next_state.temporal_context.interaction_momentum >= 30,
      cooling_momentum_guard:
        processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.initiative_habit >= 35
        && processed.next_state.temporal_context.interaction_momentum < 30,
      dismissive_signal: interpretation.event_interpretation.interaction_read === 'dismissive_reply',
      retelling_pending: pendingRetellingHook !== null && pendingRetellingHook.consumed === false,
      retelling_source_type: pendingRetellingHook?.source_type,
      retelling_pressure: pendingRetellingHook?.retelling_pressure,
      bright_retelling_buffer:
        pendingRetellingHook !== null
        && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high')
        && processed.next_state.relationship_profile.familiarity_score >= 70
        && processed.next_state.relationship_profile.safety_score >= 70
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.temporal_context.interaction_momentum >= 25,
      settled_retelling_buffer:
        pendingRetellingHook !== null
        && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high')
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 80
        && processed.next_state.temporal_context.interaction_momentum >= 40,
      cooling_retelling_guard:
        pendingRetellingHook !== null
        && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high')
        && processed.next_state.relationship_profile.familiarity_score >= 70
        && processed.next_state.relationship_profile.safety_score >= 70
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.temporal_context.interaction_momentum < 25,
      quiet_retelling_buffer:
        pendingRetellingHook !== null
        && pendingRetellingHook.source_type === 'ambient_return'
        && pendingRetellingHook.retelling_pressure === 'low',
      warmth_buffer_kind:
        rule.act_type === 'repair_acknowledgement'
        && processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 20
        && (processed.next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
        && processed.next_state.temporal_context.interaction_momentum >= 20
        && processed.next_state.relationship_profile.rupture_load >= 8
          ? 'repair'
          : rule.act_type === 'low_pressure_checkin'
            && processed.next_state.relationship_profile.trust_score >= 90
            && processed.next_state.relationship_profile.familiarity_score >= 85
            && processed.next_state.relationship_profile.safety_score >= 85
            && processed.next_state.relationship_profile.attachment_score >= 75
            && processed.next_state.relationship_profile.initiative_habit >= 45
            && processed.next_state.temporal_context.interaction_momentum >= 50
            && reciprocalResponseWindow
              ? 'low_pressure'
              : rule.act_type === 'low_pressure_checkin'
                && processed.next_state.relationship_profile.trust_score >= 85
                && processed.next_state.relationship_profile.familiarity_score >= 80
                && processed.next_state.relationship_profile.safety_score >= 80
                && processed.next_state.relationship_profile.attachment_score >= 70
                && processed.next_state.relationship_profile.initiative_habit >= 35
                && processed.next_state.temporal_context.interaction_momentum >= 30
                && reciprocalResponseWindow
                  ? 'low_pressure'
              : rule.act_type === 'retelling_update'
                && pendingRetellingHook !== null
                && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high')
                && processed.next_state.relationship_profile.familiarity_score >= 70
                && processed.next_state.relationship_profile.safety_score >= 70
                && processed.next_state.relationship_profile.attachment_score >= 70
                && processed.next_state.temporal_context.interaction_momentum >= 25
                  ? 'retelling_bright'
                  : rule.act_type === 'retelling_update'
                    && pendingRetellingHook !== null
                    && pendingRetellingHook.source_type === 'ambient_return'
                    && pendingRetellingHook.retelling_pressure === 'low'
                      ? 'retelling_quiet'
                      : undefined,
      buffer_origin:
        rule.act_type === 'repair_acknowledgement'
        && processed.next_state.relationship_profile.trust_score >= 85
        && processed.next_state.relationship_profile.familiarity_score >= 80
        && processed.next_state.relationship_profile.safety_score >= 80
        && processed.next_state.relationship_profile.attachment_score >= 70
        && processed.next_state.relationship_profile.rupture_load < 20
        && (processed.next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
        && processed.next_state.temporal_context.interaction_momentum >= 20
          ? 'repair_depth_momentum'
          : rule.act_type === 'low_pressure_checkin'
            && processed.next_state.relationship_profile.trust_score >= 90
            && processed.next_state.relationship_profile.familiarity_score >= 85
            && processed.next_state.relationship_profile.safety_score >= 85
            && processed.next_state.relationship_profile.attachment_score >= 75
            && processed.next_state.relationship_profile.initiative_habit >= 45
            && processed.next_state.temporal_context.interaction_momentum >= 50
            && reciprocalResponseWindow
              ? 'low_pressure_depth_initiative_momentum'
              : rule.act_type === 'low_pressure_checkin'
                && processed.next_state.relationship_profile.trust_score >= 85
                && processed.next_state.relationship_profile.familiarity_score >= 80
                && processed.next_state.relationship_profile.safety_score >= 80
                && processed.next_state.relationship_profile.attachment_score >= 70
                && processed.next_state.relationship_profile.initiative_habit >= 35
                && processed.next_state.temporal_context.interaction_momentum >= 30
                && reciprocalResponseWindow
                  ? 'low_pressure_depth_initiative_momentum'
              : rule.act_type === 'retelling_update'
                && pendingRetellingHook !== null
                && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high')
                && processed.next_state.relationship_profile.familiarity_score >= 70
                && processed.next_state.relationship_profile.safety_score >= 70
                && processed.next_state.relationship_profile.attachment_score >= 70
                && processed.next_state.temporal_context.interaction_momentum >= 25
                  ? 'retelling_intensity_depth_momentum'
                  : rule.act_type === 'retelling_update'
                    && pendingRetellingHook !== null
                    && pendingRetellingHook.source_type === 'ambient_return'
                    && pendingRetellingHook.retelling_pressure === 'low'
                      ? 'retelling_ambient_lightness'
                      : undefined,
      cooling_guard_kind:
        rule.act_type === 'repair_acknowledgement' && processed.next_state.relationship_profile.trust_score >= 85 && processed.next_state.relationship_profile.familiarity_score >= 80 && processed.next_state.relationship_profile.safety_score >= 80 && processed.next_state.relationship_profile.attachment_score >= 70 && processed.next_state.relationship_profile.rupture_load < 20 && processed.next_state.temporal_context.interaction_momentum < 20 && interpretation.event_interpretation.significance >= 0.3
          ? 'repair'
          : rule.act_type === 'low_pressure_checkin' && processed.next_state.relationship_profile.trust_score >= 85 && processed.next_state.relationship_profile.familiarity_score >= 80 && processed.next_state.relationship_profile.safety_score >= 80 && processed.next_state.relationship_profile.attachment_score >= 70 && processed.next_state.relationship_profile.initiative_habit >= 35 && processed.next_state.temporal_context.interaction_momentum < 30 && interpretation.event_interpretation.significance >= 0.3
            ? 'low_pressure'
            : rule.act_type === 'retelling_update' && pendingRetellingHook !== null && (pendingRetellingHook.source_type === 'primary_encounter_return' || pendingRetellingHook.retelling_pressure === 'high') && processed.next_state.relationship_profile.familiarity_score >= 70 && processed.next_state.relationship_profile.safety_score >= 70 && processed.next_state.relationship_profile.attachment_score >= 70 && processed.next_state.temporal_context.interaction_momentum < 25
              ? 'retelling'
              : undefined,
    },
  };
}

