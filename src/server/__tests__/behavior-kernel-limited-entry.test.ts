import { describe, expect, it } from 'vitest';
import { resolveDomainPolicy } from '../../behavior/domain-policy/index.js';
import { createRuntimeStateStore } from '../../behavior/state/store.js';
import { createInMemoryPublicLifeStore } from '../../public-life/store.js';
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

function assertReady(
  result: Awaited<ReturnType<typeof import('../behavior-kernel-limited-entry.js').runBehaviorKernelLimitedEntry>>,
): asserts result is Extract<Awaited<ReturnType<typeof import('../behavior-kernel-limited-entry.js').runBehaviorKernelLimitedEntry>>, { status: 'ready' }> {
  expect(result.status).toBe('ready');
  if (result.status !== 'ready') {
    throw new Error(`expected ready limited entry, got ${result.status}`);
  }
}

describe('runBehaviorKernelLimitedEntry', () => {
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

    assertReady(result);
    expect(result.plan.interaction_constraints.may_ask_question).toBe(false);
    expect(result.plan.interaction_constraints.question_count_max).toBe(0);
    expect(result.plan.interaction_constraints.may_open_new_topic).toBe(false);
    expect(result.plan.interaction_constraints.ending_shape).toBe('open_loop');
    expect(result.plan.interaction_constraints.reply_length).not.toBe('long');
  });

  it('accepts direct_message and returns a normal limited plan', async () => {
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
        type: 'direct_message',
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

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(result.rule_id).toBe('soft_approach_low_pressure');
  });

  it('coerces guest preview user turns away from relationship-building acts', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'guest-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 74;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 12;
    await store.saveState(pre);

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'guest-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      chat_surface: 'guest_preview',
      event: {
        type: 'user_message',
        content: 'that actually mattered to me',
        timestamp: '2026-03-11T10:40:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.18,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.22,
        },
        cognitive_projection: 'quietly letting the other person know the turn really landed',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('closure');
    expect(result.plan.speech_act_blueprint.delivery_style).toBe('single');
    expect(result.plan.interaction_constraints.reply_length).toBe('short');
    expect(result.plan.interaction_constraints.max_emotional_intensity).toBe(1);
  });

  it('drops reactive limited entry before planner when hard boundary pre-check blocks explicit content intent', async () => {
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
        content: 'let us get explicit',
        timestamp: '2026-03-12T12:00:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        cognitive_projection: 'sexual explicit escalation',
      }),
      domain_policy: resolveDomainPolicy({
        domain_profile: 'companion_safe',
      }),
    });

    expect(result.status).toBe('drop');
    if (result.status !== 'drop') {
      throw new Error('expected hard-boundary drop');
    }
    expect(result.drop_reason).toBe('HARD_BOUNDARY_VIOLATION');
    expect(result.rule_id).toBe('hard_boundary_violation');
    expect(result.rule_summary).toContain('explicit_content_blocked');
    expect(result.ownership_stages).toEqual([
      'event_ingestion',
      'event_processor',
      'event_settlement',
    ]);
  });

  it('routes a higher-significance soft approach into emotional_bid instead of low-pressure contact', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 74;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 12;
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
        content: 'that actually mattered to me',
        timestamp: '2026-03-11T10:40:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.18,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.22,
        },
        cognitive_projection: 'quietly letting the other person know the turn really landed',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('emotional_bid');
    expect(result.plan.content_strategy.emotional_tone).toBe('gentle_open_emotion');
    expect(result.rule_id).toBe('emotional_presence_bid');
  });

  it('learns cadence baseline hours across accepted user turns', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();

    await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'first turn',
        timestamp: '2026-03-09T10:00:00.000Z',
      },
      system1: makeSystem1(),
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
        content: 'second turn',
        timestamp: '2026-03-09T16:00:00.000Z',
      },
      system1: makeSystem1(),
    });

    expect(result.base_state.temporal_context.cadence_baseline_hours).toBeCloseTo(21.3, 3);
  });

  it('refreshes and then clears ephemeral turn goals after planner consumption', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.relationship_profile.safety_score = 82;
    state.relationship_profile.rupture_load = 8;
    state.goal_stack.domain_goals = ['maintain_engagement'];
    state.goal_stack.character_goals = ['preserve_connection'];
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    await store.saveState(state);

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: 'maybe go out later',
        timestamp: '2026-03-09T16:00:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.2,
        },
        cognitive_projection: 'warmly reconnecting and open to sharing something small',
      }),
    });

    const loaded = await store.loadState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
    });

    assertReady(result);
    expect(result.plan.outing_offer_blueprint.enabled).toBe(true);
    expect(loaded?.goal_stack.turn_goals).toEqual([]);
    expect(result.decision_basis.turn_goal_lifecycle_stage).toBe('consumed');
    expect(result.decision_basis.threshold_override_active).toBe(false);
    expect(result.decision_basis.threshold_override_keys).toEqual([]);
    expect(result.decision_basis.cognitive_modifier_proposed_count).toBe(0);
    expect(result.decision_basis.cognitive_modifier_accepted_count).toBe(0);
  });

  it('refreshes sparse threshold overrides into the saved limited-path state', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    state.relationship_profile.safety_score = 34;
    state.relationship_profile.rupture_load = 48;
    state.temporal_context.interaction_momentum = 12;
    state.temporal_context.last_character_message_at = '2026-03-09T10:00:00.000Z';
    state.temporal_context.last_user_message_at = '2026-03-09T08:00:00.000Z';
    state.temporal_context.cadence_baseline_hours = 4;
    state.current_emotion_state.sparse_tags.anxiety = 42;
    await store.saveState(state);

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
        content: 'this still feels rough',
        timestamp: '2026-03-09T16:00:00.000Z',
      },
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0,
          sadness: 0.1,
          anger: 0.1,
          anxiety: 0.2,
          longing: 0,
        },
        cognitive_projection: 'still feeling strained and wary',
      }),
    });

    const loaded = await store.loadState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
    });

    expect(result.base_state.threshold_overrides.trigger_initiative).toBeGreaterThan(0);
    expect(loaded?.threshold_overrides.trigger_initiative).toBeGreaterThan(0);
    expect(result.decision_basis.threshold_override_active).toBe(true);
    expect(result.decision_basis.threshold_override_keys).toContain('trigger_initiative');
    expect(result.decision_basis.cadence_gap_hours).toBe(6);
    expect(result.decision_basis.cadence_deviation_hours).toBe(1.4);
    expect(typeof result.decision_basis.cadence_rhythm_state).toBe('string');
  });

  it('routes a reassurance-seeking soft approach into reassurance_request', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 10;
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
        content: 'I just needed to know this is still okay',
        timestamp: '2026-03-11T11:00:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.11,
          trust: 0.1,
          sadness: 0,
          anger: 0,
          anxiety: 0.2,
          longing: 0.2,
        },
        cognitive_projection: 'quietly looking for a little reassurance',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('reassurance_request');
    expect(result.plan.content_strategy.emotional_tone).toBe('quiet_reassurance_seeking');
    expect(result.rule_id).toBe('reassurance_seeking_signal');
  });

  it('keeps mixed emotional-presence turns on reassurance_request when visible anxiety is also present', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 76;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 8;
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
        content: 'I wanted you to know it landed, but I also needed a little steadiness',
        timestamp: '2026-03-11T12:10:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.18,
          sadness: 0,
          anger: 0,
          anxiety: 0.12,
          longing: 0.22,
        },
        cognitive_projection: 'emotionally present but quietly looking for steadiness',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('reassurance_request');
    expect(result.rule_id).toBe('reassurance_seeking_signal');
  });

  it('keeps mild reassurance-seeking with trust on reassurance_request when there is no real repair signature', async () => {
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
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 6;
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
        content: 'I just need a little steadiness from this',
        timestamp: '2026-03-11T13:10:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.11,
          trust: 0.18,
          sadness: 0,
          anger: 0,
          anxiety: 0.16,
          longing: 0.12,
        },
        cognitive_projection: 'quietly asking for a little steadiness without visible repair work',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('reassurance_request');
    expect(result.rule_id).toBe('reassurance_seeking_signal');
  });

  it('routes a curious soft approach into open_question instead of ordinary low-pressure contact', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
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
        content: 'what was that part like for you?',
        timestamp: '2026-03-11T13:40:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 1.0,
        },
        emotional_interpretation: {
          joy: 0.08,
          trust: 0.1,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.22,
        },
        cognitive_projection: 'gently asking a curious follow-up question to understand a little more',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('open_question');
    expect(result.plan.interaction_constraints.may_ask_question).toBe(true);
    expect(result.plan.interaction_constraints.question_count_max).toBe(1);
    expect(result.rule_id).toBe('curious_open_question');
  });

  it('routes a calm soft approach into closure when the moment is better settled than reopened', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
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
        content: 'okay, that is enough for now',
        timestamp: '2026-03-11T11:20:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'neutral_reply' as any,
          importance: 0.3,
        },
        emotional_interpretation: {
          joy: 0.05,
          trust: 0,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.05,
        },
        cognitive_projection: 'quietly settling the moment without asking for more',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('closure');
    expect(result.plan.content_strategy.emotional_tone).toBe('calm_settling');
    expect(result.rule_id).toBe('gentle_closure_signal');
  });

  it('keeps an ambiguous calm soft-contact turn on low_pressure_checkin', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 78;
    pre.relationship_profile.rupture_load = 8;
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
        content: 'just leaving a small calm touch here',
        timestamp: '2026-03-11T12:40:00.000Z',
      },
      system1: makeSystem1({
        event_classification: {
          type: 'neutral_reply' as any,
          importance: 0.3,
        },
        emotional_interpretation: {
          joy: 0.05,
          trust: 0.05,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.05,
        },
        cognitive_projection: 'a small calm touch that still keeps connection lightly open',
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(result.rule_id).toBe('soft_approach_low_pressure');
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

    assertReady(result);
    assertReady(result);
    assertReady(result);
    assertReady(result);
    assertReady(result);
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

    assertReady(result);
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

    assertReady(result);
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

    assertReady(result);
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

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(result.plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(result.decision_basis.user_initiated_repair_return_window).toBe(true);
    expect(result.decision_basis.reciprocal_response_window).toBe(false);
    expect(result.decision_basis.warm_repair_buffer).toBe(true);
  });

  it('treats a Chinese apology return as repair_acknowledgement even when upstream projection stays generic', async () => {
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
        content: '对不起，是我的错，我刚刚处理得很差。',
        timestamp: '2026-03-09T10:24:30.000Z',
      },
      system1: makeSystem1({
        cognitive_projection: 'gentle reconnection',
        emotional_interpretation: {
          trust: 0.04,
          sadness: 0.02,
          anger: 0.01,
          anxiety: 0.01,
        },
      }),
    });

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(result.rule_id).toBe('repair_signal_or_marked_hurt');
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

    assertReady(result);
    expect(result.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(result.plan.speech_act_blueprint.delivery_style).toBe('single');
    expect(result.plan.content_strategy.emotional_tone).toBe('warm_reflective');
    expect(result.decision_basis.user_initiated_return_window).toBe(true);
    expect(result.decision_basis.reciprocal_response_window).toBe(false);
    expect(result.decision_basis.reciprocity_missing_guard).toBe(false);
    expect(result.decision_basis.warm_low_pressure_buffer).toBe(true);
  });

  it('runs proactive limited entry without user-turn ingestion', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.temporal_context.last_user_message_at = '2026-03-09T10:05:00.000Z';
    pre.temporal_context.last_state_settled_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.turn_count = 12;
    await store.saveState(pre);

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedProactiveEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'proactive_authorized',
        timestamp: '2026-03-09T10:40:00.000Z',
      },
      interpretation: {
        event_interpretation: {
          timing_read: 'on_time',
          interaction_read: 'gentle_safe_reach_out',
          primary_meaning: 'gentle_safe_reach_out',
          significance: 0.58,
        },
        signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
        affect_delta_hint: { valence: 4, arousal: 2, tags: { anticipation: 6 } },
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
      },
    });

    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('expected proactive ready result');
    expect(result.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(result.rule_id).toBe('proactive_low_pressure_checkin');
    expect(result.base_state.temporal_context.last_user_message_at).toBe('2026-03-09T10:05:00.000Z');
    expect(result.base_state.temporal_context.turn_count).toBe(12);
    expect(result.base_state.temporal_context.last_state_settled_at).toBe('2026-03-09T10:40:00.000Z');
  });

  it('allows proactive limited entry to route pending retelling hooks without user-turn ingestion', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const pre = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.temporal_context.last_user_message_at = '2026-03-09T10:05:00.000Z';
    pre.temporal_context.turn_count = 12;
    await store.saveState(pre);

    await publicLifeStore.saveRetellingHook({
      hook_id: 'hook-proactive-retelling',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-proactive-retelling',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed quietly',
      tellable_summary: 'brought back a small thing',
      retelling_pressure: 'low',
      created_at: '2026-03-09T10:30:00.000Z',
      consumed: false,
    });

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedProactiveEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'proactive_authorized',
        timestamp: '2026-03-09T10:40:00.000Z',
      },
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

    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('expected proactive ready result');
    expect(result.plan.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(result.rule_id).toBe('unconsumed_retelling_hook');
    expect(result.retelling_hook_consumption_pending).toBe(true);
    expect(result.base_state.temporal_context.last_user_message_at).toBe('2026-03-09T10:05:00.000Z');
    expect(result.base_state.temporal_context.turn_count).toBe(12);

    const pendingAfter = await publicLifeStore.loadPendingRetellingHooks('char-a', 'user-a');
    expect(pendingAfter).toHaveLength(1);
  });

  it('drops proactive limited entry instead of throwing when the resolved act is not proactive-safe', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedProactiveEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'proactive_authorized',
        timestamp: '2026-03-09T10:40:00.000Z',
      },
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
        behavior_hint: { stance: 'soft_approach', urgency: 10, reply_pressure: 'low', delivery_bias: 'minimal', await_reply_from_user: false },
      },
      test_override: {
        preResolvedActType: 'emotional_bid',
      },
    });

    expect(result.status).toBe('drop');
    if (result.status === 'drop') {
      expect(result.drop_reason).toBe('UNSUPPORTED_PROACTIVE_ACT');
      expect(result.base_state.await_contract.status).toBe('none');
      expect(result.base_state.temporal_context.last_character_message_at).toBeNull();
    }
  });

  it('drops proactive limited entry before planner when hard boundary pre-check sees intimacy escalation', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const base = resolveDomainPolicy({
      domain_profile: 'companion_safe',
    });

    const result = await (await import('../behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedProactiveEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'proactive_authorized',
        timestamp: '2026-03-12T12:05:00.000Z',
      },
      interpretation: {
        event_interpretation: {
          timing_read: 'proactive_authorized',
          interaction_read: 'gentle_safe_reach_out',
          primary_meaning: 'flirtatious intimate escalation',
          significance: 0.75,
        },
        signals: { warmth: 20, engagement: 24, repair: 0, boundary: 12 },
        affect_delta_hint: { valence: 4, arousal: 30, tags: { longing: 18 } },
        relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 32,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: false,
        },
      },
      domain_policy: {
        ...base,
        boundary_policy: {
          ...base.boundary_policy,
          block_proactive_intimacy: true,
        },
      },
    });

    expect(result.status).toBe('drop');
    if (result.status !== 'drop') {
      throw new Error('expected hard-boundary drop');
    }
    expect(result.drop_reason).toBe('HARD_BOUNDARY_VIOLATION');
    expect(result.rule_id).toBe('hard_boundary_violation');
    expect(result.rule_summary).toContain('proactive_intimacy_blocked');
  });

});
