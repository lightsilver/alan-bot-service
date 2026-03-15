import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { createTestAlanEngine } from '../../testkit/engine-factory.js';

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

afterEach(() => {
  vi.restoreAllMocks();
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

function makeOpenAIStreamingResponse(chunks: string[], usage = { prompt_tokens: 12, completion_tokens: 6 }): Response {
  const body = chunks
    .map((text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
    .join('')
    + `data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }], usage })}\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
    },
  });
}

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'steady',
      interaction_read: 'open',
      primary_meaning: 'gentle reconnection',
      significance: 72,
    },
    signals: {
      warmth: 76,
      engagement: 68,
      repair: 12,
      boundary: 10,
    },
    affect_delta_hint: {
      valence: 8,
      arousal: 4,
      tags: { curious: 12 },
    },
    relationship_delta_hint: {
      trust: 4,
      safety: 3,
      rupture_load: -2,
      interaction_momentum: 8,
      initiative_habit: 1,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 24,
      reply_pressure: 'low',
      delivery_bias: 'short_split',
      await_reply_from_user: true,
    },
  };
}

describe('AlanEngine behavior runtime wiring', () => {
  it('uses the workspace-backed canonical package bootstrap path for runtime state', async () => {
    workspacePath = createTempWorkspace('alan-engine-runtime-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 胆小、害怕打扰、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 我在。你慢慢说。',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.personality_profile.inhibition).not.toBe(50);
    expect(state.goal_stack.domain_goals).toEqual(['maintain_engagement']);
  });

  it('bridges behavior runtime into scoped public-life records that surface through profile and plaza reads', async () => {
    workspacePath = createTempWorkspace('alan-engine-behavior-public-life-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    const bridge = engine as unknown as {
      runBehaviorPublicLifeBridge: (input: {
        user_id: string;
        session_id: string;
        domain_profile: 'creator_adult';
        event: {
          type: 'user_message';
          content: string;
          timestamp: string;
        };
        s1_output: EventInterpretationOutput;
      }) => Promise<{
        public_life: {
          created_offer: boolean;
          created_dispatch: boolean;
          created_retelling_hook: boolean;
        };
        retelling: {
          consumed_pending_hook: boolean;
        };
      }>;
    };

    const result = await bridge.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });

    expect(result.public_life).toEqual(expect.objectContaining({
      created_offer: true,
      created_dispatch: true,
      created_retelling_hook: true,
    }));
    expect(result.retelling.consumed_pending_hook).toBe(false);

    const profile = await engine.getPublicProfile({ user_id: 'user-a' });
    expect(profile.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));

    const plaza = await engine.getPlazaReadModel({ user_id: 'user-a' });
    expect(plaza.plazas).toHaveLength(1);
    expect(plaza.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engine.destroy();
  });

  it('persists bridge-written public-life data across engine recreation for the same workspace', async () => {
    workspacePath = createTempWorkspace('alan-engine-public-life-restart-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const makeEngine = () => createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const engineA = makeEngine();
    const state = await engineA.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engineA.behaviorRuntimeStore.saveState(state);

    await engineA.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });
    engineA.destroy();

    const engineB = makeEngine();
    const profile = await engineB.getPublicProfile({ user_id: 'user-a' });
    const plaza = await engineB.getPlazaReadModel({ user_id: 'user-a' });

    expect(profile.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));
    expect(plaza.plazas).toHaveLength(1);
    expect(plaza.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engineB.destroy();
  });

  it('resolves an active await contract before processing public-life bridge input', async () => {
    workspacePath = createTempWorkspace('alan-engine-public-life-await-contract-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.await_contract = {
      status: 'active',
      target: 'user',
      kind: 'emotional_bid',
      urgency: 3,
      response_weight: 0.7,
      temporal_bounds: {
        created_at: '2026-03-07T10:00:00.000Z',
        soft_expires_at: '2026-03-07T12:00:00.000Z',
        hard_expires_at: '2026-03-07T14:00:00.000Z',
        sleep_pause_enabled: false,
      },
      breach_penalty: {
        rupture_weight: 'medium',
        safety_weight: 'medium',
      },
    };
    state.temporal_context.awaiting_reply_from = 'user';
    await engine.behaviorRuntimeStore.saveState(state);
    const result = await engine.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });

    expect(result.public_life).toEqual(expect.objectContaining({
      created_offer: false,
      created_dispatch: false,
      created_retelling_hook: false,
    }));

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    expect(after.await_contract.status).toBe('resolved');
    expect(after.temporal_context.awaiting_reply_from).toBe('none');

    engine.destroy();
  });

  it('blocks public-life materialization when control-plane commissioning is not eligible', async () => {
    workspacePath = createTempWorkspace('alan-engine-public-life-commissioning-blocked-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    (engine as any).getBehaviorRuntimeControlPlaneDebug = async () => ({
      activation_readiness: {
        lifecycle_state: 'activation_ready',
        commissioning_state: 'blocked',
        private_activation_ready: true,
        public_activation_ready: false,
        blockers: [],
        warnings: [],
      },
      bootstrap_source: {},
      artifacts: {},
    });

    const result = await engine.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });

    expect(result.public_life.created_offer).toBe(false);
    expect(result.public_life.created_dispatch).toBe(false);
    expect(result.public_life.created_retelling_hook).toBe(false);

    const profile = await engine.getPublicProfile({ user_id: 'user-a' });
    if (!profile.public_presence_summary) throw new Error('expected public presence summary');
    expect(profile.public_presence_summary.status).toBe('inactive');

    engine.destroy();
  });



  it('surfaces a pending retelling hook in limited decision basis and routes to retelling_update', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-pending-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    const bridge = engine as unknown as {
      runBehaviorPublicLifeBridge: (input: {
        user_id: string;
        session_id: string;
        domain_profile: 'creator_adult';
        event: { type: 'user_message'; content: string; timestamp: string };
        s1_output: EventInterpretationOutput;
      }) => Promise<{ public_life: { created_retelling_hook: boolean } }>;
    };

    const bridgeResult = await bridge.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-09T11:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });
    expect(bridgeResult.public_life.created_retelling_hook).toBe(true);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-pending',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to bring back a small thing I noticed.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:01:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:01:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to bring back a small thing I noticed.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-retelling-frame-risk',
      timestamp: '2026-03-09T11:11:00.000Z',
      event: { trigger: 'user_message', content: 'hi again' },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:11:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:11:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: { total_entries: 0, candidate_ids: [], activated_ids: [], candidate_scores: [] },
      fault_injection: { enabled: false, applied: [] },
      metrics: {
        timestamp: '2026-03-09T11:11:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'You crossed my mind.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:01:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_pending).toBe(true);
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending public-life retelling hook takes priority for this turn.');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_source_type).toBe('social_echo_return');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_pressure).toBe('medium');
    expect(result.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_content_frame?.core_message).toBe('lightly_share_a_recent_public_life_result');
    expect(result.kernel_entry?.retelling_audit).toEqual({
      anchor_kind: 'social_echo_return',
      anchor_summary: '想去广场转转，回来讲给你听',
      retelling_pressure: 'medium',
      relationship_rendering: 'warm_reflective',
      fact_stability_rule: 'Preserve hard public event anchors. Do not contradict already published facts.',
    });

    const pendingAfter = await engine.publicLifeStore.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pendingAfter).toHaveLength(0);

    engine.destroy();
  });


  it('blocks a warm reach-out when limited path is routing a pending retelling hook', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-frame-risk-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['You crossed my mind.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
        system2_api_format: 'openai',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    const bridge = engine as unknown as {
      runBehaviorPublicLifeBridge: (input: {
        user_id: string;
        session_id: string;
        domain_profile: 'creator_adult';
        event: { type: 'user_message'; content: string; timestamp: string };
        s1_output: EventInterpretationOutput;
      }) => Promise<{ public_life: { created_retelling_hook: boolean } }>;
    };

    await bridge.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-09T11:10:00.000Z',
      },
      s1_output: makeInterpretation(),
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-frame-risk',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:11:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:11:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-retelling-frame-risk',
      timestamp: '2026-03-09T11:11:00.000Z',
      event: { trigger: 'user_message', content: 'hi again' },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:11:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:11:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: { total_entries: 0, candidate_ids: [], activated_ids: [], candidate_scores: [] },
      fault_injection: { enabled: false, applied: [] },
      metrics: {
        timestamp: '2026-03-09T11:11:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'You crossed my mind.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:11:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('CONTENT_FRAME_MISMATCH');
    expect(result.reply).toBe('I wanted to bring back a small thing and tell you first.');

    const trace = engine.traceWriter.getById('trace-limited-retelling-frame-risk');
    expect(trace?.kernel_entry?.limited_decision_basis?.retelling_pending).toBe(true);
    expect(trace?.kernel_entry?.limited_decision_basis?.retelling_source_type).toBe('social_echo_return');
    expect(trace?.kernel_entry?.limited_decision_basis?.retelling_pressure).toBe('medium');
    expect(trace?.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe(false);
    expect(trace?.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe(false);
    expect(trace?.kernel_entry?.limited_reply_validation_errors).toContain('CONTENT_FRAME_MISMATCH');

    engine.destroy();
  });


  it('uses a brighter retelling tone when the pending hook comes from a primary high-pressure return', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-bright-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-primary-bright',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-primary',
      source_type: 'primary_encounter_return',
      event_anchor_summary: 'dispatch completed in midnight plaza',
      tellable_summary: 'met someone who stayed on my mind',
      retelling_pressure: 'high',
      created_at: '2026-03-09T11:20:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-bright',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:21:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:21:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:21:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_source_type).toBe('primary_encounter_return');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_pressure).toBe('high');
    expect(result.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.settled_retelling_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('retelling_bright');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('retelling_intensity_depth_momentum');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending retelling comes from a stronger public-life return, and the relationship is steady enough for the share to land as a more settled bright return.');
    expect(result.kernel_entry?.limited_reason_family).toBe('retelling_settled');
    expect(result.kernel_entry?.limited_stability_band).toBe('settled');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('bright_return');
    expect(result.reply).toBe('I wanted to bring back something that stayed with me.');

    engine.destroy();
  });



  it('keeps a primary high-pressure retelling more measured when relationship momentum has cooled', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-cooled-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    pre.temporal_context.interaction_momentum = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-primary-cooled',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-primary-cooled',
      source_type: 'primary_encounter_return',
      event_anchor_summary: 'dispatch completed in midnight plaza',
      tellable_summary: 'met someone who stayed on my mind',
      retelling_pressure: 'high',
      created_at: '2026-03-09T11:25:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-cooled',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:26:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:26:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:26:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_retelling_guard).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_guard_kind).toBe('retelling');
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBeUndefined();
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending retelling is strong, but recent momentum has cooled, so the share stays measured.');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');

    engine.destroy();
  });

  it('keeps pending retelling routed to retelling_update even when rupture load is already high', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-vs-rupture-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.rupture_load = 36;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-retelling-vs-rupture',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-vs-rupture',
      source_type: 'social_echo_return',
      event_anchor_summary: 'dispatch completed in midnight plaza',
      tellable_summary: 'brought back a small return',
      retelling_pressure: 'medium',
      created_at: '2026-03-09T11:30:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-vs-rupture',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to bring back a small thing I noticed.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:31:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:31:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.02, sadness: 0.10, anger: 0.10, anxiety: 0.08 },
        cognitive_projection: 'guarded return after repeated strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to bring back a small thing I noticed.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:31:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_decision_basis?.high_rupture_state).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.retelling_pending).toBe(true);

    engine.destroy();
  });


  it('keeps retelling quiet when the pending hook is only an ambient low-pressure return', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-quiet-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-retelling-quiet',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-quiet',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed in a quiet street',
      tellable_summary: 'noticed the night air for a second',
      retelling_pressure: 'low',
      created_at: '2026-03-09T11:40:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-quiet',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to bring back a small thing I noticed.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:41:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:41:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to bring back a small thing I noticed.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hi again',
      timestamp: '2026-03-09T11:41:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_source_type).toBe('ambient_return');
    expect(result.kernel_entry?.limited_decision_basis?.retelling_pressure).toBe('low');
    expect(result.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('retelling_quiet');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('retelling_ambient_lightness');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('quiet_observational');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending retelling is only a light ambient return, so the kernel keeps the share understated.');

    engine.destroy();
  });

  it('warms an ambient retelling when the user comes back on their own to receive the share', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-user-return-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 74;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 38;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-retelling-user-return',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-user-return',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed in a quiet street',
      tellable_summary: 'noticed the night air for a second',
      retelling_pressure: 'low',
      created_at: '2026-03-09T11:45:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-user-return',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:46:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:46:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'tell me',
      timestamp: '2026-03-09T11:46:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_decision_basis?.user_initiated_retelling_return_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_retelling_return_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('retelling_return');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('retelling_user_return');
    expect(result.kernel_entry?.limited_reason_family).toBe('retelling_user_return');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending retelling is light, and the user has come back on their own, so the share can land a little more personally.');
    expect(result.reply).toBe('I wanted to bring back a small thing and tell you first.');

    engine.destroy();
  });

  it('gives a social retelling its own middle-layer explainability when the user comes back on their own', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-retelling-social-return-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    pre.relationship_profile.familiarity_score = 80;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 74;
    pre.temporal_context.awaiting_reply_from = 'none';
    pre.temporal_context.last_user_message_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.last_character_message_at = '2026-03-09T10:20:00.000Z';
    pre.temporal_context.interaction_momentum = 32;
    await engine.behaviorRuntimeStore.saveState(pre);

    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-retelling-social-return',
      character_id: workspacePath.split('/').pop()!,
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-retelling-social-return',
      source_type: 'social_echo_return',
      event_anchor_summary: 'dispatch completed near the plaza',
      tellable_summary: 'a small exchange stayed with me',
      retelling_pressure: 'medium',
      created_at: '2026-03-09T11:45:00.000Z',
      consumed: false,
    });

    const fakeRun = async () => ({
      trace_id: 'trace-limited-retelling-social-return',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T11:46:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T11:46:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'tell me',
      timestamp: '2026-03-09T11:46:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('unconsumed_retelling_hook');
    expect(result.kernel_entry?.limited_decision_basis?.user_initiated_retelling_return_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.social_retelling_return_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_retelling_return_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('retelling_social');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('retelling_social_user_return');
    expect(result.kernel_entry?.limited_reason_family).toBe('retelling_social_return');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('soft_personal_return');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Pending retelling carries a stronger social echo, and the user has come back on their own, so the share can land a little more personally without turning bright.');
    expect(result.reply).toBe('I wanted to bring back something a little closer and tell you first.');

    engine.destroy();
  });

  it('routes heartbeat through scheduler-only kernel handling without invoking the conversational pipeline', async () => {
    workspacePath = createTempWorkspace('alan-engine-entry-guard-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'heartbeat',
      content: 'tick',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'scheduler_only',
      reject_reasons: [],
      domain_policy: expect.objectContaining({
        domain_profile: 'companion_safe',
        boundary_blocked: false,
      }),
    }));

    engine.destroy();
  });

  it('routes cron through scheduler-only kernel handling without invoking the conversational pipeline', async () => {
    workspacePath = createTempWorkspace('alan-engine-cron-entry-guard-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'cron',
      content: 'daily maintenance',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'scheduler_only',
      reject_reasons: [],
      domain_policy: expect.objectContaining({
        domain_profile: 'companion_safe',
        boundary_blocked: false,
      }),
    }));

    engine.destroy();
  });

  it('routes fact_sync through state-only kernel handling without invoking the conversational pipeline', async () => {
    workspacePath = createTempWorkspace('alan-engine-fact-sync-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'fact_sync',
      content: 'sync memory pointers',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      domain_policy: expect.objectContaining({
        domain_profile: 'companion_safe',
        boundary_blocked: false,
      }),
    }));

    engine.destroy();
  });

  it('routes system_event state_update through state-only kernel handling without invoking the conversational pipeline', async () => {
    workspacePath = createTempWorkspace('alan-engine-system-event-state-update-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'system_event',
      content: 'refresh cached counters',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        system_event_subtype: 'state_update',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      trigger_class: 'system_event',
      system_event_subtype: 'state_update',
    }));

    engine.destroy();
  });

  it('routes system_event context_refresh through s1-only handling without invoking the conversational pipeline', async () => {
    workspacePath = createTempWorkspace('alan-engine-system-event-context-refresh-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('IMPULSE.md', '# Impulse\n\nvalue: 0.100\nfired: false\ndecision: suppress\nnarrative: steady\n');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({ system1_api_format: 'openai' } as any),
    });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          tool_calls: [{
            id: 'tool-1',
            type: 'function',
            function: {
              name: 'process_event',
              arguments: JSON.stringify({
                event_classification: { type: 'context_refresh', importance: 0.3 },
                emotional_interpretation: { trust: 0.1 },
                cognitive_projection: 'refreshing internal context after a system change',
                wi_expansion: [],
                impulse_narrative: 'steady',
                memory_consolidation: { should_save: false, summary: '' },
              }),
            },
          }],
        },
        finish_reason: 'tool_calls',
      }],
      usage: { prompt_tokens: 12, completion_tokens: 8 },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));

    const result = await engine.run({
      trigger: 'system_event',
      content: 'reload ambient context',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        system_event_subtype: 'context_refresh',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 's1_only',
      trigger_class: 'system_event',
      system_event_subtype: 'context_refresh',
      s1_audit: expect.objectContaining({
        interaction_read: 'context_refresh',
      }),
    }));

    engine.destroy();
  });

  it('keeps social_notification internal by default with no delivery attempt', async () => {
    workspacePath = createTempWorkspace('alan-engine-social-internal-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'social_notification',
      content: '[Social] quiet update',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      trigger_class: 'social_notification',
      social_notification_audit: {
        visibility: 'internal',
        promoted: false,
        delivery_scope: 'none',
      },
    }));

    engine.destroy();
  });

  it('promotes social_notification into constrained visible delivery when requested', async () => {
    workspacePath = createTempWorkspace('alan-engine-social-visible-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-social-visible',
      decision: 'reply',
      actions: [
        { type: 'reply', content: 'first visible ping', delivery_mode: 'burst' },
        { type: 'reply', content: 'second visible ping', delivery_mode: 'burst' },
        { type: 'update_memory', content: 'social echo' },
      ],
      metrics: {
        timestamp: '2026-03-09T10:00:00.000Z',
        trigger: 'social_notification',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply', 'reply', 'update_memory'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.8, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:00:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'social_notification', importance: 0.6 },
        emotional_interpretation: { joy: 0.1, trust: 0.1 },
        cognitive_projection: 'social update feels worth acknowledging',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy social reply',
      delivery_mode: 'burst',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'social_notification',
      content: '[Social] promoted update',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        social_notification_visibility: 'visible',
        social_notification_delivery_scope: 'minimal',
      },
    });

    expect(fakeRun).toHaveBeenCalledTimes(1);
    expect(result.actions).toEqual([
      { type: 'reply', content: 'first visible ping', delivery_mode: 'minimal' },
      { type: 'update_memory', content: 'social echo' },
    ]);
    expect(result.delivery_mode).toBe('minimal');
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      trigger_class: 'social_notification',
      social_notification_audit: {
        visibility: 'visible',
        promoted: true,
        delivery_scope: 'minimal',
      },
    }));

    engine.destroy();
  });

  it('keeps monetization_event purchase_completed internal with no delivery attempt', async () => {
    workspacePath = createTempWorkspace('alan-engine-monetization-purchase-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'monetization_event',
      content: '[Commerce] purchase completed',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        monetization_event_subtype: 'purchase_completed',
      },
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      trigger_class: 'monetization_event',
      monetization_event_subtype: 'purchase_completed',
      monetization_event_audit: {
        acknowledgement_eligible: false,
        delivery_scope: 'none',
      },
    }));

    engine.destroy();
  });

  it('constrains monetization_event gift_received to a single visible acknowledgement', async () => {
    workspacePath = createTempWorkspace('alan-engine-monetization-gift-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-monetization-gift',
      decision: 'reply',
      actions: [
        { type: 'reply', content: 'first thank-you', delivery_mode: 'burst' },
        { type: 'reply', content: 'second thank-you', delivery_mode: 'burst' },
        { type: 'update_memory', content: 'gift acknowledged' },
      ],
      metrics: {
        timestamp: '2026-03-09T10:00:00.000Z',
        trigger: 'monetization_event',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply', 'reply', 'update_memory'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.8, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:00:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'gift_received', importance: 0.6 },
        emotional_interpretation: { joy: 0.1, trust: 0.1 },
        cognitive_projection: 'a small thank-you is enough here',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy monetization reply',
      delivery_mode: 'burst',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'monetization_event',
      content: '[Commerce] gift received',
      timestamp: '2026-03-09T10:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        monetization_event_subtype: 'gift_received',
      },
    });

    expect(fakeRun).toHaveBeenCalledTimes(1);
    expect(result.actions).toEqual([
      { type: 'reply', content: 'first thank-you', delivery_mode: 'single' },
      { type: 'update_memory', content: 'gift acknowledged' },
    ]);
    expect(result.delivery_mode).toBe('single');
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      trigger_class: 'monetization_event',
      monetization_event_subtype: 'gift_received',
      monetization_event_audit: {
        acknowledgement_eligible: true,
        delivery_scope: 'single',
      },
    }));

    engine.destroy();
  });



  it('uses the configured behavior kernel entry mode instead of hardcoding canary', async () => {
    workspacePath = createTempWorkspace('alan-engine-entry-mode-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        behavior_kernel_entry_mode: 'off',
      } as any),
    });
    const fakeRun = vi.fn();
    (engine as any).pipeline.run = fakeRun;
    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:01:00.000Z',
    });

    expect(fakeRun).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
      domain_policy: expect.objectContaining({
        domain_profile: 'companion_safe',
        boundary_blocked: false,
      }),
    }));

    engine.destroy();
  });



  it('records limited entry capabilities for user_message without enabling higher-risk side effects', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-entry-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:05:00.000Z',
    });

    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    }));

    engine.destroy();
  });



  it('lets user_message limited entry update behavior runtime state without creating public-life side effects', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-entry-state-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const before = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    before.goal_stack.turn_goals = ['propose_public_dispatch'];
    await engine.behaviorRuntimeStore.saveState(before);

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:10:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
      },
    });

    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    }));

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    expect(after.temporal_context.turn_count).toBeGreaterThan(before.temporal_context.turn_count);
    expect(after.temporal_context.last_user_message_at).toBe('2026-03-09T10:10:00.000Z');

    const plaza = await engine.getPlazaReadModel({ user_id: 'user-a' });
    expect(plaza.plazas).toHaveLength(0);

    const profile = await engine.getPublicProfile({ user_id: 'user-a' });
    expect(profile.public_presence_summary?.status).toBe('inactive');

    engine.destroy();
  });



  it('keeps a limited-mode reply unchanged when it already satisfies planner constraints', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-validated-pass-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['我在呢。', '[SPLIT]', '慢慢说。']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-valid-pass',
      decision: 'reply',
      actions: [{ type: 'reply', content: '我在呢。慢慢说。', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:18:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:18:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: '我在呢。慢慢说。',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-semantic-risk',
      timestamp: '2026-03-09T10:37:00.000Z',
      event: {
        trigger: 'user_message',
        content: 'hello there',
      },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: {
        total_entries: 0,
        candidate_ids: [],
        activated_ids: [],
        candidate_scores: [],
      },
      fault_injection: {
        enabled: false,
        applied: [],
      },
      metrics: {
        timestamp: '2026-03-09T10:37:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'Stay with me.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:18:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.reply).toBe('我在呢。[SPLIT]慢慢说。');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.kernel_entry?.trigger_class).toBe('user_message');
    expect(result.kernel_entry?.s1_audit?.interaction_read).toBeTypeOf('string');
    expect(result.kernel_entry?.failure_policy).toBeNull();
    expect(result.kernel_entry?.tool_blueprint_audit).toEqual({
      requested: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
      execution_status: 'not_requested',
    });
    expect(result.kernel_entry?.media_blueprint_audit).toEqual({
      enabled: false,
      artifact_type: null,
      source_mode: null,
      artifact_intent: null,
      caption_required: false,
      execution_status: 'disabled',
    });
    expect(result.kernel_entry?.cognitive_modifier_audit).toEqual({
      proposed_count: 0,
      accepted_count: 0,
      accepted_tags: [],
      rejected: [],
    });
    expect(result.kernel_entry?.delivery_audit).toEqual({
      attempted: true,
      committed: true,
      outcome: 'committed',
    });
    expect(result.kernel_entry?.ownership_audit?.asserted).toBe(true);
    expect(result.kernel_entry?.ownership_audit?.passed).toBe(true);
    expect(result.kernel_entry?.ownership_audit?.stages).toEqual([
      'event_ingestion',
      'event_processor',
      'event_settlement',
      'delivery_commit',
    ]);

    engine.destroy();
  });



  it('falls back to a safe limited reply when the legacy reply violates planner constraints', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-safe-fallback-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-safe-fallback',
      decision: 'reply',
      actions: [{ type: 'reply', content: '你现在在做什么？还顺利吗？要不要我陪你聊聊最近的新计划？', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:19:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:19:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.5 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: '你现在在做什么？还顺利吗？要不要我陪你聊聊最近的新计划？',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-semantic-risk',
      timestamp: '2026-03-09T10:37:00.000Z',
      event: {
        trigger: 'user_message',
        content: 'hello there',
      },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.5 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: {
        total_entries: 0,
        candidate_ids: [],
        activated_ids: [],
        candidate_scores: [],
      },
      fault_injection: {
        enabled: false,
        applied: [],
      },
      metrics: {
        timestamp: '2026-03-09T10:37:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'Stay with me.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:19:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.reply).not.toContain('？');
    expect(result.reply).not.toContain('新计划');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(Array.isArray(result.kernel_entry?.limited_reply_validation_errors)).toBe(true);
    expect(result.kernel_entry?.trigger_class).toBe('user_message');
    expect(result.kernel_entry?.failure_policy?.strategy).toBe('FALLBACK_SAFE_TEMPLATE');
    expect(result.kernel_entry?.failure_policy?.failure_node).toBe('S2_CONSTRAINT_VIOLATION');
    expect(result.kernel_entry?.delivery_audit).toEqual({
      attempted: true,
      committed: true,
      outcome: 'committed',
    });
    expect(result.kernel_entry?.ownership_audit?.stages).toEqual([
      'event_ingestion',
      'event_processor',
      'event_settlement',
      'delivery_commit',
    ]);

    engine.destroy();
  });



  it('lets limited entry planner override legacy delivery cadence with a safer planner-driven mode', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-delivery-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-delivery',
      decision: 'reply',
      actions: [{ type: 'reply', content: `第一段。\n\n第二段。`, delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:20:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:20:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.0, sadness: 0.0, anger: 0.0, anxiety: 0.0 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: `第一段。\n\n第二段。`,
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:20:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.delivery_mode).toBe('fragmented');

    engine.destroy();
  });

  it('surfaces emotional_bid through limited kernel-entry audit when the turn carries clearer emotional presence', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-emotional-bid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 74;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-emotional-bid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Tell me you felt that too?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T10:40:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T10:40:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.2, trust: 0.18, longing: 0.22 },
        cognitive_projection: 'quietly letting the other person know the turn really landed',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Tell me you felt that too?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'that actually mattered to me',
      timestamp: '2026-03-11T10:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('emotional_bid');
    expect(result.kernel_entry?.limited_rule_id).toBe('emotional_presence_bid');
    expect(result.kernel_entry?.limited_reason_family).toBe('emotional_bid');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('gentle_open_emotion');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn carries clear emotional presence without repair or withdrawal pressure, so the kernel prefers a restrained emotional bid over ordinary low-pressure contact.');
    expect(result.reply).toBe('I wanted you to know that reached me.');

    engine.destroy();
  });

  it('surfaces reassurance_request through limited kernel-entry audit when the turn lightly seeks steadiness', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-reassurance-request-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 10;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-reassurance-request',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Please tell me right now that we are okay.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T11:00:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T11:00:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.11, trust: 0.1, anxiety: 0.2, longing: 0.2 },
        cognitive_projection: 'quietly looking for a little reassurance',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Please tell me right now that we are okay.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I just needed to know this is still okay',
      timestamp: '2026-03-11T11:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_rule_id).toBe('reassurance_seeking_signal');
    expect(result.kernel_entry?.limited_reason_family).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('quiet_reassurance_seeking');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn lightly seeks steadiness without repair or withdrawal pressure, so the kernel prefers a restrained reassurance request over ordinary soft contact.');
    expect(result.reply).toBe('I just needed a little steadiness from this.');

    engine.destroy();
  });

  it('keeps mixed emotional presence routed to reassurance_request when visible anxiety is also present', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-reassurance-over-emotional-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 76;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-reassurance-over-emotional',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Please tell me right now that we are okay.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T12:10:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T12:10:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.2, trust: 0.18, anxiety: 0.12, longing: 0.22 },
        cognitive_projection: 'emotionally present but quietly looking for steadiness',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Please tell me right now that we are okay.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I wanted you to know it landed, but I also needed a little steadiness',
      timestamp: '2026-03-11T12:10:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_rule_id).toBe('reassurance_seeking_signal');
    expect(result.reply).toBe('I just needed a little steadiness from this.');

    engine.destroy();
  });

  it('keeps mild reassurance-seeking with trust on reassurance_request when there is no real repair signature', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-reassurance-not-repair-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 6;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-reassurance-not-repair',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Please tell me right now that we are okay.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T13:10:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T13:10:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.11, trust: 0.18, anxiety: 0.16, longing: 0.12 },
        cognitive_projection: 'quietly asking for a little steadiness without visible repair work',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Please tell me right now that we are okay.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I just need a little steadiness from this',
      timestamp: '2026-03-11T13:10:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_rule_id).toBe('reassurance_seeking_signal');

    engine.destroy();
  });

  it('surfaces open_question audit visibility when grounded follow-up curiosity is selected', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-open-question-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-open-question',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'What was that like for you?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T13:40:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T13:40:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.08, trust: 0.1, anxiety: 0, longing: 0.22 },
        cognitive_projection: 'gently asking a curious follow-up question to understand a little more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'What was that like for you?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'what was that part like for you?',
      timestamp: '2026-03-11T13:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('open_question');
    expect(result.kernel_entry?.limited_rule_id).toBe('curious_open_question');
    expect(result.kernel_entry?.limited_reason_family).toBe('open_question');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_decision_basis).toMatchObject({
      interaction_read: 'user_message',
      signal_engagement: 3,
      signal_repair: 1,
      signal_boundary: 0,
      curious_follow_up_intent: true,
    });
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn carries a clear grounded follow-up curiosity, so the kernel asks one small open question instead of staying with generic low-pressure contact.');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('curious_and_grounded');
    expect(result.reply).toBe('What was that like for you?');

    engine.destroy();
  });

  it('surfaces closure through limited kernel-entry audit when the turn is better handled as calm settling', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-closure-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-closure',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Can we keep talking about this?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T11:20:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T11:20:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'neutral_reply', importance: 0.3 },
        emotional_interpretation: { joy: 0.05, trust: 0, longing: 0.05 },
        cognitive_projection: 'quietly settling the moment without asking for more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Can we keep talking about this?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'okay, that is enough for now',
      timestamp: '2026-03-11T11:20:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('closure');
    expect(result.kernel_entry?.limited_rule_id).toBe('gentle_closure_signal');
    expect(result.kernel_entry?.limited_reason_family).toBe('closure');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('calm_settling');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn reads as calm settling rather than continued contact, so the kernel prefers a restrained closure over reopening the loop.');
    expect(result.reply).toBe('That is enough for now.');

    engine.destroy();
  });

  it('uses live limited S2 generation for eligible reassurance_request acts when the output is valid', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-reassurance-valid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['I just needed a little steadiness from this.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 10;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-reassurance-valid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:00:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:00:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.11, trust: 0.1, anxiety: 0.2, longing: 0.2 },
        cognitive_projection: 'quietly looking for a little reassurance',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I just needed to know this is still okay',
      timestamp: '2026-03-11T14:00:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.kernel_entry?.limited_s2_attempted).toBe(true);
    expect(result.kernel_entry?.limited_s2_act_eligible).toBe(true);
    expect(result.kernel_entry?.limited_s2_source).toBe('generated');
    expect(result.reply).toBe('I just needed a little steadiness from this.');

    engine.destroy();
  });

  it('falls back when live limited S2 generation for reassurance_request drifts into the wrong act frame', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-reassurance-invalid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['What was that like for you?']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 80;
    pre.relationship_profile.rupture_load = 10;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-reassurance-invalid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:05:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:05:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.11, trust: 0.1, anxiety: 0.2, longing: 0.2 },
        cognitive_projection: 'quietly looking for a little reassurance',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I just needed to know this is still okay',
      timestamp: '2026-03-11T14:05:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('reassurance_request');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I just needed a little steadiness from this.');

    engine.destroy();
  });

  it('uses live limited S2 generation for eligible open_question acts when the output is valid', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-open-question-valid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['What was that like for you?']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-open-question-valid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:10:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:10:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.08, trust: 0.1, anxiety: 0, longing: 0.22 },
        cognitive_projection: 'gently asking a curious follow-up question to understand a little more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'what was that part like for you?',
      timestamp: '2026-03-11T14:10:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('open_question');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.kernel_entry?.limited_s2_attempted).toBe(true);
    expect(result.kernel_entry?.limited_s2_act_eligible).toBe(true);
    expect(result.kernel_entry?.limited_s2_source).toBe('generated');
    expect(result.reply).toBe('What was that like for you?');

    engine.destroy();
  });

  it('falls back when live limited S2 generation for open_question drops the question frame', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-open-question-invalid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['That is enough for now.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-open-question-invalid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:12:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:12:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 1.0 },
        emotional_interpretation: { joy: 0.08, trust: 0.1, anxiety: 0, longing: 0.22 },
        cognitive_projection: 'gently asking a curious follow-up question to understand a little more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'what was that part like for you?',
      timestamp: '2026-03-11T14:12:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('open_question');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('What was that like for you?');

    engine.destroy();
  });

  it('uses live limited S2 generation for eligible closure acts when the output is valid', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-closure-valid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['That is enough for now.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-closure-valid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:15:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:15:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'neutral_reply', importance: 0.3 },
        emotional_interpretation: { joy: 0.05, trust: 0, longing: 0.05 },
        cognitive_projection: 'quietly settling the moment without asking for more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'okay, that is enough for now',
      timestamp: '2026-03-11T14:15:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('closure');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.kernel_entry?.limited_s2_attempted).toBe(true);
    expect(result.kernel_entry?.limited_s2_act_eligible).toBe(true);
    expect(result.kernel_entry?.limited_s2_source).toBe('generated');
    expect(result.reply).toBe('That is enough for now.');

    engine.destroy();
  });

  it('falls back when live limited S2 generation for closure drifts into a warm reach-out frame', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-closure-invalid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['You crossed my mind.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 82;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-closure-invalid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:17:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:17:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'neutral_reply', importance: 0.3 },
        emotional_interpretation: { joy: 0.05, trust: 0, longing: 0.05 },
        cognitive_projection: 'quietly settling the moment without asking for more',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'okay, that is enough for now',
      timestamp: '2026-03-11T14:17:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('closure');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('That is enough for now.');

    engine.destroy();
  });

  it('keeps an ambiguous calm soft-contact turn on low_pressure_checkin in kernel-entry audit', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-soft-contact-not-closure-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 78;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-soft-contact-not-closure',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T12:40:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T12:40:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'neutral_reply', importance: 0.3 },
        emotional_interpretation: { joy: 0.05, trust: 0.05, longing: 0.05 },
        cognitive_projection: 'a small calm touch that still keeps connection lightly open',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'just leaving a small calm touch here',
      timestamp: '2026-03-11T12:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');
    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');

    engine.destroy();
  });

  it('routes direct_message through the local limited kernel path with the same audit surface as user_message', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-direct-message-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-limited-direct-message',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:40:00.000Z',
        trigger: 'direct_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:40:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'direct_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2, longing: 0.1, anxiety: 0, sadness: 0, anger: 0 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'direct_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');
    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(result.kernel_entry?.limited_reply_enforcement).toBeTruthy();
    engine.destroy();
  });

  it('surfaces task_confirmation through limited kernel-entry audit when the user confirms a concrete next step', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-task-confirmation-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-task-confirmation',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'What should we do after that?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T13:55:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T13:55:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.06, trust: 0.12, longing: 0.06 },
        cognitive_projection: 'explicitly confirming the next step is okay and agreeing to proceed with that plan',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'What should we do after that?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'okay, let us do that then',
      timestamp: '2026-03-11T13:55:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('task_confirmation');
    expect(result.kernel_entry?.limited_rule_id).toBe('task_confirmation_signal');
    expect(result.kernel_entry?.limited_reason_family).toBe('task_confirmation');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_decision_basis).toMatchObject({
      interaction_read: 'user_message',
      task_confirmation_intent: true,
    });
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn clearly accepts a concrete next step already on the table, so the kernel gives a brief confirmation without reopening the conversation.');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('grounded_practical');
    expect(result.reply).toBe('Okay, we can do that.');

    engine.destroy();
  });

  it('surfaces repair_bid through limited kernel-entry audit when the user actively tries to mend or reconnect', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-repair-bid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 78;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 14;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-repair-bid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Why did you do that to us?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:10:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:10:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.04, trust: 0.12, sadness: 0.01, anxiety: 0.01, longing: 0.08 },
        cognitive_projection: 'actively trying to reconnect and make this gentler again after a strain',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Why did you do that to us?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I want to make this gentler again',
      timestamp: '2026-03-11T14:10:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('repair_bid');
    expect(result.kernel_entry?.limited_rule_id).toBe('repair_bid_signal');
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_bid');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_decision_basis).toMatchObject({
      interaction_read: 'user_message',
      repair_bid_intent: true,
    });
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn is actively trying to mend or reconnect within an existing repair window, so the kernel answers with a small repair-reaching move instead of only receiving the explanation.');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('gentle_repair_reaching');
    expect(result.reply).toBe('We can ease back into this.');

    engine.destroy();
  });

  it('surfaces protest_bid through limited kernel-entry audit when the user expresses bounded pushback without withdrawing', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-protest-bid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 80;
    pre.relationship_profile.safety_score = 72;
    pre.relationship_profile.attachment_score = 72;
    pre.relationship_profile.rupture_load = 16;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-protest-bid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You always do this.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-11T14:25:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-11T14:25:00.000Z', session_start: '2026-03-11T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.08, sadness: 0.04, anger: 0.03, anxiety: 0.02, longing: 0.03 },
        cognitive_projection: 'quietly pushing back because this did not sit right, but staying in contact',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You always do this.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'that did not sit right with me',
      timestamp: '2026-03-11T14:25:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('protest_bid');
    expect(result.kernel_entry?.limited_rule_id).toBe('protest_bid_signal');
    expect(result.kernel_entry?.limited_reason_family).toBe('protest_bid');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_decision_basis).toMatchObject({
      interaction_read: 'user_message',
      protest_bid_intent: true,
    });
    expect(result.kernel_entry?.limited_decision_summary).toBe('The turn is expressing relational pushback or dissatisfaction, but it remains below full withdrawal and is not yet repair-reaching, so the kernel gives a bounded protest response without escalating or reopening conflict.');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('bounded_protest');
    expect(result.reply).toBe('That did not sit right with me.');

    engine.destroy();
  });



  it('lets limited entry reach a repair acknowledgement fallback when legacy S1 carries mixed trust and hurt', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-repair-ack-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-repair-ack',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Why did you do that?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:24:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.18, sadness: 0.18, anger: 0.08, anxiety: 0.05 },
        cognitive_projection: 'repair attempt after delay',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Why did you do that?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:24:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_behavior_stance).toBe('accept_repair_but_mark_hurt');
    expect(result.kernel_entry?.limited_act_type).toBe('repair_acknowledgement');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_recovery_fragile');
    expect(result.kernel_entry?.limited_decision_basis?.repair_recovery_stage).toBe('fragile');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Repair stays open because the turn still carries a visible repair window, but the relationship is only beginning to recover.');
    expect(result.reply).toBe('I hear you. It still hurt a little.');

    engine.destroy();
  });



  it('lets limited entry reach withdrawal when rupture load is already high even without dismissive label', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-rupture-withdrawal-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.rupture_load = 31;
    pre.temporal_context.interaction_momentum = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-rupture-withdrawal',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Alright then.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:23:40.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:23:40.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.02, sadness: 0.10, anger: 0.10, anxiety: 0.08 },
        cognitive_projection: 'guarded return after repeated strain',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Alright then.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:23:40.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_rule_id).toBe('high_rupture_withdrawal');
    expect(result.kernel_entry?.limited_act_type).toBe('withdrawal_marker');
    expect(result.kernel_entry?.limited_decision_basis?.relationship_fatigue_withdrawal).toBe(true);
    expect(result.kernel_entry?.limited_reason_family).toBe('withdrawal_relationship_fatigue');
    expect(result.kernel_entry?.limited_decision_summary).toBe('Withdrawal is preferred because accumulated rupture is high and the relationship has been cooling into fatigue.');

    engine.destroy();
  });



  it('explains when repair stays open because high trust still buffers the relationship', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-high-trust-repair-summary-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 86;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 14;
    pre.temporal_context.awaiting_reply_from = 'user';
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-high-trust-repair-summary',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:24:30.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:30.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.6, sadness: 0.04, anger: 0.02, anxiety: 0.02 },
        cognitive_projection: 'careful reconnection after strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I know I messed up',
      timestamp: '2026-03-09T10:24:30.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(result.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.repair_significance_gate).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('repair');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('repair_depth_momentum');
    expect(result.kernel_entry?.limited_decision_summary).toBe("Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's returned reply are strong enough to let the tone soften.");
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_warm');
    expect(result.kernel_entry?.limited_decision_basis?.repair_recovery_stage).toBe('settled');
    expect(result.kernel_entry?.limited_stability_band).toBe('settled');
    expect(result.kernel_entry?.limited_decision_summary).toBe("Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's returned reply are strong enough to let the tone soften.");
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');

    engine.destroy();
  });

  it('explains when repair stays warm because the user came back on their own to repair', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-user-return-repair-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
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
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-user-return-repair',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:24:30.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:30.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.6, sadness: 0.04, anger: 0.02, anxiety: 0.02 },
        cognitive_projection: 'careful reconnection after strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I know I messed up',
      timestamp: '2026-03-09T10:24:30.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(result.kernel_entry?.limited_decision_basis?.user_initiated_repair_return_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe(true);
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_user_return');
    expect(result.kernel_entry?.limited_decision_summary).toBe("Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's own return are strong enough to let the tone soften.");
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');

    engine.destroy();
  });





  it('explains when repair stops warming because the relationship has mostly settled already', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-repair-cooldown-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 6;
    pre.temporal_context.interaction_momentum = 28;
    pre.current_emotion_state.sparse_tags.hurt = 18;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-repair-cooldown',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:24:40.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:40.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.5 },
        cognitive_projection: 'careful reconnection after strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I know I messed up',
      timestamp: '2026-03-09T10:24:40.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(result.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.repair_cooldown_guard).toBe(true);
    expect(result.kernel_entry?.limited_decision_summary).toBe('Repair stays open, but the relationship has mostly settled, so the tone no longer leans warmer.');
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_cooldown');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('restrained_hurt_with_relief');

    engine.destroy();
  });

  it('explains when repair stays careful because residual hurt is still high even in a deep relationship', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-residual-hurt-repair-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 14;
    pre.temporal_context.interaction_momentum = 28;
    pre.current_emotion_state.sparse_tags.hurt = 58;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-residual-hurt-repair',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:24:45.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:45.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.5 },
        cognitive_projection: 'careful reconnection after strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I know I messed up',
      timestamp: '2026-03-09T10:24:45.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(result.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.residual_hurt_guard).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBeUndefined();
    expect(result.kernel_entry?.limited_decision_summary).toBe('Repair stays open, but residual hurt is still high, so the tone stays more careful.');
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_residual_hurt');
    expect(result.kernel_entry?.limited_stability_band).toBe('fragile');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('restrained_hurt_with_relief');

    engine.destroy();
  });

  it('explains when repair stays careful because recent momentum has cooled even in a deep relationship', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-cooling-repair-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 84;
    pre.relationship_profile.attachment_score = 82;
    pre.relationship_profile.rupture_load = 14;
    pre.temporal_context.interaction_momentum = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-cooling-repair',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:25:30.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:25:30.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.5 },
        cognitive_projection: 'careful reconnection after strain',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'I know I messed up',
      timestamp: '2026-03-09T10:25:30.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(result.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_repair_guard).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_guard_kind).toBe('repair');
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBeUndefined();
    expect(result.kernel_entry?.limited_decision_summary).toBe('Repair stays open, but recent momentum is still cool, so the tone stays more careful.');
    expect(result.kernel_entry?.limited_reason_family).toBe('repair_cooling');
    expect(result.kernel_entry?.limited_stability_band).toBe('fragile');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('restrained_hurt_with_relief');

    engine.destroy();
  });

  it('explains when low-pressure contact is warmed by durable trust and familiarity', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-warm-buffer-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 92;
    pre.relationship_profile.familiarity_score = 86;
    pre.relationship_profile.safety_score = 86;
    pre.relationship_profile.attachment_score = 78;
    pre.relationship_profile.initiative_habit = 48;
    pre.temporal_context.awaiting_reply_from = 'user';
    pre.temporal_context.interaction_momentum = 54;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-warm-buffer',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to leave you a small thought.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:26:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:26:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to leave you a small thought.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:26:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(result.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocity_missing_guard).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.sustained_momentum_buffer).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_momentum_guard).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warmth_buffer_kind).toBe('low_pressure');
    expect(result.kernel_entry?.limited_decision_basis?.buffer_origin).toBe('low_pressure_depth_initiative_momentum');
    expect(result.kernel_entry?.limited_decision_summary).toBe('No sharper relationship signal is active, and durable trust, attachment, initiative habit, reciprocal reply, and strong still-live momentum let low-pressure contact land as a more settled warm contact.');
    expect(result.kernel_entry?.limited_reason_family).toBe('soft_contact_settled');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');

    engine.destroy();
  });

  it('explains when the user returns on their own and that initiative is enough to warm low-pressure contact', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-user-initiated-return-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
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
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-user-initiated-return',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to leave you a small thought.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:26:15.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:26:15.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to leave you a small thought.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:26:15.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(result.kernel_entry?.limited_decision_basis?.user_initiated_return_window).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocity_missing_guard).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe(true);
    expect(result.kernel_entry?.limited_reason_family).toBe('soft_contact_warm');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('warm_reflective');
    expect(result.kernel_entry?.limited_content_frame?.delivery_style).toBe('single');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The relationship is warm, and the user has come back on their own, so low-pressure contact can land a little warmer.');

    engine.destroy();
  });



  it('explains when low-pressure contact stays tentative because the user has not yet actually replied back into the rhythm', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-reciprocity-wait-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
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
    pre.temporal_context.interaction_momentum = 54;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-reciprocity-wait',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I wanted to leave you a small thought.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:26:30.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:26:30.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I wanted to leave you a small thought.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:26:30.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(result.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.reciprocity_missing_guard).toBe(true);
    expect(result.kernel_entry?.limited_reason_family).toBe('soft_contact_reciprocity_wait');
    expect(result.kernel_entry?.limited_stability_band).toBe('warming');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('shy_but_warm');
    expect(result.kernel_entry?.limited_content_frame?.delivery_style).toBe('short_split');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The relationship is warm, but the user has not yet actually stepped back into the rhythm, so low-pressure contact stays tentative.');

    engine.destroy();
  });

  it('explains when a mature relationship still stays tentative because momentum has cooled off', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-cooling-momentum-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 88;
    pre.relationship_profile.familiarity_score = 84;
    pre.relationship_profile.safety_score = 82;
    pre.relationship_profile.attachment_score = 72;
    pre.relationship_profile.initiative_habit = 40;
    pre.temporal_context.awaiting_reply_from = 'user';
    pre.temporal_context.interaction_momentum = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    const fakeRun = async () => ({
      trace_id: 'trace-limited-cooling-momentum',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:27:00.000Z',
        trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
        emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:27:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.0, sadness: 0.0, anger: 0.0, anxiety: 0.0 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'You crossed my mind.', stream: undefined, segments: undefined, delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:27:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(result.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe(false);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_momentum_guard).toBe(true);
    expect(result.kernel_entry?.limited_decision_basis?.cooling_guard_kind).toBe('low_pressure');
    expect(result.kernel_entry?.limited_decision_summary).toBe('The relationship is warm, but recent momentum has cooled, so low-pressure contact stays tentative.');
    expect(result.kernel_entry?.limited_reason_family).toBe('soft_contact_cooling');
    expect(result.kernel_entry?.limited_stability_band).toBe('fragile');
    expect(result.kernel_entry?.limited_content_frame?.emotional_tone).toBe('shy_but_warm');
    expect(result.kernel_entry?.limited_content_frame?.delivery_style).toBe('short_split');

    engine.destroy();
  });

  it('returns to a softer limited act after rupture load drops below the withdrawal threshold', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-rupture-recovery-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.rupture_load = 31;
    await engine.behaviorRuntimeStore.saveState(pre);

    let callCount = 0;
    const fakeRun = async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          trace_id: 'trace-limited-rupture-recovery-1',
          decision: 'reply',
          actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
          metrics: {
            timestamp: '2026-03-09T10:24:00.000Z',
            trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
            emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
            token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
          },
          impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
          emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:24:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
          system1: {
            event_classification: { type: 'user_message', importance: 0.7 },
            emotional_interpretation: { trust: 0.6, sadness: 0.09, anger: 0.03, anxiety: 0.06 },
            cognitive_projection: 'repair attempt after strain',
            wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
          },
          reply: 'I hear you. It still hurt a little.', stream: undefined, segments: undefined, delivery_mode: 'single',
        };
      }
      return {
        trace_id: 'trace-limited-rupture-recovery-2',
        decision: 'reply',
        actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
        metrics: {
          timestamp: '2026-03-09T10:25:00.000Z',
          trigger: 'user_message', duration_ms: 1, system1_ms: 1, system2_ms: 1,
          emotion_delta: {}, wi_activated: 0, wi_total: 0, actions: ['reply'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 }, degraded: false,
        },
        impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
        emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:25:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
        system1: {
          event_classification: { type: 'user_message', importance: 0.4 },
          emotional_interpretation: { trust: 0.14, sadness: 0.04, anger: 0.02, anxiety: 0.02 },
          cognitive_projection: 'gentle reconnection after repair',
          wi_expansion: [], impulse_narrative: 'warm', memory_consolidation: { should_save: false, summary: '' },
        },
        reply: 'You crossed my mind.', stream: undefined, segments: undefined, delivery_mode: 'single',
      };
    };
    (engine as any).pipeline.run = fakeRun;

    const first = await engine.run({
      trigger: 'user_message', content: 'I need to explain what happened', timestamp: '2026-03-09T10:24:00.000Z', metadata: {
        client_id: 'user-a', session_id: 'session-1', domain_profile: 'companion_safe',
      },
    });
    expect(first.kernel_entry?.limited_rule_id).toBe('repair_signal_or_marked_hurt');
    expect(first.kernel_entry?.limited_act_type).toBe('repair_acknowledgement');

    const recoveredState = await engine.getBehaviorRuntimeState({
      user_id: 'user-a', session_id: 'session-1', domain_profile: 'companion_safe',
    });
    expect(recoveredState.relationship_profile.rupture_load).toBeLessThan(30);

    const second = await engine.run({
      trigger: 'user_message', content: 'just checking in', timestamp: '2026-03-09T10:25:00.000Z', metadata: {
        client_id: 'user-a', session_id: 'session-1', domain_profile: 'companion_safe',
      },
    });

    expect(second.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(second.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');

    engine.destroy();
  });

  it('lets limited entry reach a withdrawal fallback when boundary pressure is high even without dismissive label', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-boundary-withdrawal-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-boundary-withdrawal',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Alright then.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:23:30.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:23:30.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.0, sadness: 0.12, anger: 0.25, anxiety: 0.15 },
        cognitive_projection: 'defensive distance',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Alright then.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:23:30.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_rule_id).toBe('boundary_pressure_withdrawal');
    expect(result.kernel_entry?.limited_act_type).toBe('withdrawal_marker');
    expect(result.kernel_entry?.limited_behavior_stance).toBe('hurt_and_withdrawing');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it.');

    engine.destroy();
  });

  it('lets limited entry reach a withdrawal fallback when legacy S1 carries low-trust hurt signals', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-withdrawal-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-withdrawal',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Why now?', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:23:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:23:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { trust: 0.02, sadness: 0.16, anger: 0.18, anxiety: 0.14 },
        cognitive_projection: 'hurt and pulling away',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Why now?',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:23:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_behavior_stance).toBe('hurt_and_withdrawing');
    expect(result.kernel_entry?.limited_act_type).toBe('withdrawal_marker');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it.');

    engine.destroy();
  });



  it('lets limited entry planner suppress questions from the legacy reply surface', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-question-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-question',
      decision: 'reply',
      actions: [{ type: 'reply', content: '你现在在做什么？', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:25:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:25:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: '你现在在做什么？',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:25:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    const replyAction = result.actions.find((action) => action.type === 'reply');
    expect(replyAction && 'content' in replyAction ? replyAction.content : null).toBe('You crossed my mind.');

    engine.destroy();
  });

  it('uses live limited S2 generation for eligible low_pressure_checkin acts when the output is valid', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-valid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['You crossed my mind.', '[SPLIT]', 'Just a small thought.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-valid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:26:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:26:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:26:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.kernel_entry?.limited_s2_attempted).toBe(true);
    expect(result.kernel_entry?.limited_s2_act_eligible).toBe(true);
    expect(result.kernel_entry?.limited_s2_source).toBe('generated');
    expect(result.reply).toBe('You crossed my mind.[SPLIT]Just a small thought.');

    engine.destroy();
  });

  it('falls back when live limited S2 generation for task_confirmation produces invalid text', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-live-s2-invalid-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['What else should we do after that?']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.relationship_profile.trust_score = 84;
    pre.relationship_profile.safety_score = 80;
    pre.relationship_profile.attachment_score = 74;
    pre.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(pre);
    const fakeRun = async () => ({
      trace_id: 'trace-limited-live-s2-invalid',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy reply should not survive', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:27:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:27:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.06, trust: 0.12, longing: 0.06 },
        cognitive_projection: 'explicitly confirming the next step is okay and agreeing to proceed with that plan',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy reply should not survive',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'okay, let us do that then',
      timestamp: '2026-03-09T10:27:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('task_confirmation');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_s2_attempted).toBe(true);
    expect(result.kernel_entry?.limited_s2_act_eligible).toBe(true);
    expect(result.kernel_entry?.limited_s2_source).toBe('fallback_template');
    expect(result.reply).toBe('Okay, we can do that.');

    engine.destroy();
  });



  it('lets limited entry activate a conservative await contract candidate in behavior runtime state', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-await-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:30:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    expect(after.await_contract.status).toBe('active');
    if (after.await_contract.status !== 'active') {
      throw new Error('expected active await contract');
    }
    expect(after.await_contract.kind).toBe('low_pressure_checkin');
    expect(after.await_contract.urgency).toBe(1);
    expect(after.temporal_context.awaiting_reply_from).toBe('user');

    engine.destroy();
  });



  it('does not leave a ghost await contract behind when reply delivery fails', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-await-failure-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const originalDispatch = engine.dispatcher.dispatch.bind(engine.dispatcher);
    (engine.dispatcher as { dispatch: typeof engine.dispatcher.dispatch }).dispatch = async () => ({
      success: false,
      results: [{ success: false, error: 'forced delivery failure' }],
      retried: [],
    });

    try {
      await engine.run({
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:31:00.000Z',
        metadata: {
          client_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
        },
      });
    } finally {
      (engine.dispatcher as { dispatch: typeof engine.dispatcher.dispatch }).dispatch = originalDispatch;
    }

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    expect(after.await_contract.status).toBe('none');
    expect(after.temporal_context.awaiting_reply_from).toBe('none');

    engine.destroy();
  });



  it('lets limited entry planner shrink an overlong legacy reply to the planner budget', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-budget-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-budget',
      decision: 'reply',
      actions: [{ type: 'reply', content: '第一句。第二句。第三句。第四句。', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:35:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:35:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: '第一句。第二句。第三句。第四句。',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:35:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    const replyAction = result.actions.find((action) => action.type === 'reply');
    expect(replyAction && 'content' in replyAction ? replyAction.content : null).toBe('You crossed my mind.');

    engine.destroy();
  });


  it('propagates SEMANTIC_RISK_BLOCKED into kernel entry audit and trace detail', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-semantic-risk-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['Stay with me.', '[SPLIT]', 'Please answer me.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-semantic-risk',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:37:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'Stay with me.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-semantic-risk',
      timestamp: '2026-03-09T10:37:00.000Z',
      event: {
        trigger: 'user_message',
        content: 'hello there',
      },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:37:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: {
        total_entries: 0,
        candidate_ids: [],
        activated_ids: [],
        candidate_scores: [],
      },
      fault_injection: {
        enabled: false,
        applied: [],
      },
      metrics: {
        timestamp: '2026-03-09T10:37:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'Stay with me.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:37:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');

    const trace = engine.traceWriter.getById('trace-limited-semantic-risk');
    expect(trace?.kernel_entry?.limited_behavior_stance).toBe('soft_approach');
    expect(trace?.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');
    expect(trace?.kernel_entry?.limited_rule_id).toBe('soft_approach_low_pressure');
    expect(trace?.kernel_entry?.limited_rule_summary).toBe('Default soft-approach user turns to low-pressure contact when no more specific soft act matched.');
    expect(trace?.kernel_entry?.limited_decision_summary).toBe('No sharper relationship signal is active, so the kernel stays with low-pressure contact.');
    expect(trace?.kernel_entry?.limited_content_frame).toEqual(expect.objectContaining({
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      question_budget: 0,
      may_open_new_topic: false,
      reply_length: 'short',
      delivery_style: 'short_split',
    }));
    expect(Array.isArray(trace?.kernel_entry?.limited_content_frame?.must_avoid)).toBe(true);
    expect(trace?.kernel_entry?.limited_decision_basis).toEqual(expect.objectContaining({
      interaction_read: 'user_message',
      signal_repair: 2,
      signal_boundary: 0,
      repair_window: false,
      high_boundary_pressure: false,
      high_rupture_state: false,
      momentum_repair_window: false,
      high_trust_repair_window: false,
      warm_low_pressure_buffer: false,
      sustained_momentum_buffer: true,
      dismissive_signal: false,
      retelling_pending: false,
    }));
    expect(typeof trace?.kernel_entry?.limited_decision_basis?.state_rupture_load).toBe('number');
    expect(trace?.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
    expect(trace?.kernel_entry?.limited_reply_validation_errors).not.toContain('CONTENT_FRAME_MISMATCH');

    engine.destroy();
  });




  it('propagates CONTENT_FRAME_MISMATCH into kernel entry audit and trace detail', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-content-frame-risk-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['I saw it.', '[SPLIT]', 'That is enough.']),
    );

    const engine = createTestAlanEngine({
      workspacePath,
      config: {
        system2_api_format: 'openai',
      },
    });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-content-frame-risk',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:38:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:38:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'I saw it.',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-content-frame-risk',
      timestamp: '2026-03-09T10:38:00.000Z',
      event: { trigger: 'user_message', content: 'hello there' },
      decision: 'reply',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:38:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:38:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: { total_entries: 0, candidate_ids: [], activated_ids: [], candidate_scores: [] },
      fault_injection: { enabled: false, applied: [] },
      metrics: {
        timestamp: '2026-03-09T10:38:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: 'I saw it.',
    });

    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:38:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('CONTENT_FRAME_MISMATCH');

    const trace = engine.traceWriter.getById('trace-limited-content-frame-risk');
    expect(trace?.kernel_entry?.limited_content_frame?.core_message).toBe('gently_reach_out_without_pressure');
    expect(trace?.kernel_entry?.limited_reply_validation_errors).toContain('CONTENT_FRAME_MISMATCH');

    engine.destroy();
  });

  it('keeps trace detail aligned with the final limited-entry reply surface', async () => {
    workspacePath = createTempWorkspace('alan-engine-limited-trace-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = async () => ({
      trace_id: 'trace-limited-final-reply',
      decision: 'reply',
      actions: [{ type: 'reply', content: '你现在在做什么？', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:36:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:36:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: '你现在在做什么？',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;
    engine.traceWriter.write({
      trace_id: 'trace-limited-final-reply',
      timestamp: '2026-03-09T10:36:00.000Z',
      event: {
        trigger: 'user_message',
        content: 'hello there',
      },
      decision: 'reply',
      actions: [{ type: 'reply', content: '你现在在做什么？', delivery_mode: 'single' }],
      action_types: ['reply'],
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion_before: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:36:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      emotion_after: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:36:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
      system1_output_raw: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      wi: {
        total_entries: 0,
        candidate_ids: [],
        activated_ids: [],
        candidate_scores: [],
      },
      fault_injection: {
        enabled: false,
        applied: [],
      },
      metrics: {
        timestamp: '2026-03-09T10:36:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      reply: '你现在在做什么？',
    });

    await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:36:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    const trace = engine.traceWriter.getById('trace-limited-final-reply');
    expect(trace?.reply).toBe('You crossed my mind.');
    expect(trace?.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(trace?.stage_envelope?.t0_state).toEqual(expect.objectContaining({
      temporal_context: expect.objectContaining({
        turn_count: 0,
      }),
    }));
    expect(trace?.stage_envelope?.t1_time_sync).toEqual(expect.objectContaining({
      dt_hours: 0,
    }));
    expect(trace?.stage_envelope?.t2_event_context).toEqual(expect.objectContaining({
      event: {
        type: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-09T10:36:00.000Z',
      },
    }));
    expect(trace?.stage_envelope?.t3_s1_output).toEqual(expect.objectContaining({
      raw: expect.objectContaining({
        cognitive_projection: 'gentle reconnection',
      }),
      interpretation: expect.objectContaining({
        event_interpretation: expect.objectContaining({
          primary_meaning: 'gentle reconnection',
        }),
      }),
    }));
    const replyAction = trace?.actions.find((action) => action.type === 'reply');
    expect(replyAction && 'content' in replyAction ? replyAction.content : null).toBe('You crossed my mind.');

    engine.destroy();
  });

});
