import type { RuntimeState } from './types.js';

type ThresholdOverrideKey =
  | 'trigger_initiative'
  | 'trigger_protest' // audit-only: computed but no planner act-rule consumer yet
  | 'trigger_repair'
  | 'trigger_closure'; // audit-only: computed but no planner act-rule consumer yet

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function withSparseValue(
  target: Partial<Record<ThresholdOverrideKey, number>>,
  key: ThresholdOverrideKey,
  value: number,
): void {
  const clamped = clamp(value, -30, 30);
  if (clamped !== 0) {
    target[key] = clamped;
  }
}

export function deriveThresholdOverrides(state: RuntimeState): RuntimeState['threshold_overrides'] {
  const next: Partial<Record<ThresholdOverrideKey, number>> = {};
  const anxiety = state.current_emotion_state.sparse_tags.anxiety ?? 0;
  const hurt = state.current_emotion_state.sparse_tags.hurt ?? 0;

  let triggerInitiative = 0;
  if (state.relationship_profile.safety_score <= 40) triggerInitiative += 10;
  if (state.relationship_profile.rupture_load >= 35) triggerInitiative += 10;
  if (state.temporal_context.interaction_momentum <= 20) triggerInitiative += 6;
  if (anxiety >= 30) triggerInitiative += 6;
  if (
    state.relationship_profile.trust_score >= 80
    && state.relationship_profile.safety_score >= 75
    && state.temporal_context.interaction_momentum >= 60
  ) {
    triggerInitiative -= 10;
  }
  withSparseValue(next, 'trigger_initiative', triggerInitiative);

  let triggerProtest = 0;
  if (state.relationship_profile.rupture_load >= 25) triggerProtest -= 6;
  if (hurt >= 25) triggerProtest -= 4;
  if (state.relationship_profile.trust_score >= 80 && state.relationship_profile.safety_score >= 80) {
    triggerProtest += 4;
  }
  // High attachment_need characters protest sooner; low attachment_need characters are stoic
  if (state.personality_profile.attachment_need >= 70) triggerProtest -= 4;
  if (state.personality_profile.attachment_need <= 30) triggerProtest += 4;
  // High conflict_reactivity characters escalate faster into protest
  if (state.personality_profile.conflict_reactivity >= 70) triggerProtest -= 6;
  if (state.personality_profile.conflict_reactivity <= 30) triggerProtest += 6;
  withSparseValue(next, 'trigger_protest', triggerProtest);

  let triggerRepair = 0;
  if (state.relationship_profile.trust_score >= 80 && state.relationship_profile.safety_score >= 70) {
    triggerRepair -= 6;
  }
  if (state.relationship_profile.rupture_load >= 40 && state.relationship_profile.safety_score < 40) {
    triggerRepair += 6;
  }
  withSparseValue(next, 'trigger_repair', triggerRepair);

  let triggerClosure = 0;
  if (state.temporal_context.interaction_momentum <= 20 && state.relationship_profile.safety_score < 50) {
    triggerClosure -= 6;
  }
  if (state.relationship_profile.trust_score >= 80 && state.temporal_context.interaction_momentum >= 60) {
    triggerClosure += 4;
  }
  // High conflict_reactivity characters cycle through faster (accept closure sooner)
  if (state.personality_profile.conflict_reactivity >= 70) triggerClosure += 4;
  // Low conflict_reactivity characters simmer — they resist closure
  if (state.personality_profile.conflict_reactivity <= 30) triggerClosure -= 4;
  withSparseValue(next, 'trigger_closure', triggerClosure);

  return next;
}

export function refreshThresholdOverrides(
  state: RuntimeState,
): {
  next_state: RuntimeState;
  debug: {
    keys: string[];
  };
} {
  const next = structuredClone(state);
  next.threshold_overrides = deriveThresholdOverrides(state);
  return {
    next_state: next,
    debug: {
      keys: Object.keys(next.threshold_overrides),
    },
  };
}
