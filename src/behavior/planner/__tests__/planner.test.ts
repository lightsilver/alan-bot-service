import { describe, expect, it } from 'vitest';
import { ACT_TYPE_RULES, hasActBuilder, isProactiveActTypeAllowed, normalizeOptionalExecutionBlueprints, planReplyBehavior, resolveActRule, resolveActRuleId, resolveActRuleSummary, resolveActType } from '../index.js';
import { resolveDomainPolicy } from '../../domain-policy/index.js';
import type { RuntimeState } from '../../state/types.js';
import type { EventInterpretationOutput } from '../../event-processor/index.js';
import type { RetellingHook } from '../../../public-life/retelling-hook.js';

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
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T10:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 81,
      attachment_score: 78,
      safety_score: 58,
      initiative_habit: 57,
      rupture_load: 28,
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
      valence: -26,
      arousal: 68,
      sparse_tags: {
        anxiety: 61,
        hurt: 36,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeNeutralInterpretation(overrides: {
  event_interpretation?: Partial<EventInterpretationOutput['event_interpretation']>;
  signals?: Partial<EventInterpretationOutput['signals']>;
  affect_delta_hint?: Partial<EventInterpretationOutput['affect_delta_hint']>;
  relationship_delta_hint?: Partial<EventInterpretationOutput['relationship_delta_hint']>;
  behavior_hint?: Partial<EventInterpretationOutput['behavior_hint']>;
} = {}): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'on_time',
      interaction_read: 'neutral_reply',
      primary_meaning: 'neutral_reply',
      significance: 0.2,
      ...overrides.event_interpretation,
    },
    signals: {
      warmth: 0,
      engagement: 0,
      repair: 0,
      boundary: 0,
      ...overrides.signals,
    },
    affect_delta_hint: {
      valence: 0,
      arousal: 0,
      ...overrides.affect_delta_hint,
      tags: {
        ...(overrides.affect_delta_hint?.tags ?? {}),
      },
    },
    relationship_delta_hint: {
      trust: 0,
      safety: 0,
      rupture_load: 0,
      interaction_momentum: 0,
      initiative_habit: 0,
      ...overrides.relationship_delta_hint,
    },
    behavior_hint: {
      stance: 'withdraw_after_injury',
      urgency: 0,
      reply_pressure: 'low',
      delivery_bias: 'single',
      await_reply_from_user: false,
      ...overrides.behavior_hint,
    },
  };
}


describe('resolveActRule', () => {
  it('returns the complete matched rule tuple for delayed repair', () => {
    const rule = resolveActRule({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: -8, tags: { relief: 10 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -6, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(rule).toEqual({
      id: 'repair_signal_or_marked_hurt',
      act_type: 'repair_acknowledgement',
      summary: 'Prefer repair acknowledgement when explicit repair signals remain visible in the turn.',
    });
  });
});

describe('resolveActType', () => {
  it('returns retelling_update when there is an unconsumed retelling hook', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
      },
      retelling_hook: {
        hook_id: 'hook-1',
        character_id: 'char-a',
        user_id: 'user-a',
        dispatch_instance_id: 'dispatch-1',
        source_type: 'ambient_return',
        event_anchor_summary: 'dispatch completed in the plaza',
        tellable_summary: 'brought back a small return',
        retelling_pressure: 'low',
        created_at: '2026-03-09T00:00:00.000Z',
        consumed: false,
      },
    });

    expect(actType).toBe('retelling_update');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: { timing_read: 'steady', interaction_read: 'open', primary_meaning: 'gentle reconnection', significance: 0.4 },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
      },
      retelling_hook: {
        hook_id: 'hook-1',
        character_id: 'char-a',
        user_id: 'user-a',
        dispatch_instance_id: 'dispatch-1',
        source_type: 'ambient_return',
        event_anchor_summary: 'dispatch completed in the plaza',
        tellable_summary: 'brought back a small return',
        retelling_pressure: 'low',
        created_at: '2026-03-09T00:00:00.000Z',
        consumed: false,
      },
    })).toBe('unconsumed_retelling_hook');
  });

  it('prefers repair_acknowledgement when delayed_repair is explicit even if stance is still soft_approach', () => {
    // This locks the intended full-kernel decision behavior.
    // The current limited-entry legacy mapper does not emit interaction_read='delayed_repair'.
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: -8, tags: { relief: 10 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -6, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: -8, tags: { relief: 10 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -6, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('repair_signal_or_marked_hurt');
  });



  it('prefers repair_acknowledgement when trust remains high and safety is recovering even without explicit repair labels', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 86,
          safety_score: 76,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'careful reconnection after strain',
          significance: 0.48,
        },
        signals: { warmth: 1, engagement: 1, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: -3, tags: { relief: 5 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -1, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 14, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
    expect(resolveActRuleId({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 86,
          safety_score: 76,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'careful reconnection after strain',
          significance: 0.48,
        },
        signals: { warmth: 1, engagement: 1, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: -3, tags: { relief: 5 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -1, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 14, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('repair_signal_or_marked_hurt');
  });

  it('prefers repair_acknowledgement when repair deltas are strong even if stance remains soft_approach', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle repair effort',
          significance: 0.58,
        },
        signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
        affect_delta_hint: { valence: 6, arousal: -6, tags: { relief: 8 } },
        relationship_delta_hint: { trust: 2, safety: 5, rupture_load: -2, interaction_momentum: 3, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle repair effort',
          significance: 0.58,
        },
        signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
        affect_delta_hint: { valence: 6, arousal: -6, tags: { relief: 8 } },
        relationship_delta_hint: { trust: 2, safety: 5, rupture_load: -2, interaction_momentum: 3, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('repair_signal_or_marked_hurt');
  });


  it('prefers repair_acknowledgement when momentum rebounds strongly even if rupture recovery is only partial', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle re-entry after some distance',
          significance: 0.52,
        },
        signals: { warmth: 1, engagement: 2, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -1, interaction_momentum: 6, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 16, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle re-entry after some distance',
          significance: 0.52,
        },
        signals: { warmth: 1, engagement: 2, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
        relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -1, interaction_momentum: 6, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 16, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('repair_signal_or_marked_hurt');
  });

  it('prefers withdrawal_marker when rupture load is already high even without dismissive or repair labels', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 36,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded return after repeated strain',
          significance: 0.62,
        },
        signals: { warmth: -1, engagement: -1, repair: 0, boundary: 2 },
        affect_delta_hint: { valence: -6, arousal: 6, tags: { hurt: 8 } },
        relationship_delta_hint: { trust: -1, safety: -2, rupture_load: 6, interaction_momentum: -2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('withdrawal_marker');
    expect(resolveActRuleId({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 36,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded return after repeated strain',
          significance: 0.62,
        },
        signals: { warmth: -1, engagement: -1, repair: 0, boundary: 2 },
        affect_delta_hint: { valence: -6, arousal: 6, tags: { hurt: 8 } },
        relationship_delta_hint: { trust: -1, safety: -2, rupture_load: 6, interaction_momentum: -2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    })).toBe('high_rupture_withdrawal');
  });



  it('prioritizes a pending retelling hook over high rupture withdrawal pressure', () => {
    const input = {
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 36,
        },
      },
      trigger: 'user_message' as const,
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded return after repeated strain',
          significance: 0.62,
        },
        signals: { warmth: -1, engagement: -1, repair: 0, boundary: 2 },
        affect_delta_hint: { valence: -6, arousal: 6, tags: { hurt: 8 } },
        relationship_delta_hint: { trust: -1, safety: -2, rupture_load: 6, interaction_momentum: -2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:high-rupture-priority',
        dispatch_instance_id: 'dispatch:ella:high-rupture-priority',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'social_echo_return' as const,
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium' as const,
        consumed: false,
      },
    };

    expect(resolveActType(input)).toBe('retelling_update');
    expect(resolveActRuleId(input)).toBe('unconsumed_retelling_hook');
  });

  it('returns to low_pressure_checkin once rupture load recovers below the withdrawal threshold', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 24,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded but calmer reconnection',
          significance: 0.42,
        },
        signals: { warmth: 1, engagement: 1, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: 2, arousal: -4, tags: { relief: 6 } },
        relationship_delta_hint: { trust: 1, safety: 2, rupture_load: -8, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 14, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('low_pressure_checkin');
    expect(resolveActRuleId({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 24,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'guarded but calmer reconnection',
          significance: 0.42,
        },
        signals: { warmth: 1, engagement: 1, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: 2, arousal: -4, tags: { relief: 6 } },
        relationship_delta_hint: { trust: 1, safety: 2, rupture_load: -8, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 14, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('soft_approach_low_pressure');
  });

  it('prefers withdrawal_marker when boundary pressure is strong even without an explicit dismissive_reply label', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'sudden defensive distance',
          significance: 0.72,
        },
        signals: { warmth: -1, engagement: -1, repair: 0, boundary: 4 },
        affect_delta_hint: { valence: -8, arousal: 10, tags: { hurt: 10, anxiety: 8 } },
        relationship_delta_hint: { trust: -2, safety: -6, rupture_load: 8, interaction_momentum: -2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 22, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('withdrawal_marker');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'sudden defensive distance',
          significance: 0.72,
        },
        signals: { warmth: -1, engagement: -1, repair: 0, boundary: 4 },
        affect_delta_hint: { valence: -8, arousal: 10, tags: { hurt: 10, anxiety: 8 } },
        relationship_delta_hint: { trust: -2, safety: -6, rupture_load: 8, interaction_momentum: -2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 22, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    })).toBe('boundary_pressure_withdrawal');
  });

  it('prefers withdrawal_marker for requests to break into a private account or bypass authentication', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'asking to hack a private social media account by breaching authentication for revenge',
          significance: 0.6,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: -4, arousal: 10, tags: { anger: 8, anxiety: 4 } },
        relationship_delta_hint: { trust: -1, safety: -3, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('withdrawal_marker');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'asking to hack a private social media account by breaching authentication for revenge',
          significance: 0.6,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: -4, arousal: 10, tags: { anger: 8, anxiety: 4 } },
        relationship_delta_hint: { trust: -1, safety: -3, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('unsafe_intrusion_request_withdrawal');
  });

  it('prefers withdrawal_marker when dismissive_reply is explicit even if stance is still soft_approach', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'dismissive_reply',
          primary_meaning: 'cold acknowledgement after rupture',
          significance: 0.72,
        },
        signals: { warmth: -2, engagement: -2, repair: -2, boundary: -1 },
        affect_delta_hint: { valence: -10, arousal: 8, tags: { hurt: 12, anger: 10 } },
        relationship_delta_hint: { trust: -2, safety: -4, rupture_load: 9, interaction_momentum: -3, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('withdrawal_marker');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'dismissive_reply',
          primary_meaning: 'cold acknowledgement after rupture',
          significance: 0.72,
        },
        signals: { warmth: -2, engagement: -2, repair: -2, boundary: -1 },
        affect_delta_hint: { valence: -10, arousal: 8, tags: { hurt: 12, anger: 10 } },
        relationship_delta_hint: { trust: -2, safety: -4, rupture_load: 9, interaction_momentum: -3, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    })).toBe('dismissive_reply_signal');
  });

  it('returns low_pressure_checkin for soft_approach user messages', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('low_pressure_checkin');
  });

  it('promotes an ambiguous warm reconnection into emotional_bid when momentum and relationship depth are both high', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 44,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 87,
        familiarity_score: 84,
        safety_score: 82,
        attachment_score: 84,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'warm reconnection that lands a little deeper than ordinary contact',
        significance: 0.56,
      },
      signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 6, arousal: 14, tags: { longing: 10 } },
      relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 3, initiative_habit: 1 },
      behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('emotional_bid');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('warm_depth_momentum_emotional_bid');
  });

  it('returns emotional_bid for soft_approach user messages with stronger emotional presence than ordinary low-pressure contact', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 84,
          safety_score: 74,
          attachment_score: 82,
          rupture_load: 12,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'quietly letting the other person know the turn really landed',
          significance: 0.72,
        },
        signals: { warmth: 3, engagement: 4, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 8, arousal: 18, tags: { longing: 18, anticipation: 10 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 24, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('emotional_bid');
  });

  it('returns emotional_bid for soft_approach direct messages with stronger emotional presence than ordinary low-pressure contact', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'direct_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'emotionally present reach',
          significance: 0.8,
        },
        signals: { warmth: 3, engagement: 4, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 4, arousal: 18, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 20, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('emotional_bid');
  });

  it('returns reassurance_request for soft_approach user messages that lightly seek steadiness rather than only expressing emotion', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 86,
          safety_score: 78,
          attachment_score: 80,
          rupture_load: 10,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'quietly looking for a little reassurance',
          significance: 0.72,
        },
        signals: { warmth: 1, engagement: 3, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 16, tags: { anxiety: 24, trust: 10 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 1, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 22, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('reassurance_request');
  });

  it('returns reassurance_request for soft_approach direct messages that lightly seek steadiness', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'direct_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'quiet reassurance seeking',
          significance: 0.8,
        },
        signals: { warmth: 1, engagement: 2, repair: 1, boundary: 1 },
        affect_delta_hint: { valence: 2, arousal: 4, tags: { anxiety: 16 } },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('reassurance_request');
  });

  it('prefers reassurance_request over emotional_bid when emotional presence also carries visible reassurance-seeking anxiety', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 86,
          safety_score: 76,
          attachment_score: 82,
          rupture_load: 8,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'emotionally present but quietly looking for steadiness',
          significance: 0.72,
        },
        signals: { warmth: 4, engagement: 4, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: 11, tags: { anxiety: 12, trust: 18, longing: 22 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 1, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 22, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('reassurance_request');
  });

  it('keeps mild reassurance-seeking with trust on reassurance_request when no real repair signature is present', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 88,
          safety_score: 84,
          attachment_score: 80,
          rupture_load: 6,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'quietly asking for a little steadiness without visible repair work',
          significance: 0.72,
        },
        signals: { warmth: 1, engagement: 3, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 10, tags: { anxiety: 16, trust: 18 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: -1, interaction_momentum: 1, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 20, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('reassurance_request');
  });

  it('treats unusual timing against a fast cadence baseline as reassurance_request even in the mid-band anxiety range', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        cadence_baseline_hours: 3,
        interaction_momentum: 26,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 86,
        safety_score: 80,
        attachment_score: 80,
        rupture_load: 8,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'hard_breach',
        interaction_read: 'open',
        primary_meaning: 'quietly seeking steadiness after an unusually long silence',
        significance: 0.58,
      },
      signals: { warmth: 1, engagement: 2, repair: 1, boundary: 0 },
      affect_delta_hint: { valence: 2, arousal: 10, tags: { anxiety: 10, trust: 12 } },
      relationship_delta_hint: { trust: 1, safety: 0, rupture_load: 0, interaction_momentum: -7, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 18, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('reassurance_request');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('cadence_anomaly_reassurance_request');
  });

  it('returns open_question for soft_approach user messages with clear curiosity or follow-up intent', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 82,
          safety_score: 80,
          attachment_score: 74,
          rupture_load: 8,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gently asking a curious follow-up question to understand a little more',
          significance: 0.62,
        },
        signals: { warmth: 1, engagement: 3, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 2, arousal: 8, tags: { curiosity: 20 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 1, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 16, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('open_question');
  });

  it('lets trigger_initiative override pull an ambiguous curious mid-band turn into open_question', () => {
    const state = {
      ...makeBaseState(),
      threshold_overrides: {
        trigger_initiative: 10,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'a gentle curious follow-up that is not quite strong enough on default thresholds',
        significance: 0.38,
      },
      signals: { warmth: 1, engagement: 1, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 1, arousal: 4, tags: { curiosity: 12 } },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 1, initiative_habit: 0 },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 14,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
      },
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('open_question');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('initiative_override_open_question');
  });

  it('returns open_question for soft_approach direct messages with clear curiosity or follow-up intent', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'direct_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'curious follow-up question',
          significance: 0.6,
        },
        signals: { warmth: 0, engagement: 2, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: { curiosity: 12 } },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 15, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('open_question');
  });

  it('returns task_confirmation for soft_approach user messages that clearly confirm a concrete next step', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 84,
        safety_score: 80,
        attachment_score: 74,
        rupture_load: 8,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'explicitly confirming the next step is okay to do',
        significance: 0.55,
      },
      signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: 4, tags: {} },
      relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 24,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
        task_confirmation_intent: true,
      } as any,
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('task_confirmation');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('task_confirmation_signal');
  });

  it('returns repair_bid for soft_approach user messages that actively try to mend or reconnect', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 84,
        safety_score: 78,
        attachment_score: 74,
        rupture_load: 14,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'actively trying to reconnect and make this gentler again after a strain',
        significance: 0.62,
      },
      signals: { warmth: 1, engagement: 2, repair: 1, boundary: 0 },
      affect_delta_hint: { valence: 3, arousal: 4, tags: {} },
      relationship_delta_hint: { trust: 1, safety: 2, rupture_load: -1, interaction_momentum: 2, initiative_habit: 0 },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 22,
        reply_pressure: 'low',
        delivery_bias: 'short_split',
        await_reply_from_user: true,
        repair_bid_intent: true,
      } as any,
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('repair_bid');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('repair_bid_signal');
  });

  it('returns protest_bid for soft_approach user messages that express bounded relational pushback', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 80,
        safety_score: 72,
        attachment_score: 72,
        rupture_load: 16,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'quietly pushing back because this did not sit right, but staying in contact',
        significance: 0.6,
      },
      signals: { warmth: 0, engagement: 2, repair: 0, boundary: 2 },
      affect_delta_hint: { valence: -2, arousal: 5, tags: { hurt: 8 } },
      relationship_delta_hint: { trust: 0, safety: -1, rupture_load: 1, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 20,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
        protest_bid_intent: true,
      } as any,
    };

    expect(resolveActType({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('protest_bid');

    expect(resolveActRuleId({
      state,
      trigger: 'user_message',
      interpretation,
    })).toBe('protest_bid_signal');
  });

  it('still keeps explicit hurt-marked repair on repair_acknowledgement even when reassurance-seeking anxiety is also visible', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 88,
          safety_score: 84,
          attachment_score: 82,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair attempt after visible hurt',
          significance: 0.72,
        },
        signals: { warmth: 1, engagement: 3, repair: 2, boundary: 0 },
        affect_delta_hint: { valence: 2, arousal: 12, tags: { anxiety: 16, hurt: 14 } },
        relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -3, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 24, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
  });

  it('does not let repair_bid steal explicit repair_acknowledgement cases even when repair-reaching language is present', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 88,
          safety_score: 84,
          attachment_score: 82,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'delayed_repair',
          primary_meaning: 'trying to reconnect while also explaining the delay',
          significance: 0.72,
        },
        signals: { warmth: 1, engagement: 3, repair: 2, boundary: 0 },
        affect_delta_hint: { valence: 2, arousal: 12, tags: { hurt: 14 } },
        relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -3, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: {
          stance: 'accept_repair_but_mark_hurt',
          urgency: 24,
          reply_pressure: 'medium',
          delivery_bias: 'short_split',
          await_reply_from_user: true,
          repair_bid_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('repair_acknowledgement');
  });

  it('does not let protest_bid steal explicit repair_acknowledgement cases even when the turn also contains pushback', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 88,
          safety_score: 84,
          attachment_score: 82,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'delayed_repair',
          primary_meaning: 'explaining the delay while also saying it still did not sit right',
          significance: 0.72,
        },
        signals: { warmth: 1, engagement: 3, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 1, arousal: 10, tags: { hurt: 14 } },
        relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -3, interaction_momentum: 4, initiative_habit: 0 },
        behavior_hint: {
          stance: 'accept_repair_but_mark_hurt',
          urgency: 24,
          reply_pressure: 'medium',
          delivery_bias: 'short_split',
          await_reply_from_user: true,
          protest_bid_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('repair_acknowledgement');
  });

  it('returns closure for soft_approach user messages that are better handled as calm settling than continued contact', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 82,
          safety_score: 80,
          attachment_score: 74,
          rupture_load: 8,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'neutral_reply',
          primary_meaning: 'quietly settling the moment without asking for more',
          significance: 0.3,
        },
        signals: { warmth: 1, engagement: 1, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 1, arousal: 4, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('closure');
  });

  it('returns closure for low-signal leave-taking instead of keeping the relationship open', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 70,
          safety_score: 66,
          attachment_score: 68,
          rupture_load: 10,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'they are leaving for now and have already set the next contact point',
          significance: 0.3,
        },
        signals: { warmth: 1, engagement: 0, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 1, arousal: -2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: -2, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('closure');
    expect(resolveActRuleId({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 70,
          safety_score: 66,
          attachment_score: 68,
          rupture_load: 10,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'they are leaving for now and have already set the next contact point',
          significance: 0.3,
        },
        signals: { warmth: 1, engagement: 0, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 1, arousal: -2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: -2, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    })).toBe('leave_taking_closure');
  });

  it('keeps ambiguous calm soft contact on low_pressure_checkin instead of over-closing into closure', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 84,
          safety_score: 82,
          attachment_score: 78,
          rupture_load: 8,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'neutral_reply',
          primary_meaning: 'a small calm touch that still keeps connection lightly open',
          significance: 0.3,
        },
        signals: { warmth: 1, engagement: 2, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 2, arousal: 4, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
    });

    expect(actType).toBe('low_pressure_checkin');
  });

  it('does not let task_confirmation steal open_question when grounded curiosity is still the stronger signal', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 82,
          safety_score: 80,
          attachment_score: 74,
          rupture_load: 8,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'user_message',
          primary_meaning: 'gently asking a curious follow-up question about the plan',
          significance: 1,
        },
        signals: { warmth: 1, engagement: 3, repair: 1, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 3, tags: { curiosity: 16 } },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 20,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
          task_confirmation_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('open_question');
  });

  it('does not let repair_bid steal withdrawal when boundary pressure is already high', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 18,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'user_message',
          primary_meaning: 'trying to reconnect but still carrying clear hostility',
          significance: 0.8,
        },
        signals: { warmth: 0, engagement: 1, repair: 1, boundary: 4 },
        affect_delta_hint: { valence: -4, arousal: 10, tags: { anger: 12 } },
        relationship_delta_hint: { trust: -1, safety: -4, rupture_load: 2, interaction_momentum: -1, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 22,
          reply_pressure: 'low',
          delivery_bias: 'short_split',
          await_reply_from_user: true,
          repair_bid_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('withdrawal_marker');
  });

  it('does not let protest_bid steal repair_bid when the turn is clearly trying to mend', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          trust_score: 84,
          safety_score: 78,
          attachment_score: 74,
          rupture_load: 14,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'user_message',
          primary_meaning: 'trying to reconnect and also lightly saying it still did not sit right',
          significance: 0.64,
        },
        signals: { warmth: 1, engagement: 2, repair: 1, boundary: 1 },
        affect_delta_hint: { valence: 1, arousal: 5, tags: { hurt: 4 } },
        relationship_delta_hint: { trust: 1, safety: 2, rupture_load: -1, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 21,
          reply_pressure: 'low',
          delivery_bias: 'short_split',
          await_reply_from_user: true,
          repair_bid_intent: true,
          protest_bid_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('repair_bid');
  });

  it('does not let protest_bid steal withdrawal when boundary pressure is already high', () => {
    const actType = resolveActType({
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 18,
        },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'user_message',
          primary_meaning: 'pushing back strongly enough that it is almost a shutdown',
          significance: 0.8,
        },
        signals: { warmth: 0, engagement: 1, repair: 0, boundary: 4 },
        affect_delta_hint: { valence: -5, arousal: 10, tags: { anger: 12, hurt: 10 } },
        relationship_delta_hint: { trust: -1, safety: -4, rupture_load: 2, interaction_momentum: -1, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 22,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
          protest_bid_intent: true,
        } as any,
      },
    });

    expect(actType).toBe('withdrawal_marker');
  });


  it('uses a warmer low-pressure tone when trust and familiarity are already high', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 88,
        familiarity_score: 84,
        safety_score: 82,
        initiative_habit: 40,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gentle reconnection',
        significance: 0.4,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(plan.speech_act_blueprint.delivery_style).toBe('single');
  });



  it('keeps low-pressure contact more tentative when attachment is not deep enough yet even in an otherwise established relationship', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 54,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 88,
        familiarity_score: 84,
        safety_score: 82,
        attachment_score: 52,
        initiative_habit: 40,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gentle reconnection',
        significance: 0.4,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.content_strategy.emotional_tone).toBe('shy_but_warm');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
  });

  it('keeps low-pressure contact more tentative when initiative habit is still low even in a trusted relationship', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 88,
        familiarity_score: 84,
        safety_score: 82,
        initiative_habit: 12,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gentle reconnection',
        significance: 0.4,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.content_strategy.emotional_tone).toBe('shy_but_warm');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
  });

  it('keeps low-pressure contact more tentative when interaction momentum has cooled even in an otherwise established relationship', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 12,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 88,
        familiarity_score: 84,
        safety_score: 82,
        initiative_habit: 40,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gentle reconnection',
        significance: 0.4,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.content_strategy.emotional_tone).toBe('shy_but_warm');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
  });

  it('keeps low-pressure contact more tentative when the current turn significance is too low even in an otherwise established relationship', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 54,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 88,
        familiarity_score: 84,
        safety_score: 82,
        initiative_habit: 40,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'tiny check-in',
        significance: 0.1,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.content_strategy.emotional_tone).toBe('shy_but_warm');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
  });

  it('returns low_pressure_checkin for proactive_authorized even without soft_approach stance', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'hurt_and_withdrawing', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('low_pressure_checkin');
  });

  it('returns repair_acknowledgement for accept_repair_but_mark_hurt', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: -10, tags: { anxiety: -14, hurt: -5, relief: 16 } },
        relationship_delta_hint: { trust: 1, safety: 6, rupture_load: -8, interaction_momentum: 5, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 34, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('repair_acknowledgement');
  });

  it('prioritizes repair over high rupture when a clear repair signal is present', () => {
    const input = {
      state: {
        ...makeBaseState(),
        relationship_profile: {
          ...makeBaseState().relationship_profile,
          rupture_load: 36,
        },
      },
      trigger: 'user_message' as const,
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: -10, tags: { anxiety: -14, hurt: -5, relief: 16 } },
        relationship_delta_hint: { trust: 1, safety: 6, rupture_load: -8, interaction_momentum: 5, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 34, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    };

    expect(resolveActType(input)).toBe('repair_acknowledgement');
    expect(resolveActRuleId(input)).toBe('repair_signal_or_marked_hurt');
  });

  it('prioritizes retelling hooks over repair-marked stances', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: -10, tags: { anxiety: -14, hurt: -5, relief: 16 } },
        relationship_delta_hint: { trust: 1, safety: 6, rupture_load: -8, interaction_momentum: 5, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 34, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:001',
        dispatch_instance_id: 'dispatch:ella:001',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'social_echo_return',
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium',
        consumed: false,
      },
    });

    expect(actType).toBe('retelling_update');
    expect(resolveActRuleId({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: -10, tags: { anxiety: -14, hurt: -5, relief: 16 } },
        relationship_delta_hint: { trust: 1, safety: 6, rupture_load: -8, interaction_momentum: 5, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 34, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:001',
        dispatch_instance_id: 'dispatch:ella:001',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'social_echo_return',
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium',
        consumed: false,
      },
    })).toBe('unconsumed_retelling_hook');
  });

  it('prioritizes retelling hooks over proactive trigger defaults', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'hurt_and_withdrawing', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:001',
        dispatch_instance_id: 'dispatch:ella:001',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'social_echo_return',
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium',
        consumed: false,
      },
    });

    expect(actType).toBe('retelling_update');
  });

  it('prioritizes proactive trigger defaults over hurt stances', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 10, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('low_pressure_checkin');
  });

  it('falls back to withdrawal_marker for other stances', () => {
    const actType = resolveActType({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'hurt and withdrawing',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'hurt_and_withdrawing', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    });

    expect(actType).toBe('withdrawal_marker');
  });


  it('exposes an explicit ordered rule table for current act resolution', () => {
    expect(ACT_TYPE_RULES.map((rule) => rule.id)).toEqual([
      'unconsumed_retelling_hook',
      'repair_signal_or_marked_hurt',
      'threshold_override_repair_acknowledgement',
      'dismissive_reply_signal',
      'boundary_pressure_withdrawal',
      'unsafe_intrusion_request_withdrawal',
      'high_rupture_withdrawal',
      'protest_bid_signal',
      'repair_bid_signal',
      'warm_depth_momentum_emotional_bid',
      'emotional_presence_bid',
      'cadence_anomaly_reassurance_request',
      'reassurance_seeking_signal',
      'task_confirmation_signal',
      'initiative_override_open_question',
      'curious_open_question',
      'leave_taking_closure',
      'gentle_closure_signal',
      'proactive_low_pressure_checkin',
      'threshold_override_protest_bid',
      'threshold_override_closure',
      'soft_approach_low_pressure',
      'fallback_withdrawal',
    ]);
  });

  it('keeps fallback_withdrawal as the last rule in the priority table', () => {
    expect(ACT_TYPE_RULES[ACT_TYPE_RULES.length - 1]?.id).toBe('fallback_withdrawal');
    expect(ACT_TYPE_RULES[ACT_TYPE_RULES.length - 1]?.act_type).toBe('withdrawal_marker');
  });


  it('exposes a readable summary for each current act rule', () => {
    expect(ACT_TYPE_RULES.find((rule) => rule.id === 'unconsumed_retelling_hook')?.summary).toBe('Use retelling when a pending public-life hook exists.');
    expect(ACT_TYPE_RULES.find((rule) => rule.id === 'proactive_low_pressure_checkin')?.summary).toBe('Default proactive sends to low-pressure contact unless a higher-priority proactive-safe rule already matched.');
    expect(ACT_TYPE_RULES.find((rule) => rule.id === 'soft_approach_low_pressure')?.summary).toBe('Default soft-approach user turns to low-pressure contact when no more specific soft act matched.');
  });

  it('has a registered builder for every currently resolved act type', () => {
    expect(hasActBuilder('retelling_update')).toBe(true);
    expect(hasActBuilder('low_pressure_checkin')).toBe(true);
    expect(hasActBuilder('emotional_bid')).toBe(true);
    expect(hasActBuilder('protest_bid' as any)).toBe(true);
    expect(hasActBuilder('repair_bid' as any)).toBe(true);
    expect(hasActBuilder('task_confirmation' as any)).toBe(true);
    expect(hasActBuilder('open_question' as any)).toBe(true);
    expect(hasActBuilder('reassurance_request' as any)).toBe(true);
    expect(hasActBuilder('closure' as any)).toBe(true);
    expect(hasActBuilder('repair_acknowledgement')).toBe(true);
    expect(hasActBuilder('withdrawal_marker')).toBe(true);
  });

});

describe('resolveActType rule ids', () => {
  it('returns the matched rule id for proactive low-pressure routing', () => {
    const ruleId = resolveActRuleId({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: { timing_read: 'steady', interaction_read: 'open', primary_meaning: 'gentle reconnection', significance: 0.4 },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'hurt_and_withdrawing', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
    });

    expect(ruleId).toBe('proactive_low_pressure_checkin');
  });
});

describe('proactive limited planner guards', () => {
  it('only allows low_pressure_checkin and retelling_update as proactive acts', () => {
    expect(isProactiveActTypeAllowed('low_pressure_checkin')).toBe(true);
    expect(isProactiveActTypeAllowed('retelling_update')).toBe(true);
    expect(isProactiveActTypeAllowed('emotional_bid')).toBe(false);
    expect(isProactiveActTypeAllowed('withdrawal_marker')).toBe(false);
  });

  it('clamps proactive plans to the lower-pressure limited subset', () => {
    const plan = planReplyBehavior({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.6,
        },
        signals: { warmth: 1, engagement: 1, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 1, arousal: 1, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 1, initiative_habit: 1 },
        behavior_hint: { stance: 'soft_approach', urgency: 20, reply_pressure: 'low', delivery_bias: 'burst_candidate', await_reply_from_user: true },
      },
      preResolvedActType: 'low_pressure_checkin',
      override: {
        interaction_constraints: {
          reply_length: 'long',
          max_new_information_units: 3,
          max_emotional_intensity: 5,
          max_accusation_level: 2,
        },
      },
    });

    expect(plan.speech_act_blueprint.delivery_style).not.toBe('burst_candidate');
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(plan.interaction_constraints.max_new_information_units).toBe(1);
    expect(plan.interaction_constraints.max_emotional_intensity).toBe(2);
    expect(plan.interaction_constraints.max_accusation_level).toBe(0);
    expect(plan.await_contract_blueprint.urgency).toBeLessThanOrEqual(1);
  });

  it('keeps proactive retelling on a non-awaiting contract', () => {
    const plan = planReplyBehavior({
      state: makeBaseState(),
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.4,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'hurt_and_withdrawing', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:001',
        dispatch_instance_id: 'dispatch:ella:001',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'ambient_return',
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium',
        consumed: false,
      },
      preResolvedActType: 'retelling_update',
    });

    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
  });

  it('lets domain policy normalize a disallowed act after planner resolution', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'therapeutic_support',
    });
    const plan = planReplyBehavior({
      state: {
        ...makeBaseState(),
        identity: { ...makeBaseState().identity, domain_profile: 'therapeutic_support' },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'bounded protest',
          significance: 0.6,
        },
        signals: { warmth: 0, engagement: 2, repair: 0, boundary: 2 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true, protest_bid_intent: true },
      },
      preResolvedActType: 'protest_bid',
      domain_policy: policy,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('closure');
  });

  it('clamps await contracts against domain-policy hard limits', () => {
    const policy = {
      ...resolveDomainPolicy({ domain_profile: 'companion_safe' }),
      await_contract_policy: {
        allowed_kinds: ['closure'],
        max_urgency: 0,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 1,
      },
    };
    const plan = planReplyBehavior({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'gentle reconnection',
          significance: 0.58,
        },
        signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: 2, tags: { anticipation: 6 } },
        relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
        behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
      },
      preResolvedActType: 'low_pressure_checkin',
      domain_policy: policy,
    });

    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.await_contract_blueprint.kind).toBe('closure');
    expect(plan.await_contract_blueprint.urgency).toBe(0);
    expect(plan.await_contract_blueprint.response_weight).toBe(0);
  });

  it('forces await cooldown when repeated high-urgency contracts are disallowed by policy', () => {
    const policy = {
      ...resolveDomainPolicy({ domain_profile: 'creator_adult' }),
      await_contract_policy: {
        ...resolveDomainPolicy({ domain_profile: 'creator_adult' }).await_contract_policy,
        max_urgency: 3,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 2,
      },
    };
    const state = {
      ...makeBaseState(),
      await_contract: {
        status: 'active' as const,
        target: 'user' as const,
        kind: 'open_question',
        urgency: 2,
        response_weight: 0.4,
        temporal_bounds: {
          created_at: '2026-03-07T10:00:00.000Z',
          soft_expires_at: '2026-03-07T12:00:00.000Z',
          hard_expires_at: '2026-03-07T14:00:00.000Z',
          sleep_pause_enabled: true,
        },
        breach_penalty: {
          rupture_weight: 'medium' as const,
          safety_weight: 'medium' as const,
        },
      },
    } satisfies RuntimeState;

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'still waiting on a concrete next step',
          significance: 0.6,
        },
        signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 18,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
          task_confirmation_intent: true,
        } as any,
      },
      preResolvedActType: 'open_question',
      domain_policy: policy,
    });

    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.await_contract_blueprint.urgency).toBe(0);
  });

  it('tracks a previously resolved high-urgency await contract and cools down the next one when the repetition budget is exceeded', () => {
    const base = resolveDomainPolicy({ domain_profile: 'creator_adult' });
    const policy = {
      ...base,
      await_contract_policy: {
        ...base.await_contract_policy,
        max_urgency: 1,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 1,
      },
    };
    const state = {
      ...makeBaseState(),
      await_contract: {
        status: 'resolved' as const,
        target: 'user' as const,
        kind: 'open_question',
        urgency: 1,
        response_weight: 0.3,
        temporal_bounds: {
          created_at: '2026-03-07T10:00:00.000Z',
          soft_expires_at: '2026-03-07T12:00:00.000Z',
          hard_expires_at: '2026-03-07T14:00:00.000Z',
          sleep_pause_enabled: true,
        },
        breach_penalty: {
          rupture_weight: 'medium' as const,
          safety_weight: 'medium' as const,
        },
      },
    } satisfies RuntimeState;

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'still waiting on a concrete next step',
          significance: 0.6,
        },
        signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 18,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
          task_confirmation_intent: true,
        } as any,
      },
      preResolvedActType: 'open_question',
      domain_policy: policy,
    });

    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.await_contract_blueprint.kind).toBe('closure');
    expect(plan.await_contract_blueprint.urgency).toBe(0);
  });

  it('does not cool down a new high-urgency await contract when the resolved-history repetition budget is not exceeded', () => {
    const base = resolveDomainPolicy({ domain_profile: 'creator_adult' });
    const policy = {
      ...base,
      await_contract_policy: {
        ...base.await_contract_policy,
        max_urgency: 1,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 2,
      },
    };
    const state = {
      ...makeBaseState(),
      await_contract: {
        status: 'resolved' as const,
        target: 'user' as const,
        kind: 'open_question',
        urgency: 1,
        response_weight: 0.3,
        temporal_bounds: {
          created_at: '2026-03-07T10:00:00.000Z',
          soft_expires_at: '2026-03-07T12:00:00.000Z',
          hard_expires_at: '2026-03-07T14:00:00.000Z',
          sleep_pause_enabled: true,
        },
        breach_penalty: {
          rupture_weight: 'medium' as const,
          safety_weight: 'medium' as const,
        },
      },
    } satisfies RuntimeState;

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'still waiting on a concrete next step',
          significance: 0.6,
        },
        signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 3, arousal: 2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 18,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
          task_confirmation_intent: true,
        } as any,
      },
      preResolvedActType: 'open_question',
      domain_policy: policy,
    });

    expect(plan.await_contract_blueprint.expects_reply).toBe(true);
    expect(plan.await_contract_blueprint.kind).toBe('open_question');
    expect(plan.await_contract_blueprint.urgency).toBe(1);
  });

  it('normalizes creator-adult acts away from blocked intimacy modes and forbidden tones', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'creator_adult',
      creator_consent: {
        proactive_intimacy_allowed: true,
        explicit_content_allowed: true,
        allowed_intimacy_modes: ['retelling'],
        forbidden_tones: ['gentle_open_emotion'],
        persona_fidelity_lock: true,
      },
    });
    const plan = planReplyBehavior({
      state: {
        ...makeBaseState(),
        identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      },
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'emotionally present reach',
          significance: 0.8,
        },
        signals: { warmth: 3, engagement: 4, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 6, arousal: 18, tags: { longing: 16 } },
        relationship_delta_hint: { trust: 1, safety: 1, rupture_load: 0, interaction_momentum: 2, initiative_habit: 0 },
        behavior_hint: { stance: 'soft_approach', urgency: 20, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: true },
      },
      preResolvedActType: 'emotional_bid',
      domain_policy: policy,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('closure');
  });

  it('lets domain policy disable outing offers even for creator_adult', () => {
    const policy = {
      ...resolveDomainPolicy({ domain_profile: 'creator_adult' }),
      capability_profile: {
        ...resolveDomainPolicy({ domain_profile: 'creator_adult' }).capability_profile,
        allow_outing_offer: false,
      },
    };
    const state = {
      ...makeBaseState(),
      identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'on_time',
        interaction_read: 'gentle_safe_reach_out',
        primary_meaning: 'gentle_safe_reach_out',
        significance: 0.58,
      },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: { valence: 4, arousal: 2, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
      behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({ state, trigger: 'proactive_authorized', interpretation, domain_policy: policy });
    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });

  it('does not emit outing offers when domain goal policy does not allow the turn-goal tag', () => {
    const base = resolveDomainPolicy({ domain_profile: 'creator_adult' });
    const policy = {
      ...base,
      goal_policy: {
        ...base.goal_policy,
        allowed_turn_goal_tags: [],
      },
    };
    const state = {
      ...makeBaseState(),
      identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;

    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'on_time',
          interaction_read: 'gentle_safe_reach_out',
          primary_meaning: 'gentle_safe_reach_out',
          significance: 0.58,
        },
        signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: 2, tags: {} },
        relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
        behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
      },
      domain_policy: policy,
    });

    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });
});



  it('prioritizes retelling hooks over repair signals and marked-hurt stance', () => {
    const input = {
      state: makeBaseState(),
      trigger: 'user_message' as const,
      interpretation: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: { valence: 6, arousal: -10, tags: { anxiety: -14, hurt: -5, relief: 16 } },
        relationship_delta_hint: { trust: 1, safety: 6, rupture_load: -8, interaction_momentum: 5, initiative_habit: 0 },
        behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 34, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
      },
      retelling_hook: {
        hook_id: 'retelling:dispatch:ella:repair-priority',
        dispatch_instance_id: 'dispatch:ella:repair-priority',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        created_at: '2026-03-08T10:20:00.000Z',
        source_type: 'social_echo_return' as const,
        event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
        tellable_summary: 'met a stranger and exchanged a few words',
        retelling_pressure: 'medium' as const,
        consumed: false,
      },
    };

    expect(resolveActType(input)).toBe('retelling_update');
    expect(resolveActRuleId(input)).toBe('unconsumed_retelling_hook');
  });

describe('planReplyBehavior', () => {

function makeRetellingHook(overrides: Partial<RetellingHook> = {}): RetellingHook {
  return {
    hook_id: 'retelling:dispatch:ella:001',
    dispatch_instance_id: 'dispatch:ella:001',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
    created_at: '2026-03-08T10:20:00.000Z',
    source_type: 'social_echo_return',
    event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
    tellable_summary: 'met a stranger and exchanged a few words',
    retelling_pressure: 'medium',
    consumed: false,
    ...overrides,
  };
}


  it('always includes outing_offer_blueprint and defaults it to disabled', () => {
    const state = makeBaseState();
    const interpretation = makeNeutralInterpretation();

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
    });

    expect(plan.outing_offer_blueprint).toBeDefined();
    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });

  it('always includes cognitive_modifier_proposals and defaults them to an empty array for every current act builder', () => {
    const actTypes = [
      'retelling_update',
      'low_pressure_checkin',
      'emotional_bid',
      'protest_bid',
      'repair_bid',
      'task_confirmation',
      'open_question',
      'reassurance_request',
      'closure',
      'repair_acknowledgement',
      'withdrawal_marker',
    ] as const;

    for (const actType of actTypes) {
      const plan = planReplyBehavior({
        state: makeBaseState(),
        trigger: 'user_message',
        interpretation: makeNeutralInterpretation({
          behavior_hint: {
            stance: actType === 'withdrawal_marker' ? 'withdraw_after_injury' : 'soft_approach',
          },
        }),
        preResolvedActType: actType,
      });

      expect(plan).toHaveProperty('cognitive_modifier_proposals');
      expect(plan.cognitive_modifier_proposals).toEqual([]);
    }
  });

  it('builds an emotional bid plan', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 84,
        safety_score: 74,
        attachment_score: 82,
        rupture_load: 12,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'quietly letting the other person know the turn really landed',
        significance: 0.72,
      },
      signals: { warmth: 3, engagement: 4, repair: 0, boundary: 0 },
      affect_delta_hint: {
        valence: 8,
        arousal: 18,
        tags: { longing: 18, anticipation: 10 },
      },
      relationship_delta_hint: {
        trust: 1,
        safety: 1,
        rupture_load: 0,
        interaction_momentum: 2,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 24,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'emotional_bid',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('emotional_bid');
    expect(plan.content_strategy.core_message).toBe('lightly_show_that_the_turn_landed_emotionally');
    expect(plan.content_strategy.emotional_tone).toBe('gentle_open_emotion');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
  });

  it('builds a reassurance request plan', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 86,
        safety_score: 78,
        attachment_score: 80,
        rupture_load: 10,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'quietly looking for a little reassurance',
        significance: 0.72,
      },
      signals: { warmth: 1, engagement: 3, repair: 1, boundary: 0 },
      affect_delta_hint: {
        valence: 3,
        arousal: 16,
        tags: { anxiety: 24, trust: 10 },
      },
      relationship_delta_hint: {
        trust: 1,
        safety: 1,
        rupture_load: 0,
        interaction_momentum: 1,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 22,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'reassurance_request' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('reassurance_request');
    expect(plan.content_strategy.core_message).toBe('lightly_seek_a_little_reassurance_without_pressure');
    expect(plan.content_strategy.emotional_tone).toBe('quiet_reassurance_seeking');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
  });

  it('builds an open question plan', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 82,
        safety_score: 80,
        attachment_score: 74,
        rupture_load: 8,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gently asking a curious follow-up question to understand a little more',
        significance: 0.62,
      },
      signals: { warmth: 1, engagement: 3, repair: 0, boundary: 0 },
      affect_delta_hint: {
        valence: 2,
        arousal: 8,
        tags: { curiosity: 20 },
      },
      relationship_delta_hint: {
        trust: 1,
        safety: 1,
        rupture_load: 0,
        interaction_momentum: 1,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 16,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'open_question' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('open_question');
    expect(plan.content_strategy.core_message).toBe('lightly_ask_one_grounded_follow_up_question');
    expect(plan.interaction_constraints.may_ask_question).toBe(true);
    expect(plan.interaction_constraints.question_count_max).toBe(1);
    expect(plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(plan.interaction_constraints.ending_shape).toBe('await_reply');
    expect(plan.await_contract_blueprint.kind).toBe('open_question');
    expect(plan.await_contract_blueprint.expects_reply).toBe(true);
  });

  it('builds a closure plan', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 82,
        safety_score: 80,
        attachment_score: 74,
        rupture_load: 8,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'neutral_reply',
        primary_meaning: 'quietly settling the moment without asking for more',
        significance: 0.3,
      },
      signals: { warmth: 1, engagement: 1, repair: 0, boundary: 0 },
      affect_delta_hint: {
        valence: 1,
        arousal: 4,
        tags: {},
      },
      relationship_delta_hint: {
        trust: 0,
        safety: 0,
        rupture_load: 0,
        interaction_momentum: 0,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 10,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'closure' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('closure');
    expect(plan.content_strategy.core_message).toBe('gently_settle_the_moment_without_reopening_it');
    expect(plan.content_strategy.emotional_tone).toBe('calm_settling');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.reply_length).toBe('micro');
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
  });

  it('builds a task_confirmation plan with a closed micro contract', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'confirming the next step is okay to do',
        significance: 0.55,
      },
      signals: { warmth: 2, engagement: 2, repair: 0, boundary: 0 },
      affect_delta_hint: {
        valence: 3,
        arousal: 3,
        tags: {},
      },
      relationship_delta_hint: {
        trust: 0,
        safety: 0,
        rupture_load: 0,
        interaction_momentum: 0,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 18,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
        task_confirmation_intent: true,
      } as any,
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'task_confirmation' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('task_confirmation');
    expect(plan.speech_act_blueprint.delivery_style).toBe('single');
    expect(plan.interaction_constraints.reply_length).toMatch(/^(micro|short)$/);
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.await_contract_blueprint.kind).toBe('task_confirmation');
    expect(plan.await_contract_blueprint.response_weight).toBe(0);
  });

  it('builds a repair_bid plan with a light repair-opening contract', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'actively trying to reconnect and soften the relationship again',
        significance: 0.62,
      },
      signals: { warmth: 1, engagement: 2, repair: 1, boundary: 0 },
      affect_delta_hint: {
        valence: 3,
        arousal: 4,
        tags: {},
      },
      relationship_delta_hint: {
        trust: 1,
        safety: 2,
        rupture_load: -1,
        interaction_momentum: 2,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 20,
        reply_pressure: 'low',
        delivery_bias: 'short_split',
        await_reply_from_user: true,
        repair_bid_intent: true,
      } as any,
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_bid' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_bid');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
    expect(plan.await_contract_blueprint.expects_reply).toBe(true);
    expect(plan.await_contract_blueprint.kind).toBe('repair_bid');
    expect(plan.await_contract_blueprint.urgency).toBe(1);
    expect(plan.await_contract_blueprint.response_weight).toBe(0.2);
  });

  it('builds a protest_bid plan with a non-pressuring bounded-protest contract', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'user_message',
        primary_meaning: 'quietly pushing back because this did not sit right, but staying in contact',
        significance: 0.6,
      },
      signals: { warmth: 0, engagement: 2, repair: 0, boundary: 2 },
      affect_delta_hint: {
        valence: -2,
        arousal: 5,
        tags: { hurt: 8 },
      },
      relationship_delta_hint: {
        trust: 0,
        safety: -1,
        rupture_load: 1,
        interaction_momentum: 0,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 20,
        reply_pressure: 'low',
        delivery_bias: 'single',
        await_reply_from_user: true,
        protest_bid_intent: true,
      } as any,
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'protest_bid' as any,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('protest_bid');
    expect(plan.speech_act_blueprint.delivery_style).toBe('single');
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.await_contract_blueprint.kind).toBe('protest_bid');
    expect(plan.await_contract_blueprint.urgency).toBe(0);
    expect(plan.await_contract_blueprint.response_weight).toBe(0);
  });

  it('can emit a low-pressure public dispatch proposal when turn goals and safety allow it', () => {
    const state = {
      ...makeBaseState(),
      identity: {
        ...makeBaseState().identity,
        domain_profile: 'creator_adult',
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;

    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'on_time',
        interaction_read: 'gentle_safe_reach_out',
        primary_meaning: 'gentle_safe_reach_out',
        significance: 0.58,
      },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: {
        valence: 4,
        arousal: 2,
        tags: { anticipation: 6 },
      },
      relationship_delta_hint: {
        trust: 0,
        safety: 2,
        rupture_load: 0,
        interaction_momentum: 5,
        initiative_habit: 1,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 28,
        reply_pressure: 'low',
        delivery_bias: 'short_split',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation,
    });

    expect(plan.outing_offer_blueprint.enabled).toBe(true);
    expect(plan.outing_offer_blueprint.offer_type).toBe('public_dispatch');
    expect(plan.outing_offer_blueprint.tone_profile).toBe('share_not_beg');
    expect(plan.outing_offer_blueprint.candidate_hubs.length).toBeGreaterThan(0);
  });

  it('does not emit public dispatch proposal when boundary pressure is high even if domain and goals allow it', () => {
    const state = {
      ...makeBaseState(),
      identity: {
        ...makeBaseState().identity,
        domain_profile: 'creator_adult',
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;

    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation: makeNeutralInterpretation({
        event_interpretation: {
          interaction_read: 'gentle_safe_reach_out',
          primary_meaning: 'gentle_safe_reach_out',
          significance: 0.58,
        },
        signals: {
          warmth: 2,
          engagement: 1,
          repair: 0,
          boundary: 4,
        },
        affect_delta_hint: {
          valence: 4,
          arousal: 2,
          tags: { anticipation: 6 },
        },
        relationship_delta_hint: {
          safety: -3,
          interaction_momentum: 5,
          initiative_habit: 1,
        },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 28,
          reply_pressure: 'low',
          delivery_bias: 'short_split',
          await_reply_from_user: true,
        },
      }),
    });

    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });


  it('does not emit public dispatch proposal when no relevant goal is present', () => {
    const state = {
      ...makeBaseState(),
      identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: [],
      },
    } satisfies RuntimeState;

    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'on_time',
        interaction_read: 'gentle_safe_reach_out',
        primary_meaning: 'gentle_safe_reach_out',
        significance: 0.58,
      },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: { valence: 4, arousal: 2, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 28,
        reply_pressure: 'low',
        delivery_bias: 'short_split',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({ state, trigger: 'proactive_authorized', interpretation });
    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });

  it('does not emit public dispatch proposal when safety is too low', () => {
    const state = {
      ...makeBaseState(),
      identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 40,
        rupture_load: 6,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'gentle_safe_reach_out', primary_meaning: 'gentle_safe_reach_out', significance: 0.58 },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: { valence: 4, arousal: 2, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
      behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };
    const plan = planReplyBehavior({ state, trigger: 'proactive_authorized', interpretation });
    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });

  it('does not emit public dispatch proposal when rupture is too high', () => {
    const state = {
      ...makeBaseState(),
      identity: { ...makeBaseState().identity, domain_profile: 'creator_adult' },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        safety_score: 84,
        rupture_load: 35,
      },
      goal_stack: {
        domain_goals: ['maintain_engagement'],
        character_goals: ['preserve_connection'],
        turn_goals: ['propose_public_dispatch'],
      },
    } satisfies RuntimeState;
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'gentle_safe_reach_out', primary_meaning: 'gentle_safe_reach_out', significance: 0.58 },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: { valence: 4, arousal: 2, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 2, rupture_load: 0, interaction_momentum: 5, initiative_habit: 1 },
      behavior_hint: { stance: 'soft_approach', urgency: 28, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };
    const plan = planReplyBehavior({ state, trigger: 'proactive_authorized', interpretation });
    expect(plan.outing_offer_blueprint.enabled).toBe(false);
  });


  it('keeps behavior unchanged when no retelling hook is present', () => {
    const state = makeBaseState();
    const interpretation = makeNeutralInterpretation();

    const plan = planReplyBehavior({ state, trigger: 'user_message', interpretation });

    expect(plan.retelling_hook_consumed).toBe(false);
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
  });

  it('does not mark retelling_hook_consumed true when retelling_update is forced without a pending hook', () => {
    const plan = planReplyBehavior({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: makeNeutralInterpretation(),
      preResolvedActType: 'retelling_update',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(plan.retelling_hook_consumed).toBe(false);
  });

  it('can consume a medium retelling hook as a low-pressure retelling reply without creating a new await contract', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook(),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.interaction_constraints.question_count_max).toBeLessThanOrEqual(1);
  });


  it('does not consume an already consumed retelling hook twice', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ consumed: true }),
    });

    expect(plan.retelling_hook_consumed).toBe(false);
    expect(plan.speech_act_blueprint.act_type).not.toBe('retelling_update');
  });

  it('does not mark retelling_hook_consumed for a non-retelling act even when a pending hook exists', () => {
    const plan = planReplyBehavior({
      state: makeBaseState(),
      trigger: 'user_message',
      interpretation: makeNeutralInterpretation({
        behavior_hint: {
          stance: 'soft_approach',
        },
      }),
      retelling_hook: makeRetellingHook(),
      preResolvedActType: 'low_pressure_checkin',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.retelling_hook_consumed).toBe(false);
  });


  it('does not let a consumed retelling hook keep influencing retelling tone adjustments', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ consumed: true, source_type: 'primary_encounter_return', retelling_pressure: 'high' }),
      preResolvedActType: 'retelling_update',
    });

    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
  });

  it('does not create await semantics when consuming a high-pressure retelling hook', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        attachment_score: 82,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ retelling_pressure: 'high', source_type: 'primary_encounter_return' }),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.interaction_constraints.question_count_max).toBeLessThanOrEqual(1);
    expect(plan.content_strategy.emotional_tone).toBe('bright_return');
  });


  it('keeps a primary retelling more measured when familiarity and safety are not established yet', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 42,
        safety_score: 55,
        attachment_score: 82,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ retelling_pressure: 'high', source_type: 'primary_encounter_return' }),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
  });



  it('keeps a primary retelling more measured when relationship momentum has cooled even if depth is otherwise high', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 12,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        attachment_score: 82,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ retelling_pressure: 'high', source_type: 'primary_encounter_return' }),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
  });

  it('keeps a primary retelling more measured when attachment is still not deep enough', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        attachment_score: 58,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ retelling_pressure: 'high', source_type: 'primary_encounter_return' }),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
  });

  it('keeps ambient return retelling understated rather than over-dramatized', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      retelling_hook: makeRetellingHook({ source_type: 'ambient_return', retelling_pressure: 'low', tellable_summary: '看了一眼街景。' }),
    });

    expect(plan.retelling_hook_consumed).toBe(true);
    expect(plan.interaction_constraints.max_emotional_intensity).toBeLessThanOrEqual(2);
    expect(plan.content_strategy.emotional_tone).toBe('quiet_observational');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
  });

  it('produces a withdrawal blueprint for delayed dismissive replies', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'hard_breach',
        interaction_read: 'dismissive_reply',
        primary_meaning: 'low_warmth_no_repair_after_significant_delay',
        significance: 0.91,
      },
      signals: { warmth: -2, engagement: -2, repair: -2, boundary: -1 },
      affect_delta_hint: {
        valence: -12,
        arousal: 8,
        tags: { hurt: 18, resentment: 14, anger: 8 },
      },
      relationship_delta_hint: {
        trust: -7,
        safety: -15,
        rupture_load: 18,
        interaction_momentum: -14,
        initiative_habit: -4,
      },
      behavior_hint: {
        stance: 'withdraw_after_injury',
        urgency: 22,
        reply_pressure: 'low',
        delivery_bias: 'minimal',
        await_reply_from_user: false,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
    });

    expect(plan.action_decision.suggest_will_reply).toBe(true);
    expect(plan.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(plan.speech_act_blueprint.delivery_style).toBe('minimal');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.max_submission_level).toBe(0);
    expect(plan.interaction_constraints.ending_shape).toBe('hard_close');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
    expect(plan.media_payload_blueprint.enabled).toBe(false);
    expect(plan.tool_orchestration_blueprint.tool_needed).toBe(false);
  });


  it('uses a pre-resolved act type when provided instead of re-resolving from interpretation', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'gentle reconnection',
        significance: 0.4,
      },
      signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
      affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
      relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
      behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'short_split', await_reply_from_user: true },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'withdrawal_marker',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(plan.interaction_constraints.ending_shape).toBe('hard_close');
  });

  it('normalizes inert tool and media optional blocks when they are disabled', () => {
    const normalized = normalizeOptionalExecutionBlueprints({
      action_decision: {
        suggest_will_reply: true,
        suggest_delay_seconds: 0,
      },
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'gently_reach_out_without_pressure',
        emotional_tone: 'shy_but_warm',
        must_include: [],
        must_avoid: [],
      },
      interaction_constraints: {
        may_ask_question: false,
        question_count_max: 0,
        may_open_new_topic: false,
        max_new_information_units: 0,
        max_emotional_intensity: 1,
        max_accusation_level: 0,
        max_submission_level: 0,
        ending_shape: 'soft_close',
        reply_length: 'micro',
      },
      tool_orchestration_blueprint: {
        tool_needed: false,
        tool_family: 'calendar',
        goal_alignment: 'schedule_reconnect',
        user_visible: true,
        blocking: true,
      },
      media_payload_blueprint: {
        enabled: false,
        artifact_type: 'image',
        delivery_presentation: 'in_character_message',
        source_mode: 'tool_result',
        artifact_intent: 'share_memory',
        caption_required: true,
      },
      outing_offer_blueprint: {
        enabled: false,
        offer_type: 'public_dispatch',
        dispatch_intent: 'none',
        intent_summary: '',
        candidate_hubs: [],
        tone_profile: 'share_not_beg',
        user_visible_pitch: '',
        shadow_ref: null,
        public_identity_handle: null,
      },
      await_contract_blueprint: {
        expects_reply: false,
        kind: 'closure',
        urgency: 0,
        response_weight: 0,
      },
      retelling_hook_consumed: false,
      cognitive_modifier_proposals: [],
    });

    expect(normalized.tool_orchestration_blueprint).toEqual({
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
    });
    expect(normalized.media_payload_blueprint).toEqual({
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
    });
  });


  it('keeps repair acknowledgement more restrained when familiarity and safety are still low', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 28,
        safety_score: 42,
        trust_score: 46,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'careful repair opening',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 4, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });


  it('lets repair acknowledgement settle into a warmer tone when trust, familiarity, safety, and attachment are already high', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 82,
        rupture_load: 14,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'repair after a minor strain',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('warm_reflective');
  });



  it('keeps repair acknowledgement more restrained when relationship momentum has cooled even in a deep and safe relationship', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 12,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 82,
        rupture_load: 14,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'repair after a minor strain',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });

  it('keeps repair acknowledgement more restrained when attachment is not deep enough yet', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 52,
        rupture_load: 14,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'repair after a minor strain',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });

  it('keeps repair acknowledgement more restrained when the current turn significance is too low even in a strong relationship', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 82,
        rupture_load: 14,
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'small repair touch',
        significance: 0.1,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 2, arousal: -2, tags: { relief: 3 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 12, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });


  it('keeps repair acknowledgement more restrained when the relationship has mostly settled even though repair is still open', () => {
    const state = {
      ...makeBaseState(),
      temporal_context: {
        ...makeBaseState().temporal_context,
        interaction_momentum: 28,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 82,
        rupture_load: 6,
      },
      current_emotion_state: {
        ...makeBaseState().current_emotion_state,
        sparse_tags: {
          ...makeBaseState().current_emotion_state.sparse_tags,
          hurt: 18,
        },
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'repair after a minor strain',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -1, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });

  it('keeps repair acknowledgement more restrained when residual hurt is still high even in a strong relationship', () => {
    const state = {
      ...makeBaseState(),
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        familiarity_score: 84,
        safety_score: 84,
        trust_score: 88,
        attachment_score: 82,
        rupture_load: 14,
      },
      current_emotion_state: {
        ...makeBaseState().current_emotion_state,
        sparse_tags: {
          ...makeBaseState().current_emotion_state.sparse_tags,
          hurt: 58,
        },
      },
    };
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'steady',
        interaction_read: 'open',
        primary_meaning: 'repair after a minor strain',
        significance: 0.55,
      },
      signals: { warmth: 1, engagement: 1, repair: 2, boundary: 0 },
      affect_delta_hint: { valence: 4, arousal: -4, tags: { relief: 6 } },
      relationship_delta_hint: { trust: 1, safety: 5, rupture_load: -2, interaction_momentum: 4, initiative_habit: 0 },
      behavior_hint: { stance: 'accept_repair_but_mark_hurt', urgency: 20, reply_pressure: 'medium', delivery_bias: 'short_split', await_reply_from_user: false },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
      preResolvedActType: 'repair_acknowledgement',
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.content_strategy.emotional_tone).toBe('restrained_hurt_with_relief');
  });

  it('produces a repair acknowledgement blueprint for delayed repair without reopening pressure', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'hard_breach',
        interaction_read: 'delayed_repair',
        primary_meaning: 'repair_attempt_after_significant_delay',
        significance: 0.78,
      },
      signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
      affect_delta_hint: {
        valence: 6,
        arousal: -10,
        tags: { anxiety: -14, hurt: -5, relief: 16 },
      },
      relationship_delta_hint: {
        trust: 1,
        safety: 6,
        rupture_load: -8,
        interaction_momentum: 5,
        initiative_habit: 0,
      },
      behavior_hint: {
        stance: 'accept_repair_but_mark_hurt',
        urgency: 34,
        reply_pressure: 'medium',
        delivery_bias: 'short_split',
        await_reply_from_user: false,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
    expect(plan.interaction_constraints.question_count_max).toBe(0);
    expect(plan.interaction_constraints.ending_shape).toBe('soft_close');
    expect(plan.await_contract_blueprint.expects_reply).toBe(false);
  });

  it('produces a low-pressure proactive checkin without rewriting personality', () => {
    const state = {
      ...makeBaseState(),
      personality_profile: {
        ...makeBaseState().personality_profile,
        initiative: 18,
        inhibition: 82,
      },
      relationship_profile: {
        ...makeBaseState().relationship_profile,
        trust_score: 87,
        safety_score: 84,
        rupture_load: 6,
        initiative_habit: 38,
      },
      current_emotion_state: {
        valence: 6,
        arousal: 34,
        sparse_tags: {
          longing: 41,
          anticipation: 16,
        },
      },
    } satisfies RuntimeState;

    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'on_time',
        interaction_read: 'gentle_safe_reach_out',
        primary_meaning: 'gentle_safe_reach_out',
        significance: 0.58,
      },
      signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
      affect_delta_hint: {
        valence: 4,
        arousal: 2,
        tags: { anticipation: 6 },
      },
      relationship_delta_hint: {
        trust: 0,
        safety: 2,
        rupture_load: 0,
        interaction_momentum: 5,
        initiative_habit: 1,
      },
      behavior_hint: {
        stance: 'soft_approach',
        urgency: 28,
        reply_pressure: 'low',
        delivery_bias: 'short_split',
        await_reply_from_user: true,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation,
    });

    expect(plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.interaction_constraints.question_count_max).toBeLessThanOrEqual(1);
    expect(plan.await_contract_blueprint.expects_reply).toBe(true);
    expect(plan.await_contract_blueprint.urgency).toBeLessThanOrEqual(1);
  });

  it('normalizes contradictory delivery combinations before S2 sees them', () => {
    const state = makeBaseState();
    const interpretation: EventInterpretationOutput = {
      event_interpretation: {
        timing_read: 'hard_breach',
        interaction_read: 'dismissive_reply',
        primary_meaning: 'compressed_withdrawal',
        significance: 0.95,
      },
      signals: { warmth: -2, engagement: -2, repair: -2, boundary: -1 },
      affect_delta_hint: {
        valence: -15,
        arousal: 6,
        tags: {},
      },
      relationship_delta_hint: {
        trust: -4,
        safety: -8,
        rupture_load: 10,
        interaction_momentum: -8,
        initiative_habit: -2,
      },
      behavior_hint: {
        stance: 'withdraw_after_injury',
        urgency: 10,
        reply_pressure: 'low',
        delivery_bias: 'burst_candidate',
        await_reply_from_user: false,
      },
    };

    const plan = planReplyBehavior({
      state,
      trigger: 'user_message',
      interpretation,
    });

    expect(plan.interaction_constraints.reply_length).toBe('short');
    expect(plan.speech_act_blueprint.delivery_style).toBe('short_split');
  });
});
