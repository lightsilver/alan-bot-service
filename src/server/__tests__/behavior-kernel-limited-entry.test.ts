import { describe, expect, it } from 'vitest';
import { createRuntimeStateStore } from '../../behavior/state/store.js';
import { createInMemoryPublicLifeStore } from '../../public-life/store.js';
import { applyLimitedEntryPlanOverrides, mapLegacySystem1ToBehaviorInterpretation } from '../behavior-kernel-limited-entry.js';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';
import type { System1Output } from '../../types/index.js';

function makeSystem1(overrides: Partial<System1Output> = {}): System1Output {
  return {
    event_classification: {
      type: 'user_message',
      importance: 0.6,
      ...(overrides.event_classification ?? {}),
    },
    emotional_interpretation: {
      joy: 0,
      sadness: 0,
      anger: 0,
      anxiety: 0,
      longing: 0,
      trust: 0,
      ...(overrides.emotional_interpretation ?? {}),
    },
    cognitive_projection: 'gentle reconnection',
    wi_expansion: [],
    impulse_narrative: 'warm',
    memory_consolidation: {
      should_save: false,
      summary: '',
      ...(overrides.memory_consolidation ?? {}),
    },
    ...overrides,
  };
}

describe('mapLegacySystem1ToBehaviorInterpretation', () => {
  it('keeps soft_approach for warm low-conflict messages', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('soft_approach');
  });

  it('maps trust+hurt mixes to accept_repair_but_mark_hurt', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0.18,
          sadness: 0.18,
          anger: 0.08,
          anxiety: 0.05,
          longing: 0,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('accept_repair_but_mark_hurt');
  });

  it('maps low-trust hurt signals to hurt_and_withdrawing', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0.02,
          sadness: 0.16,
          anger: 0.18,
          anxiety: 0.14,
          longing: 0,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('hurt_and_withdrawing');
  });

  it('returns a plan with limited-entry hard constraint overrides applied', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:40:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.plan.interaction_constraints.may_ask_question).toBe(false);
    expect(result.plan.interaction_constraints.question_count_max).toBe(0);
    expect(result.plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(result.plan.interaction_constraints.ending_shape).toBe('open_loop');
    expect(result.plan.interaction_constraints.reply_length).not.toBe('long');
  });



  it('uses a pending retelling hook in limited entry and marks retelling_pending in decision basis', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    await publicLifeStore.saveRetellingHook({
      hook_id: 'hook-1',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-1',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed',
      tellable_summary: 'brought back a small return',
      retelling_pressure: 'low',
      created_at: '2026-03-09T10:40:00.000Z',
      consumed: false,
    });

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:40:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(result.rule_id).toBe('unconsumed_retelling_hook');
    expect(result.decision_basis.retelling_pending).toBe(true);

    const pendingAfter = await publicLifeStore.loadPendingRetellingHooks('char-a', 'user-a');
    expect(pendingAfter).toHaveLength(0);
  });

  it('warms an ambient retelling when the user comes back on their own to receive it', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 74;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 38;
    await store.saveState(pre);

    await publicLifeStore.saveRetellingHook({
      hook_id: 'hook-retelling-user-return',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-user-return',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed in a quiet street',
      tellable_summary: 'noticed the night air for a second',
      retelling_pressure: 'low',
      created_at: '2026-03-09T10:30:00.000Z',
      consumed: false,
    });

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'tell me',
        timestamp: '2026-03-09T10:42:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(result.plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(result.decision_basis.user_initiated_retelling_return_window).toBe(true);
    expect(result.decision_basis.warm_retelling_return_buffer).toBe(true);
    expect(result.decision_basis.quiet_retelling_buffer).toBe(false);
  });

  it('gives a social retelling its own warmer middle layer when the user comes back on their own', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.familiarity_score = 80;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 74;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 32;
    await store.saveState(pre);

    await publicLifeStore.saveRetellingHook({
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
    });

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'tell me',
        timestamp: '2026-03-09T10:42:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(result.plan.content_strategy.emotional_tone).toBe('soft_personal_return');
    expect(result.decision_basis.user_initiated_retelling_return_window).toBe(true);
    expect(result.decision_basis.social_retelling_return_buffer).toBe(true);
    expect(result.decision_basis.warm_retelling_return_buffer).toBe(false);
  });

  it('preserves planner hard_close when limited entry reaches withdrawal_marker', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:41:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0.02,
          sadness: 0.16,
          anger: 0.18,
          anxiety: 0.14,
          longing: 0,
        },
      }),
    });

    expect(result.behavior_stance).toBe('hurt_and_withdrawing');
    expect(result.plan.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(result.plan.interaction_constraints.ending_shape).toBe('hard_close');
  });

  it('marks a repair window when the user comes back on their own after the character last spoke', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 14;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 28;
    await store.saveState(pre);

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'I know I messed up',
        timestamp: '2026-03-09T10:24:30.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          trust: 0.6,
          sadness: 0.04,
          anger: 0.02,
          anxiety: 0.02,
        },
      }),
    });

    expect(result.plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(result.plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(result.decision_basis.user_initiated_repair_return_window).toBe(true);
    expect(result.decision_basis.reciprocal_response_window).toBe(false);
    expect(result.decision_basis.warm_repair_buffer).toBe(true);
  });

  it('treats an unsolicited user return as enough reciprocity to keep low-pressure contact warm', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 72;
    pre.relationship_profile.initiative_habit = 40;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:05:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 54;
    await store.saveState(pre);

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:42:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(result.plan.speech_act_blueprint.delivery_style).toBe('single');
    expect(result.plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(result.decision_basis.user_initiated_return_window).toBe(true);
    expect(result.decision_basis.reciprocal_response_window).toBe(false);
    expect(result.decision_basis.reciprocity_missing_guard).toBe(false);
    expect(result.decision_basis.warm_low_pressure_buffer).toBe(true);
  });

  it('downgrades await_reply to soft_close through the limited-entry override helper', () => {
    const basePlan: ReplyBehaviorPlan = {
      action_decision: {
        suggest_will_reply: true,
        suggest_delay_seconds: 8,
      },
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'short_split',
      },
      content_strategy: {
        core_message: 'gently_reach_out_without_pressure',
        emotional_tone: 'shy_but_warm',
        must_include: ['轻微表达想起对方'],
        must_avoid: ['强烈索求回应'],
      },
      interaction_constraints: {
        may_ask_question: true,
        question_count_max: 1,
        may_open_new_topic: false,
        max_new_information_units: 1,
        max_emotional_intensity: 2,
        max_accusation_level: 0,
        max_submission_level: 1,
        ending_shape: 'await_reply' as const,
        reply_length: 'long' as const,
      },
      tool_orchestration_blueprint: {
        tool_needed: false,
        tool_family: null,
        goal_alignment: null,
        user_visible: false,
        blocking: false,
      },
      media_payload_blueprint: {
        enabled: false,
        artifact_type: 'image' as const,
        delivery_presentation: 'in_character_message' as const,
        source_mode: 'asset_library' as const,
        artifact_intent: 'none',
        caption_required: false,
      },
      outing_offer_blueprint: {
        enabled: false,
        offer_type: 'public_dispatch' as const,
        dispatch_intent: 'none',
        intent_summary: '',
        candidate_hubs: [],
        tone_profile: 'share_not_beg' as const,
        user_visible_pitch: '',
        shadow_ref: null,
        public_identity_handle: null,
      },
      await_contract_blueprint: {
        expects_reply: true,
        kind: 'low_pressure_checkin',
        urgency: 1,
        response_weight: 0.25,
      },
      retelling_hook_consumed: false,
    };

    const result = applyLimitedEntryPlanOverrides(basePlan);

    expect(result.interaction_constraints.may_ask_question).toBe(false);
    expect(result.interaction_constraints.question_count_max).toBe(0);
    expect(result.interaction_constraints.ending_shape).toBe('soft_close');
    expect(result.interaction_constraints.reply_length).toBe('medium');
  });

});
