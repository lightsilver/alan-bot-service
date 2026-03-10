import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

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

    expect(result.public_life.created_offer).toBe(true);
    expect(result.public_life.created_dispatch).toBe(true);
    expect(result.public_life.created_retelling_hook).toBe(true);
    expect(result.retelling.consumed_pending_hook).toBe(false);

    const profile = await engine.getPublicProfile({ user_id: 'user-a' });
    expect(profile.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });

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

    expect(profile.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });
    expect(plaza.plazas).toHaveLength(1);
    expect(plaza.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engineB.destroy();
  });


  it('records entry-guard audit metadata for unsupported triggers on engine.run', async () => {
    workspacePath = createTempWorkspace('alan-engine-entry-guard-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const result = await engine.run({
      trigger: 'heartbeat',
      content: 'tick',
      timestamp: '2026-03-09T10:00:00.000Z',
    });

    expect(result.kernel_entry).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
    });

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
    const result = await engine.run({
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-09T10:01:00.000Z',
    });

    expect(result.kernel_entry).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
    });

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

    const engine = createTestAlanEngine({ workspacePath });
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

    expect(result.reply).toBe('我在呢。慢慢说。');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');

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
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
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
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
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

    expect(second.kernel_entry?.limited_rule_id).toBe('proactive_or_soft_approach');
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
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('Alright then.');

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

    const engine = createTestAlanEngine({ workspacePath });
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
    expect(trace?.kernel_entry?.limited_rule_id).toBe('proactive_or_soft_approach');
    expect(trace?.kernel_entry?.limited_rule_summary).toBe('Default to low-pressure contact for proactive sends or soft approach stance.');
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
    }));
    expect(typeof trace?.kernel_entry?.limited_decision_basis?.state_rupture_load).toBe('number');
    expect(trace?.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
    expect(trace?.kernel_entry?.limited_reply_validation_errors).not.toContain('CONTENT_FRAME_MISMATCH');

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
    const replyAction = trace?.actions.find((action) => action.type === 'reply');
    expect(replyAction && 'content' in replyAction ? replyAction.content : null).toBe('You crossed my mind.');

    engine.destroy();
  });

});
