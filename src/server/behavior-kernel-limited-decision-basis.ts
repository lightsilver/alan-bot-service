import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { ImplementedActType } from '../behavior/planner/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { BehaviorKernelLimitedDecisionBasis } from '../behavior/entry-guard.js';
import type { RetellingHook } from '../public-life/retelling-hook.js';

function isLaterTimestamp(left: string | null, right: string | null): boolean {
  if (!left) return false;
  if (!right) return true;
  return Date.parse(left) > Date.parse(right);
}

function hasCuriousFollowUpIntent(interpretation: EventInterpretationOutput): boolean {
  const meaning = interpretation.event_interpretation.primary_meaning.toLowerCase();
  const tags = interpretation.affect_delta_hint.tags;
  return (
    meaning.includes('question')
    || meaning.includes('curious')
    || meaning.includes('follow-up')
    || meaning.includes('follow up')
    || meaning.includes('wonder')
    || meaning.includes('ask')
    || (tags.curiosity ?? 0) >= 12
  );
}

function resolveCadenceGapHours(preState: RuntimeState, eventTimestamp: string): number | null {
  const eventAt = Date.parse(eventTimestamp);
  if (!Number.isFinite(eventAt)) return null;
  const anchors = [
    preState.temporal_context.last_user_message_at,
    preState.temporal_context.last_character_message_at,
  ]
    .map((value) => value ? Date.parse(value) : Number.NaN)
    .filter((value) => Number.isFinite(value));
  if (anchors.length === 0) return null;
  const latestAnchor = Math.max(...anchors);
  return Number(((eventAt - latestAnchor) / 3_600_000).toFixed(3));
}

function resolveCadenceRhythmState(gapHours: number | null, baselineHours: number): 'compressed' | 'aligned' | 'stretched' | 'unknown' {
  if (gapHours === null || !Number.isFinite(baselineHours) || baselineHours <= 0) {
    return 'unknown';
  }
  const deviation = gapHours - baselineHours;
  if (Math.abs(deviation) <= Math.max(0.5, baselineHours * 0.25)) {
    return 'aligned';
  }
  return deviation < 0 ? 'compressed' : 'stretched';
}

export function buildLimitedDecisionBasis(input: {
  pre_state: RuntimeState;
  next_state: RuntimeState;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
  event_timestamp: string;
  interpretation: EventInterpretationOutput;
  rule_act_type: ImplementedActType;
  retelling_hook: RetellingHook | null;
  turn_goal_lifecycle_stage?: 'none' | 'created' | 'consumed' | 'expired';
  cognitive_modifier_audit?: {
    proposed_count: number;
    accepted_count: number;
  };
}): BehaviorKernelLimitedDecisionBasis {
  const { pre_state, next_state, interpretation, trigger, retelling_hook, rule_act_type } = input;
  const cadenceGapHours = resolveCadenceGapHours(pre_state, input.event_timestamp);
  const cadenceDeviationHours = cadenceGapHours === null
    ? null
    : Number((cadenceGapHours - next_state.temporal_context.cadence_baseline_hours).toFixed(3));
  const cadenceRhythmState = resolveCadenceRhythmState(
    cadenceGapHours,
    next_state.temporal_context.cadence_baseline_hours,
  );

  const reciprocalResponseWindow = pre_state.temporal_context.awaiting_reply_from === 'user'
    && trigger === 'user_message';
  const userInitiatedReturnWindow = pre_state.temporal_context.awaiting_reply_from === 'none'
    && isLaterTimestamp(pre_state.temporal_context.last_character_message_at, pre_state.temporal_context.last_user_message_at)
    && trigger === 'user_message';
  const relationshipReturnWindow = reciprocalResponseWindow || userInitiatedReturnWindow;

  const momentumRepairWindow =
    interpretation.relationship_delta_hint.interaction_momentum >= 6
    && interpretation.relationship_delta_hint.safety >= 4
    && interpretation.relationship_delta_hint.rupture_load < 0;

  const repairRecoveryStage =
    (next_state.relationship_profile.trust_score >= 85
      && interpretation.relationship_delta_hint.safety >= 4
      && interpretation.relationship_delta_hint.rupture_load < 0)
    || momentumRepairWindow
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
        : undefined;

  const highTrustRepairWindow =
    next_state.relationship_profile.trust_score >= 85
    && interpretation.relationship_delta_hint.safety >= 4
    && interpretation.relationship_delta_hint.rupture_load < 0;

  const repairSignificanceGate = interpretation.event_interpretation.significance >= 0.3;

  const repairWindow =
    interpretation.behavior_hint.stance === 'accept_repair_but_mark_hurt'
    || interpretation.event_interpretation.interaction_read === 'delayed_repair'
    || (
      interpretation.relationship_delta_hint.rupture_load <= -2
      && interpretation.relationship_delta_hint.safety >= 4
    )
    || momentumRepairWindow
    || highTrustRepairWindow;

  const highBoundaryPressure =
    interpretation.signals.boundary >= 4
    && interpretation.relationship_delta_hint.safety <= -4;

  const warmRepairBuffer =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.rupture_load < 20
    && (next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
    && next_state.temporal_context.interaction_momentum >= 20
    && repairSignificanceGate
    && next_state.relationship_profile.rupture_load >= 8;

  const userInitiatedRepairReturnWindow =
    pre_state.temporal_context.awaiting_reply_from === 'none'
    && isLaterTimestamp(pre_state.temporal_context.last_character_message_at, pre_state.temporal_context.last_user_message_at)
    && repairSignificanceGate
    && repairWindow;

  const residualHurtGuard =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.rupture_load < 20
    && (next_state.current_emotion_state.sparse_tags.hurt ?? 0) >= 40
    && repairSignificanceGate;

  const repairCooldownGuard =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.rupture_load < 8
    && (next_state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
    && next_state.temporal_context.interaction_momentum >= 20
    && repairSignificanceGate
    && interpretation.relationship_delta_hint.rupture_load >= -2;

  const coolingRepairGuard =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.rupture_load < 20
    && next_state.temporal_context.interaction_momentum < 20
    && repairSignificanceGate;

  const warmLowPressureBuffer =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.initiative_habit >= 35
    && next_state.temporal_context.interaction_momentum >= 30
    && repairSignificanceGate
    && relationshipReturnWindow;

  const settledSoftContactBuffer =
    next_state.relationship_profile.trust_score >= 90
    && next_state.relationship_profile.familiarity_score >= 85
    && next_state.relationship_profile.safety_score >= 85
    && next_state.relationship_profile.attachment_score >= 75
    && next_state.relationship_profile.initiative_habit >= 45
    && next_state.temporal_context.interaction_momentum >= 50
    && repairSignificanceGate
    && relationshipReturnWindow;

  const reciprocityMissingGuard =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.initiative_habit >= 35
    && next_state.temporal_context.interaction_momentum >= 30
    && repairSignificanceGate
    && !relationshipReturnWindow;

  const sustainedMomentumBuffer = next_state.temporal_context.interaction_momentum >= 30;

  const coolingMomentumGuard =
    next_state.relationship_profile.trust_score >= 85
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.relationship_profile.initiative_habit >= 35
    && next_state.temporal_context.interaction_momentum < 30;

  const userInitiatedRetellingReturnWindow = userInitiatedReturnWindow
    && retelling_hook !== null
    && retelling_hook.consumed === false;

  const brightRetellingBuffer = retelling_hook !== null
    && (retelling_hook.source_type === 'primary_encounter_return' || retelling_hook.retelling_pressure === 'high')
    && next_state.relationship_profile.familiarity_score >= 70
    && next_state.relationship_profile.safety_score >= 70
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.temporal_context.interaction_momentum >= 25;

  const settledRetellingBuffer = retelling_hook !== null
    && (retelling_hook.source_type === 'primary_encounter_return' || retelling_hook.retelling_pressure === 'high')
    && next_state.relationship_profile.familiarity_score >= 80
    && next_state.relationship_profile.safety_score >= 80
    && next_state.relationship_profile.attachment_score >= 80
    && next_state.temporal_context.interaction_momentum >= 40;

  const coolingRetellingGuard = retelling_hook !== null
    && (retelling_hook.source_type === 'primary_encounter_return' || retelling_hook.retelling_pressure === 'high')
    && next_state.relationship_profile.familiarity_score >= 70
    && next_state.relationship_profile.safety_score >= 70
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.temporal_context.interaction_momentum < 25;

  const warmRetellingReturnBuffer = userInitiatedRetellingReturnWindow
    && retelling_hook?.source_type === 'ambient_return'
    && retelling_hook?.retelling_pressure === 'low'
    && !brightRetellingBuffer
    && !coolingRetellingGuard;

  const socialRetellingReturnBuffer = userInitiatedRetellingReturnWindow
    && retelling_hook?.source_type === 'social_echo_return'
    && retelling_hook?.retelling_pressure === 'medium'
    && next_state.relationship_profile.familiarity_score >= 72
    && next_state.relationship_profile.safety_score >= 72
    && next_state.relationship_profile.attachment_score >= 70
    && next_state.temporal_context.interaction_momentum >= 20
    && !brightRetellingBuffer
    && !coolingRetellingGuard;

  const quietRetellingBuffer = retelling_hook !== null
    && retelling_hook.source_type === 'ambient_return'
    && retelling_hook.retelling_pressure === 'low'
    && !warmRetellingReturnBuffer;

  const warmthBufferKind =
    rule_act_type === 'repair_acknowledgement' && warmRepairBuffer
      ? 'repair'
      : rule_act_type === 'low_pressure_checkin' && settledSoftContactBuffer
        ? 'low_pressure'
        : rule_act_type === 'low_pressure_checkin' && warmLowPressureBuffer
          ? 'low_pressure'
          : rule_act_type === 'retelling_update' && socialRetellingReturnBuffer
            ? 'retelling_social'
            : rule_act_type === 'retelling_update' && warmRetellingReturnBuffer
              ? 'retelling_return'
              : rule_act_type === 'retelling_update' && brightRetellingBuffer
                ? 'retelling_bright'
                : rule_act_type === 'retelling_update' && retelling_hook?.source_type === 'ambient_return' && retelling_hook.retelling_pressure === 'low'
                  ? 'retelling_quiet'
                  : undefined;

  const bufferOrigin =
    rule_act_type === 'repair_acknowledgement' && warmRepairBuffer
      ? 'repair_depth_momentum'
      : rule_act_type === 'low_pressure_checkin' && settledSoftContactBuffer
        ? 'low_pressure_depth_initiative_momentum'
        : rule_act_type === 'low_pressure_checkin' && warmLowPressureBuffer
          ? 'low_pressure_depth_initiative_momentum'
          : rule_act_type === 'retelling_update' && socialRetellingReturnBuffer
            ? 'retelling_social_user_return'
            : rule_act_type === 'retelling_update' && warmRetellingReturnBuffer
              ? 'retelling_user_return'
              : rule_act_type === 'retelling_update' && brightRetellingBuffer
                ? 'retelling_intensity_depth_momentum'
                : rule_act_type === 'retelling_update' && retelling_hook?.source_type === 'ambient_return' && retelling_hook.retelling_pressure === 'low'
                  ? 'retelling_ambient_lightness'
                  : undefined;

  const coolingGuardKind =
    rule_act_type === 'repair_acknowledgement' && coolingRepairGuard
      ? 'repair'
      : rule_act_type === 'low_pressure_checkin' && coolingMomentumGuard && repairSignificanceGate
        ? 'low_pressure'
        : rule_act_type === 'retelling_update' && coolingRetellingGuard
          ? 'retelling'
          : undefined;

  return {
    interaction_read: interpretation.event_interpretation.interaction_read,
    signal_engagement: interpretation.signals.engagement,
    signal_repair: interpretation.signals.repair,
    signal_boundary: interpretation.signals.boundary,
    cadence_gap_hours: cadenceGapHours,
    cadence_deviation_hours: cadenceDeviationHours,
    cadence_rhythm_state: cadenceRhythmState,
    threshold_override_active: Object.keys(next_state.threshold_overrides).length > 0,
    threshold_override_keys: Object.keys(next_state.threshold_overrides),
    turn_goal_lifecycle_stage: input.turn_goal_lifecycle_stage ?? 'none',
    cognitive_modifier_proposed_count: input.cognitive_modifier_audit?.proposed_count ?? 0,
    cognitive_modifier_accepted_count: input.cognitive_modifier_audit?.accepted_count ?? 0,
    delta_safety: interpretation.relationship_delta_hint.safety,
    delta_rupture_load: interpretation.relationship_delta_hint.rupture_load,
    state_rupture_load: next_state.relationship_profile.rupture_load,
    repair_window: repairWindow,
    high_boundary_pressure: highBoundaryPressure,
    high_rupture_state: next_state.relationship_profile.rupture_load >= 30,
    relationship_fatigue_withdrawal:
      next_state.relationship_profile.rupture_load >= 30
      && next_state.temporal_context.interaction_momentum < 20
      && !highBoundaryPressure,
    high_trust_repair_window: highTrustRepairWindow,
    repair_significance_gate: repairSignificanceGate,
    warm_repair_buffer: warmRepairBuffer,
    user_initiated_repair_return_window: userInitiatedRepairReturnWindow,
    residual_hurt_guard: residualHurtGuard,
    repair_cooldown_guard: repairCooldownGuard,
    cooling_repair_guard: coolingRepairGuard,
    warm_low_pressure_buffer: warmLowPressureBuffer,
    settled_soft_contact_buffer: settledSoftContactBuffer,
    reciprocal_response_window: reciprocalResponseWindow,
    user_initiated_return_window: userInitiatedReturnWindow,
    reciprocity_missing_guard: reciprocityMissingGuard,
    sustained_momentum_buffer: sustainedMomentumBuffer,
    cooling_momentum_guard: coolingMomentumGuard,
    dismissive_signal: interpretation.event_interpretation.interaction_read === 'dismissive_reply',
    retelling_pending: retelling_hook !== null && retelling_hook.consumed === false,
    user_initiated_retelling_return_window: userInitiatedRetellingReturnWindow,
    warm_retelling_return_buffer: warmRetellingReturnBuffer,
    social_retelling_return_buffer: socialRetellingReturnBuffer,
    momentum_repair_window: momentumRepairWindow,
    repair_recovery_stage: repairRecoveryStage,
    bright_retelling_buffer: brightRetellingBuffer,
    settled_retelling_buffer: settledRetellingBuffer,
    cooling_retelling_guard: coolingRetellingGuard,
    quiet_retelling_buffer: quietRetellingBuffer,
    warmth_buffer_kind: warmthBufferKind,
    buffer_origin: bufferOrigin,
    cooling_guard_kind: coolingGuardKind,
    retelling_source_type: retelling_hook?.source_type,
    retelling_pressure: retelling_hook?.retelling_pressure,
    curious_follow_up_intent: hasCuriousFollowUpIntent(interpretation),
    task_confirmation_intent: interpretation.behavior_hint.task_confirmation_intent === true,
    repair_bid_intent: interpretation.behavior_hint.repair_bid_intent === true,
    protest_bid_intent: interpretation.behavior_hint.protest_bid_intent === true,
  };
}
