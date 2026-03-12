import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import type { ImplementedActType } from '../../behavior/planner/index.js';
import type { RetellingHook } from '../../public-life/retelling-hook.js';
import { buildLimitedDecisionBasis } from '../behavior-kernel-limited-decision-basis.js';

function makeBaseState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-09T10:00:00.000Z',
      last_character_message_at: '2026-03-09T10:20:00.000Z',
      last_state_settled_at: '2026-03-09T10:20:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 28,
    },
    relationship_profile: {
      familiarity_score: 84,
      trust_score: 88,
      attachment_score: 82,
      safety_score: 82,
      initiative_habit: 40,
      rupture_load: 14,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 18,
      inhibition: 82,
      expressivity: 34,
      attachment_need: 68,
      boundary_sensitivity: 62,
      conflict_reactivity: 27,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -10,
      arousal: 40,
      sparse_tags: {
        hurt: 18,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeInterpretation(overrides: Partial<EventInterpretationOutput> = {}): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'steady',
      interaction_read: 'open',
      primary_meaning: 'careful reconnection after strain',
      significance: 0.6,
      ...(overrides.event_interpretation ?? {}),
    },
    signals: {
      warmth: 2,
      engagement: 1,
      repair: 6,
      boundary: 0,
      ...(overrides.signals ?? {}),
    },
    affect_delta_hint: {
      valence: 4,
      arousal: -2,
      tags: {},
      ...(overrides.affect_delta_hint ?? {}),
    },
    relationship_delta_hint: {
      trust: 2,
      safety: 5,
      rupture_load: -2,
      interaction_momentum: 6,
      initiative_habit: 0,
      ...(overrides.relationship_delta_hint ?? {}),
    },
    behavior_hint: {
      stance: 'accept_repair_but_mark_hurt',
      urgency: 40,
      reply_pressure: 'medium',
      delivery_bias: 'short_split',
      await_reply_from_user: false,
      ...(overrides.behavior_hint ?? {}),
    },
  };
}

describe('buildLimitedDecisionBasis', () => {
  it('projects repair user-return windows from pre-state timing', () => {
    const pre = makeBaseState();
    const post = makeBaseState();

    const basis = buildLimitedDecisionBasis({
      pre_state: pre,
      next_state: post,
      trigger: 'user_message',
      event_timestamp: '2026-03-09T10:40:00.000Z',
      interpretation: makeInterpretation(),
      rule_act_type: 'repair_acknowledgement',
      retelling_hook: null,
    });

    expect(basis.user_initiated_repair_return_window).toBe(true);
    expect(basis.reciprocal_response_window).toBe(false);
    expect(basis.warm_repair_buffer).toBe(true);
  });

  it('projects social retelling user-return buffers separately from ambient retelling', () => {
    const pre = makeBaseState();
    const post = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 80,
        safety_score: 78,
        attachment_score: 74,
      },
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 32,
      },
    };

    const hook: RetellingHook = {
      hook_id: 'hook-retelling-social-return',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-social-return',
      source_type: 'social_echo_return',
      event_anchor_summary: 'dispatch completed near the plaza',
      tellable_summary: 'a small exchange stayed with me',
      retelling_pressure: 'medium',
      created_at: '2026-03-09T10:30:00.000Z',
      consumed: false,
    };

    const basis = buildLimitedDecisionBasis({
      pre_state: pre,
      next_state: post,
      trigger: 'user_message',
      event_timestamp: '2026-03-09T10:40:00.000Z',
      interpretation: makeInterpretation({
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 20,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: false,
        },
        relationship_delta_hint: {
          trust: 1,
          safety: 2,
          rupture_load: -1,
          interaction_momentum: 2,
          initiative_habit: 0,
        },
      }),
      rule_act_type: 'retelling_update' satisfies ImplementedActType,
      retelling_hook: hook,
    });

    expect(basis.user_initiated_retelling_return_window).toBe(true);
    expect(basis.social_retelling_return_buffer).toBe(true);
    expect(basis.warm_retelling_return_buffer).toBe(false);
  });

  it('projects relationship-fatigue withdrawal when rupture stays high and momentum has cooled without a boundary spike', () => {
    const pre = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 18,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 52,
        safety_score: 50,
        rupture_load: 34,
      },
    };
    const post = {
      ...pre,
      relationship_profile: {
        ...pre.relationship_profile,
        rupture_load: 40,
      },
      temporal_context: {
        ...pre.temporal_context,
        interaction_momentum: 14,
      },
    };

    const basis = buildLimitedDecisionBasis({
      pre_state: pre,
      next_state: post,
      trigger: 'user_message',
      event_timestamp: '2026-03-09T10:40:00.000Z',
      interpretation: makeInterpretation({
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded return after repeated strain',
          significance: 0.58,
        },
        signals: {
          warmth: -1,
          engagement: -1,
          repair: 0,
          boundary: 2,
        },
        relationship_delta_hint: {
          trust: -1,
          safety: -2,
          rupture_load: 6,
          interaction_momentum: -2,
          initiative_habit: 0,
        },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 18,
          reply_pressure: 'low',
          delivery_bias: 'minimal',
          await_reply_from_user: false,
        },
      }),
      rule_act_type: 'withdrawal_marker',
      retelling_hook: null,
    });

    expect(basis.high_rupture_state).toBe(true);
    expect(basis.high_boundary_pressure).toBe(false);
    expect(basis.relationship_fatigue_withdrawal).toBe(true);
  });

  it('projects cadence deviation, threshold override summary, turn-goal lifecycle, and cognitive modifier audit metadata', () => {
    const pre = makeBaseState();
    const post = {
      ...makeBaseState(),
      threshold_overrides: {
        trigger_initiative: 10,
        trigger_protest: -4,
      },
    };

    const basis = buildLimitedDecisionBasis({
      pre_state: pre,
      next_state: post,
      trigger: 'user_message',
      event_timestamp: '2026-03-09T12:20:00.000Z',
      interpretation: makeInterpretation({
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 18,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
        },
      }),
      rule_act_type: 'low_pressure_checkin',
      retelling_hook: null,
      turn_goal_lifecycle_stage: 'consumed',
      cognitive_modifier_audit: {
        proposed_count: 2,
        accepted_count: 1,
      },
    });

    expect(basis.cadence_gap_hours).toBe(2);
    expect(basis.cadence_deviation_hours).toBe(-2);
    expect(basis.cadence_rhythm_state).toBe('compressed');
    expect(basis.threshold_override_active).toBe(true);
    expect(basis.threshold_override_keys).toEqual(['trigger_initiative', 'trigger_protest']);
    expect(basis.turn_goal_lifecycle_stage).toBe('consumed');
    expect(basis.cognitive_modifier_proposed_count).toBe(2);
    expect(basis.cognitive_modifier_accepted_count).toBe(1);
  });
});
