import type { RuntimeStateStore } from '../behavior/state/store.js';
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
}): Promise<{ plan: ReplyBehaviorPlan; base_state: RuntimeState; behavior_stance: EventInterpretationOutput['behavior_hint']['stance']; rule_id: string; rule_summary: string; decision_basis: { interaction_read: string; signal_repair: number; signal_boundary: number; delta_safety: number; delta_rupture_load: number; state_rupture_load: number } }> {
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

  const rule = resolveActRule({
    state: processed.next_state,
    trigger: input.event.type,
    interpretation,
  });
  const basePlan = planReplyBehavior({
    state: processed.next_state,
    trigger: input.event.type,
    interpretation,
    preResolvedActType: rule.act_type,
  });
  const plan = applyLimitedEntryPlanOverrides(basePlan);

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
    },
  };
}

