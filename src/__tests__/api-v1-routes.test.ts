import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import { AlanEngine } from '../server/engine.js';
import { ProactiveMessageStore } from '../server/routes/proactive.js';
import { createApiV1TestApp } from '../testkit/app-factory.js';
import { createJsonContractRuns } from '../testkit/contract-runner.js';
import { createTestAlanEngine } from '../testkit/engine-factory.js';
import { createOpenAIFetchMock } from '../testkit/provider-mock.js';
import { createTempWorkspace, removeTempWorkspace } from '../testkit/tmp-workspace.js';

let tmpDir: string;
let engine: AlanEngine;

type Envelope<T> = {
  ok: boolean;
  data: T;
  error?: { code?: string; message?: string };
};

async function uploadWorldbook(app: Hono, name: string): Promise<string> {
  const body = new FormData();
  body.set('worldbook', new File(
    [JSON.stringify({
      name,
      entries: [
        { keys: [`key-${name}`], content: `content-${name}`, enabled: true },
      ],
    })],
    `${name}.json`,
    { type: 'application/json' },
  ));

  const res = await app.request('http://local/api/v1/worldbooks/upload', {
    method: 'POST',
    body,
  });
  const payload = await res.json() as Envelope<{
    status: 'ok';
    worldbook: { id: string };
  }>;
  expect(res.status).toBe(201);
  expect(payload.ok).toBe(true);
  expect(typeof payload.data.worldbook.id).toBe('string');
  return payload.data.worldbook.id;
}

async function uploadPreset(app: Hono, name: string): Promise<string> {
  const body = new FormData();
  body.set('preset', new File(
    [JSON.stringify({
      temperature: 0.7,
      top_p: 0.9,
      prompts: [
        {
          identifier: `id-${name}`,
          name,
          role: 'system',
          content: `You are ${name}.`,
          marker: false,
          injection_position: 0,
          injection_depth: 0,
          injection_order: 100,
          forbid_overrides: false,
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100000,
          order: [
            { identifier: `id-${name}`, enabled: true },
            { identifier: 'chatHistory', enabled: true },
          ],
        },
      ],
    })],
    `${name}.json`,
    { type: 'application/json' },
  ));

  const res = await app.request('http://local/api/v1/presets/upload', {
    method: 'POST',
    body,
  });
  const payload = await res.json() as Envelope<{
    status: 'ok';
    preset: { id: string };
  }>;
  expect(res.status).toBe(201);
  expect(payload.ok).toBe(true);
  expect(typeof payload.data.preset.id).toBe('string');
  return payload.data.preset.id;
}

describe('api-v1 routes', () => {
  beforeEach(() => {
    tmpDir = createTempWorkspace('alan-api-v1-');
    engine = createTestAlanEngine({ workspacePath: tmpDir });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    engine.destroy();
    removeTempWorkspace(tmpDir);
  });

  for (const testCase of createJsonContractRuns(
    () => ({ app: createApiV1TestApp(engine) }),
    [
      {
        name: 'returns health payload in envelope format',
        request: async ({ app }) => await app.request('http://local/api/v1/health'),
        assert: ({ response, payload }) => {
          const body = payload as Envelope<{ status: string; uptime_s: number }>;
          expect(response.status).toBe(200);
          expect(body.ok).toBe(true);
          expect(body.data.status).toBe('ok');
          expect(typeof body.data.uptime_s).toBe('number');
        },
      },
      {
        name: 'returns 400 for chat/messages when message is missing',
        request: async ({ app }) =>
          await app.request('http://local/api/v1/chat/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        assert: ({ response, payload }) => {
          const body = payload as Envelope<Record<string, unknown>>;
          expect(response.status).toBe(400);
          expect(body.ok).toBe(false);
          expect(body.error?.code).toBe('BAD_REQUEST');
        },
      },
    ],
  )) {
    it(testCase.name, testCase.run);
  }

  it('streams chat messages via SSE', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hello from test' }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const body = await res.text();
    expect(body).toContain('event: start');
    expect(body).toContain('event: done');

    const doneMatch = body.match(/event: done\ndata: (.+)\n/);
    expect(doneMatch).not.toBeNull();
    const done = JSON.parse(doneMatch![1]) as {
      type: 'done';
      decision: 'reply' | 'hesitate' | 'suppress';
      reply: string;
    };
    expect(done.type).toBe('done');

    // `reply` should stream at least one delta; hesitate/suppress may only emit start+done.
    if (done.decision === 'reply') {
      expect(body).toContain('event: delta');
      expect(done.reply.length).toBeGreaterThan(0);
    } else {
      expect(body).not.toContain('event: delta');
      expect(done.reply).toBe('');
    }
  });


  it('returns a scoped plaza read model via api-v1', async () => {
    const app = createApiV1TestApp(engine);
    await engine.seedPublicLifeForTest?.({
      dispatch_instance: {
        dispatch_instance_id: 'dispatch:a',
        character_id: 'creator_twin_ella',
        user_id: 'user-a',
        source_offer_id: 'offer:a',
        dispatch_type: 'public_dispatch',
        status: 'completed',
        created_at: '2026-03-08T10:12:00.000Z',
        started_at: '2026-03-08T10:12:00.000Z',
        completed_at: '2026-03-08T10:20:00.000Z',
        dispatch_intent: 'gentle_public_presence',
        intent_summary: 'summary:dispatch:a',
        candidate_hubs: ['the_midnight_convenience_store'],
        selected_hub: 'the_midnight_convenience_store',
        public_shadow_id: 'shadow:creator_twin_ella',
        outcome_level: 'social_echo_return',
        primary_outcome_id: 'outcome:dispatch:a',
        created_from: 'accepted_offer',
      },
      placement: {
        placement_id: 'placement:a:midnight',
        dispatch_instance_id: 'dispatch:a',
        plaza_id: 'the_midnight_convenience_store',
        visibility_state: 'queued',
      },
    });

    const res = await app.request('http://local/api/v1/plaza/read?user_id=user-a');
    const payload = await res.json() as Envelope<{ plazas: Array<{ plaza_id: string }> }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.plazas).toHaveLength(1);
    expect(payload.data.plazas[0].plaza_id).toBe('the_midnight_convenience_store');
  });

  it('creates scoped public-life activity through an internal behavior bridge route and exposes it via public-profile and plaza APIs', async () => {
    const app = createApiV1TestApp(engine);

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    const simulateRes = await app.request('http://local/api/v1/debug/behavior/public-life/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
        s1_output: {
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
        },
      }),
    });

    expect(simulateRes.status).toBe(200);
    const simulatePayload = await simulateRes.json() as Envelope<{
      public_life: {
        created_offer: boolean;
        created_dispatch: boolean;
        created_retelling_hook: boolean;
      };
    }>;
    expect(simulatePayload.ok).toBe(true);
    expect(simulatePayload.data.public_life.created_offer).toBe(true);
    expect(simulatePayload.data.public_life.created_dispatch).toBe(true);
    expect(simulatePayload.data.public_life.created_retelling_hook).toBe(true);

    const profileRes = await app.request('http://local/api/v1/public-profile?user_id=user-a');
    const profilePayload = await profileRes.json() as Envelope<{
      public_presence_summary: {
        status: string;
        latest_plaza_id: string | null;
        latest_outcome_level: string | null;
        recent_public_activity: {
          activity_count: number;
          latest_plaza_id: string | null;
          latest_outcome_level: string | null;
        };
      };
    }>;
    expect(profileRes.status).toBe(200);
    expect(profilePayload.data.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });

    const plazaRes = await app.request('http://local/api/v1/plaza/read?user_id=user-a');
    const plazaPayload = await plazaRes.json() as Envelope<{ plazas: Array<{ plaza_id: string }> }>;
    expect(plazaRes.status).toBe(200);
    expect(plazaPayload.data.plazas).toHaveLength(1);
    expect(plazaPayload.data.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');
  });

  it('returns 400 for chat/messages/stream when message is missing', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('BAD_REQUEST');
  });


  it('returns artifact_bundle in chat/messages JSON when inbox result carries it', async () => {
    const app = createApiV1TestApp(engine);
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async () => ({
      trace_id: 'trace-artifact',
      decision: 'reply',
      reply: '给你看一张。',
      artifact_bundle: {
        presentation: 'in_character_message',
        artifacts: [{ type: 'image', intent: 'intimate_selfie', source_mode: 'asset_library' }],
      },
      actions: [],
      impulse: {
        value: 0.5,
        components: { base_impulse: 0.5, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 },
        fire_threshold: 0.6,
        fired: false,
      },
      emotion: {
        current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
        baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        last_interaction: new Date().toISOString(),
        session_start: new Date().toISOString(),
      },
      system1: {
        event_classification: { type: 'casual', importance: 0.3 },
        emotional_interpretation: {},
        cognitive_projection: '',
        wi_expansion: [],
        impulse_narrative: '',
        memory_consolidation: { should_save: false, summary: '' },
      },
      metrics: {
        timestamp: new Date().toISOString(),
        trigger: 'user_message',
        duration_ms: 10,
        system1_ms: 5,
        system2_ms: 5,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
    } as any);

    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'show me' }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect((payload.data as any).artifact_bundle).toBeDefined();
    expect(((payload.data as any).artifact_bundle.artifacts[0]).type).toBe('image');
  });

  it('returns artifact_bundle in chat/messages/stream done event when inbox result carries it', async () => {
    const app = createApiV1TestApp(engine);
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async () => ({
      trace_id: 'trace-artifact',
      decision: 'reply',
      reply: '给你听一个。',
      artifact_bundle: {
        presentation: 'in_character_message',
        artifacts: [{ type: 'voice_note', intent: 'voice_reassurance', source_mode: 'tool_result' }],
      },
      actions: [],
      impulse: {
        value: 0.5,
        components: { base_impulse: 0.5, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 },
        fire_threshold: 0.6,
        fired: false,
      },
      emotion: {
        current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
        baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        last_interaction: new Date().toISOString(),
        session_start: new Date().toISOString(),
      },
      system1: {
        event_classification: { type: 'casual', importance: 0.3 },
        emotional_interpretation: {},
        cognitive_projection: '',
        wi_expansion: [],
        impulse_narrative: '',
        memory_consolidation: { should_save: false, summary: '' },
      },
      metrics: {
        timestamp: new Date().toISOString(),
        trigger: 'user_message',
        duration_ms: 10,
        system1_ms: 5,
        system2_ms: 5,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
    } as any);

    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'voice please' }),
    });
    const body = await res.text();
    const doneMatch = body.match(/event: done\ndata: (.+)\n/);
    expect(doneMatch).not.toBeNull();
    const doneData = JSON.parse(doneMatch![1]);
    expect(doneData.artifact_bundle).toBeDefined();
    expect(doneData.artifact_bundle.artifacts[0].type).toBe('voice_note');
  });


  it('includes kernel entry audit metadata in chat response payload', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hi' }),
    });
    const payload = await res.json() as Envelope<{
      kernel_entry?: import('../behavior/entry-guard.js').BehaviorKernelEntryAudit;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.kernel_entry).toBeDefined();
    expect(typeof payload.data.kernel_entry?.accepted).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.entry_mode).toBe('string');
    expect(Array.isArray(payload.data.kernel_entry?.reject_reasons)).toBe(true);
    expect(payload.data.kernel_entry?.capabilities).toBeDefined();
    expect(typeof payload.data.kernel_entry?.capabilities?.state_update_allowed).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.capabilities?.public_life_side_effects_allowed).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_behavior_stance).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_act_type).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.core_message).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.emotional_tone).toBe('string');
    expect(Array.isArray(payload.data.kernel_entry?.limited_content_frame?.must_avoid)).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.question_budget).toBe('number');
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.may_open_new_topic).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.reply_length).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_content_frame?.delivery_style).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.interaction_read).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.signal_repair).toBe('number');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.state_rupture_load).toBe('number');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.repair_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.high_boundary_pressure).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.relationship_fatigue_withdrawal).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.momentum_repair_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.repair_recovery_stage === 'string' || payload.data.kernel_entry?.limited_decision_basis?.repair_recovery_stage === undefined).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.repair_significance_gate).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.user_initiated_repair_return_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.residual_hurt_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.repair_cooldown_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.cooling_repair_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.settled_soft_contact_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.user_initiated_return_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.reciprocity_missing_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.sustained_momentum_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.cooling_momentum_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.user_initiated_retelling_return_window).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.warm_retelling_return_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.social_retelling_return_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.retelling_source_type === 'string' || payload.data.kernel_entry?.limited_decision_basis?.retelling_source_type === undefined).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.settled_retelling_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.cooling_retelling_guard).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe('boolean');
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.warmth_buffer_kind === 'string' || payload.data.kernel_entry?.limited_decision_basis?.warmth_buffer_kind === undefined).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.buffer_origin === 'string' || payload.data.kernel_entry?.limited_decision_basis?.buffer_origin === undefined).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_decision_basis?.cooling_guard_kind === 'string' || payload.data.kernel_entry?.limited_decision_basis?.cooling_guard_kind === undefined).toBe(true);
    expect(typeof payload.data.kernel_entry?.limited_decision_summary).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_reason_family).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_stability_band).toBe('string');
    expect(typeof payload.data.kernel_entry?.limited_reply_enforcement).toBe('string');
    expect(Array.isArray(payload.data.kernel_entry?.limited_reply_validation_errors)).toBe(true);
  });

  it('includes goal runtime metadata in chat response payload', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'goal-meta-user',
      },
      body: JSON.stringify({ message: 'goal runtime check' }),
    });
    const payload = await res.json() as Envelope<{
      goal_runtime?: {
        user_id: string;
        before: { source: string; primary_goal_id: string };
        after: { source: string; primary_goal_id: string };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.goal_runtime?.user_id).toBe('goal-meta-user');
    expect(payload.data.goal_runtime?.before.source).toBeDefined();
    expect(payload.data.goal_runtime?.after.primary_goal_id).toBeDefined();
  });

  it('injects x-alan-client-id into chat metadata for per-user goal scope', async () => {
    const app = createApiV1TestApp(engine);
    let capturedMetadata: Record<string, unknown> | undefined;
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async (event) => {
      const eventWithMeta = event as unknown as { metadata?: Record<string, unknown> };
      capturedMetadata = eventWithMeta.metadata;
      return {
        trace_id: 'trace-test',
        decision: 'suppress',
        actions: [{ type: 'suppress' }],
        metrics: {
          timestamp: event.timestamp,
          trigger: event.trigger,
          duration_ms: 1,
          system1_ms: 1,
          system2_ms: null,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: ['suppress'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: null, s2_out: null },
          degraded: false,
        },
        impulse: {
          value: 0,
          components: {
            base_impulse: 0,
            emotion_urgency: 0,
            suppression_pressure: 0,
            memory_pressure: 0,
            time_pressure: 0,
            event_importance: 0,
            user_message_increment: 0,
          },
          fire_threshold: 1,
          fired: false,
        },
        emotion: {
          current: { joy: 0.5, sadness: 0.5, anger: 0.5, anxiety: 0.5, longing: 0.5, trust: 0.5 },
          baseline: { joy: 0.5, sadness: 0.5, anger: 0.5, anxiety: 0.5, longing: 0.5, trust: 0.5 },
          suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
          last_interaction: event.timestamp,
          session_start: event.timestamp,
        },
        system1: {
          event_classification: { type: 'user_message', importance: 0.3 },
          emotional_interpretation: {},
          cognitive_projection: '',
          wi_expansion: [],
          impulse_narrative: '',
          memory_consolidation: { should_save: false, summary: '' },
        },
      };
    };

    try {
      const res = await app.request('http://local/api/v1/chat/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-alan-client-id': 'client-abc',
        },
        body: JSON.stringify({
          message: 'hello',
          metadata: { source: 'test' },
        }),
      });
      expect(res.status).toBe(200);
      expect(capturedMetadata?.source).toBe('test');
      expect(capturedMetadata?.client_id).toBe('client-abc');
    } finally {
      (engine.inbox as { submit: typeof originalSubmit }).submit = originalSubmit;
    }
  });

  it('proxies proactive message APIs through /api/v1/proactive', async () => {
    const proactiveStore = new ProactiveMessageStore();
    const app = createApiV1TestApp(engine, proactiveStore);

    const createRes = await app.request('http://local/api/v1/proactive/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'char-1',
        content: 'I miss you.',
        triggerType: 'emotion',
        goalContext: {
          userId: 'client-abc',
          source: 'mission',
          primaryGoalId: 'user_delight',
        },
      }),
    });
    const createPayload = await createRes.json() as Envelope<{
      id: string;
      goalContext?: { userId?: string };
    }>;
    expect(createRes.status).toBe(201);
    expect(createPayload.ok).toBe(true);
    const messageId = createPayload.data.id;
    expect(typeof messageId).toBe('string');
    expect(createPayload.data.goalContext?.userId).toBe('client-abc');

    const listRes = await app.request('http://local/api/v1/proactive/messages?unread=true');
    const listPayload = await listRes.json() as Envelope<{
      messages: Array<{
        id: string;
        goalContext?: { userId?: string };
      }>;
    }>;
    expect(listRes.status).toBe(200);
    expect(listPayload.ok).toBe(true);
    expect(listPayload.data.messages.some((m) => m.id === messageId)).toBe(true);
    const createdMessage = listPayload.data.messages.find((m) => m.id === messageId);
    expect(createdMessage?.goalContext?.userId).toBe('client-abc');

    const statusRes = await app.request('http://local/api/v1/proactive/status');
    const statusPayload = await statusRes.json() as Envelope<{ unreadCount: number }>;
    expect(statusRes.status).toBe(200);
    expect(statusPayload.ok).toBe(true);
    expect(statusPayload.data.unreadCount).toBeGreaterThanOrEqual(1);

    const readRes = await app.request(
      `http://local/api/v1/proactive/messages/${messageId}/read`,
      { method: 'POST' },
    );
    const readPayload = await readRes.json() as Envelope<Record<string, never>>;
    expect(readRes.status).toBe(200);
    expect(readPayload.ok).toBe(true);

    const muteRes = await app.request(
      `http://local/api/v1/proactive/messages/${messageId}/mute`,
      { method: 'POST' },
    );
    const mutePayload = await muteRes.json() as Envelope<Record<string, never>>;
    expect(muteRes.status).toBe(200);
    expect(mutePayload.ok).toBe(true);
  });

  it('proxies proactive policy APIs through /api/v1/proactive/policy', async () => {
    const app = createApiV1TestApp(engine);

    const getRes = await app.request('http://local/api/v1/proactive/policy');
    const getPayload = await getRes.json() as Envelope<{
      path: string;
      file_exists: boolean;
      policy: {
        quiet_hours: { enabled: boolean };
      };
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.policy.quiet_hours.enabled).toBe(true);

    const setRes = await app.request('http://local/api/v1/proactive/policy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quiet_hours: { enabled: false },
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      policy: {
        quiet_hours: { enabled: boolean };
      };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(setPayload.data.policy.quiet_hours.enabled).toBe(false);

    const resetRes = await app.request('http://local/api/v1/proactive/policy/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const resetPayload = await resetRes.json() as Envelope<{
      policy: {
        quiet_hours: { enabled: boolean };
      };
    }>;
    expect(resetRes.status).toBe(200);
    expect(resetPayload.ok).toBe(true);
    expect(resetPayload.data.policy.quiet_hours.enabled).toBe(true);
  });

  it('proxies proactive policy templates and audit APIs', async () => {
    const app = createApiV1TestApp(engine);

    const templatesRes = await app.request('http://local/api/v1/proactive/policy/templates');
    const templatesPayload = await templatesRes.json() as Envelope<{
      templates: Array<{ id: string }>;
    }>;
    expect(templatesRes.status).toBe(200);
    expect(templatesPayload.ok).toBe(true);
    expect(templatesPayload.data.templates.length).toBeGreaterThan(0);

    const applyRes = await app.request(
      'http://local/api/v1/proactive/policy/templates/quiet_mode/apply',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor: 'ops',
          reason: 'qa-check',
        }),
      },
    );
    const applyPayload = await applyRes.json() as Envelope<{
      template_id: string;
      policy: {
        template_id?: string;
      };
    }>;
    expect(applyRes.status).toBe(200);
    expect(applyPayload.ok).toBe(true);
    expect(applyPayload.data.template_id).toBe('quiet_mode');
    expect(applyPayload.data.policy.template_id).toBe('quiet_mode');

    const auditRes = await app.request('http://local/api/v1/proactive/policy/audit?limit=5');
    const auditPayload = await auditRes.json() as Envelope<{
      entries: Array<{ template_id?: string; actor?: string }>;
    }>;
    expect(auditRes.status).toBe(200);
    expect(auditPayload.ok).toBe(true);
    expect(auditPayload.data.entries.length).toBeGreaterThan(0);
    expect(auditPayload.data.entries[0]?.template_id).toBe('quiet_mode');
    expect(auditPayload.data.entries[0]?.actor).toBe('ops');
  });

  it('proxies proactive trigger evaluation API', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/proactive/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        now_iso: '2026-03-05T02:00:00.000Z',
        local_hour: 2,
        hours_since_last_interaction: 4,
      }),
    });
    const payload = await res.json() as Envelope<{
      status: string;
      winner: { type: string };
      candidates: unknown[];
      suppression_summary: {
        total_suppressed: number;
      };
      goal_context: {
        user_id: string;
      };
    }>;
    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(typeof payload.data.winner.type).toBe('string');
    expect(payload.data.candidates.length).toBeGreaterThan(0);
    expect(typeof payload.data.suppression_summary.total_suppressed).toBe('number');
    expect(typeof payload.data.goal_context.user_id).toBe('string');
  });

  it('proxies proactive trigger evaluation GET API', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request(
      'http://local/api/v1/proactive/evaluate?local_hour=2&hours_since_last_interaction=4&emotion_longing=0.8&goal_user_id=user-get-1',
    );
    const payload = await res.json() as Envelope<{
      status: string;
      winner: { type: string };
      candidates: unknown[];
      suppression_summary: {
        total_suppressed: number;
      };
      goal_context: {
        user_id: string;
      };
    }>;
    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(typeof payload.data.winner.type).toBe('string');
    expect(payload.data.candidates.length).toBeGreaterThan(0);
    expect(typeof payload.data.suppression_summary.total_suppressed).toBe('number');
    expect(payload.data.goal_context.user_id).toBe('user-get-1');
  });

  it('reloads memory extraction profile via api-v1 admin route', async () => {
    const app = createApiV1TestApp(engine);
    const profilePath = path.join(tmpDir, 'internal', 'memory-extraction.json');

    fs.writeFileSync(profilePath, JSON.stringify({
      facts: [
        {
          pattern: 'city:\\s*([^\\n]+)',
          key: 'user.city',
          valueGroup: 1,
        },
      ],
    }), 'utf-8');

    const reloadRes = await app.request(
      'http://local/api/v1/admin/memory-extraction/reload',
      { method: 'POST' },
    );
    const reloadPayload = await reloadRes.json() as Envelope<{
      loaded: boolean;
      profile: { facts?: Array<{ key?: string }> };
    }>;
    expect(reloadRes.status).toBe(200);
    expect(reloadPayload.ok).toBe(true);
    expect(reloadPayload.data.loaded).toBe(true);
    expect(reloadPayload.data.profile.facts?.[0]?.key).toBe('user.city');

    engine.structuredMemoryStore.ingest('city: Hangzhou');
    const fact = engine.structuredMemoryStore.getPromptContext();
    expect(fact).toContain('user.city: Hangzhou');
  });

  it('updates commitment status via api-v1 memory route', async () => {
    const app = createApiV1TestApp(engine);
    engine.structuredMemoryStore.addCommitment('明天提醒我准备面试', {
      dueAt: '2026-03-03T08:00:00.000Z',
    });

    const openBefore = await app.request('http://local/api/v1/memory/commitments?status=open');
    const openBeforePayload = await openBefore.json() as Envelope<{
      commitments: Array<{ id: number; status: string }>;
    }>;
    expect(openBefore.status).toBe(200);
    expect(openBeforePayload.ok).toBe(true);
    expect(openBeforePayload.data.commitments.length).toBeGreaterThanOrEqual(1);

    const targetId = openBeforePayload.data.commitments[0].id;
    const updateRes = await app.request(
      `http://local/api/v1/memory/commitments/${targetId}/status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      },
    );
    const updatePayload = await updateRes.json() as Envelope<{
      commitment: { id: number; status: string };
    }>;
    expect(updateRes.status).toBe(200);
    expect(updatePayload.ok).toBe(true);
    expect(updatePayload.data.commitment.status).toBe('done');

    const openAfter = await app.request('http://local/api/v1/memory/commitments?status=open');
    const openAfterPayload = await openAfter.json() as Envelope<{
      commitments: Array<{ id: number; status: string }>;
    }>;
    expect(openAfter.status).toBe(200);
    expect(openAfterPayload.ok).toBe(true);
    expect(openAfterPayload.data.commitments.some((c) => c.id === targetId)).toBe(false);
  });

  it('returns four-layer structured memory snapshot via api-v1 memory route', async () => {
    const app = createApiV1TestApp(engine);
    engine.structuredMemoryStore.ingest('用户叫小林。', {
      timestamp: '2026-03-03T08:00:00.000Z',
    });
    engine.structuredMemoryStore.ingest('我今天很开心。', {
      timestamp: '2026-03-03T08:10:00.000Z',
    });
    engine.structuredMemoryStore.ingest('记得今晚提醒我喝水。', {
      timestamp: '2026-03-03T08:20:00.000Z',
    });

    const res = await app.request(
      'http://local/api/v1/memory/snapshot?fact_limit=5&episode_limit=5&affective_limit=5&commitment_limit=5',
    );
    const payload = await res.json() as Envelope<{
      facts: Array<{ key: string; value: string }>;
      episodes: Array<{ summary: string }>;
      affective: Array<{ emotion: string; summary: string }>;
      commitments: Array<{ content: string; status: string }>;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.facts.some((fact) => fact.key === 'user.name')).toBe(true);
    expect(payload.data.episodes.length).toBeGreaterThan(0);
    expect(payload.data.affective.some((item) => item.emotion === 'joy')).toBe(true);
    expect(payload.data.commitments.some((item) => item.status === 'open')).toBe(true);
  });

  it('returns null persist stats for sqlite memory store when requested', async () => {
    const app = createApiV1TestApp(engine);
    engine.structuredMemoryStore.ingest('用户叫小林。', {
      timestamp: '2026-03-03T08:00:00.000Z',
    });

    const res = await app.request(
      'http://local/api/v1/memory/snapshot?include_persist_stats=1',
    );
    const payload = await res.json() as Envelope<{
      facts: Array<{ key: string; value: string }>;
      persist_stats: null;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.facts.length).toBeGreaterThanOrEqual(1);
    expect(payload.data.persist_stats).toBeNull();
  });

  it('returns memory persist stats endpoint in api-v1 envelope', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/memory/persist-stats');
    const payload = await res.json() as Envelope<{
      persist_stats: null;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.persist_stats).toBeNull();
  });

  it('returns memory persist stats reset endpoint in api-v1 envelope', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/memory/persist-stats/reset', {
      method: 'POST',
    });
    const payload = await res.json() as Envelope<{
      reset: boolean;
      persist_stats: null;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.reset).toBe(false);
    expect(payload.data.persist_stats).toBeNull();
  });

  it('sets and clears per-user mission goals via api-v1', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: {
            id: 'school_crush',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'none' },
          },
          pet_bonding: {
            id: 'pet_bonding',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'switch_to_baseline' },
          },
          upsell_gift: {
            id: 'upsell_gift',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'disable_secondary' },
          },
        },
      }, null, 2),
      'utf-8',
    );

    const setRes = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'u-goal',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(setPayload.data.active.source).toBe('mission');
    expect(setPayload.data.active.primary_goal_id).toBe('pet_bonding');
    expect(setPayload.data.active.secondary_goal_id).toBe('upsell_gift');

    const getRes = await app.request('http://local/api/v1/goals/state?user_id=u-goal');
    const getPayload = await getRes.json() as Envelope<{
      active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
      audit_log: Array<{ reason: string }>;
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.active.source).toBe('mission');
    expect(getPayload.data.audit_log.some((entry) => entry.reason === 'mission_set')).toBe(true);

    const swapRes = await app.request('http://local/api/v1/goals/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: 'u-goal' }),
    });
    const swapPayload = await swapRes.json() as Envelope<{
      swapped: boolean;
      active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
      transition?: { reason: string };
    }>;
    expect(swapRes.status).toBe(200);
    expect(swapPayload.ok).toBe(true);
    expect(swapPayload.data.swapped).toBe(true);
    expect(swapPayload.data.active.primary_goal_id).toBe('upsell_gift');
    expect(swapPayload.data.active.secondary_goal_id).toBe('pet_bonding');
    expect(swapPayload.data.transition?.reason).toBe('mission_swapped');

    const clearRes = await app.request('http://local/api/v1/goals/mission/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: 'u-goal' }),
    });
    const clearPayload = await clearRes.json() as Envelope<{
      active: { source: string; primary_goal_id: string };
    }>;
    expect(clearRes.status).toBe(200);
    expect(clearPayload.ok).toBe(true);
    expect(clearPayload.data.active.source).toBe('baseline');
    expect(clearPayload.data.active.primary_goal_id).toBe('school_crush');

    const postClearStateRes = await app.request('http://local/api/v1/goals/state?user_id=u-goal');
    const postClearState = await postClearStateRes.json() as Envelope<{
      last_audit?: { reason: string };
    }>;
    expect(postClearStateRes.status).toBe(200);
    expect(postClearState.ok).toBe(true);
    expect(postClearState.data.last_audit?.reason).toBe('mission_cleared');
  });

  it('returns 400 when mission primary and secondary goals are identical', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'u-goal',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'pet_bonding',
      }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('HTTP_400');
    expect(payload.error?.message).toContain('secondary_goal_id must differ');
  });

  it('returns 400 when mission goal id is not defined in config', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'u-goal',
        primary_goal_id: 'unknown_goal',
      }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('HTTP_400');
    expect(payload.error?.message).toContain('not defined in goals config');
  });

  it('uses x-alan-client-id as default goal user scope for goal APIs', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: {
            id: 'school_crush',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'none' },
          },
          pet_bonding: {
            id: 'pet_bonding',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'switch_to_baseline' },
          },
          upsell_gift: {
            id: 'upsell_gift',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'disable_secondary' },
          },
        },
      }, null, 2),
      'utf-8',
    );

    const setRes = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'header-user-77',
      },
      body: JSON.stringify({
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      user_id: string;
      active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(setPayload.data.user_id).toBe('header-user-77');
    expect(setPayload.data.active.source).toBe('mission');

    const getRes = await app.request('http://local/api/v1/goals/state', {
      headers: {
        'x-alan-client-id': 'header-user-77',
      },
    });
    const getPayload = await getRes.json() as Envelope<{
      user_id: string;
      active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.user_id).toBe('header-user-77');
    expect(getPayload.data.active.primary_goal_id).toBe('pet_bonding');

    const clearRes = await app.request('http://local/api/v1/goals/mission/clear', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'header-user-77',
      },
      body: JSON.stringify({}),
    });
    const clearPayload = await clearRes.json() as Envelope<{
      user_id: string;
      active: { source: string; primary_goal_id: string };
    }>;
    expect(clearRes.status).toBe(200);
    expect(clearPayload.ok).toBe(true);
    expect(clearPayload.data.user_id).toBe('header-user-77');
    expect(clearPayload.data.active.source).toBe('baseline');
    expect(clearPayload.data.active.primary_goal_id).toBe('school_crush');
  });

  it('returns goal audit records via api-v1 with header-scoped user fallback', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: {
            id: 'school_crush',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'none' },
          },
          pet_bonding: {
            id: 'pet_bonding',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'switch_to_baseline' },
          },
          upsell_gift: {
            id: 'upsell_gift',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'disable_secondary' },
          },
        },
      }, null, 2),
      'utf-8',
    );

    const setRes = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'audit-user-88',
      },
      body: JSON.stringify({
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    expect(setRes.status).toBe(200);

    const auditRes = await app.request(
      'http://local/api/v1/goals/audit?reason=mission_set&limit=5',
      {
        headers: {
          'x-alan-client-id': 'audit-user-88',
        },
      },
    );
    const auditPayload = await auditRes.json() as Envelope<{
      user_id: string;
      count: number;
      audit: Array<{ reason: string; user_id: string }>;
    }>;
    expect(auditRes.status).toBe(200);
    expect(auditPayload.ok).toBe(true);
    expect(auditPayload.data.user_id).toBe('audit-user-88');
    expect(auditPayload.data.count).toBeGreaterThanOrEqual(1);
    expect(auditPayload.data.audit[0]?.reason).toBe('mission_set');
    expect(auditPayload.data.audit[0]?.user_id).toBe('audit-user-88');
  });

  it('gets and updates goals config via api-v1 routes', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'companion_delight' },
        goals: {
          companion_delight: {
            id: 'companion_delight',
            enabled: true,
            prompt_guidance: {
              en: 'Keep companionship-first tone.',
            },
            completion: [],
            on_complete: { action: 'none' },
          },
        },
      }, null, 2),
      'utf-8',
    );

    const getRes = await app.request('http://local/api/v1/goals/config');
    const getPayload = await getRes.json() as Envelope<{
      file_exists: boolean;
      config: {
        baseline: { primary_goal_id: string };
        goals: Record<string, {
          prompt_guidance?: { en?: string };
        }>;
      };
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.file_exists).toBe(true);
    expect(getPayload.data.config.baseline.primary_goal_id).toBe('companion_delight');
    expect(
      getPayload.data.config.goals.companion_delight?.prompt_guidance?.en,
    ).toContain('companionship-first');

    const setRes = await app.request('http://local/api/v1/goals/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: {
          purchase_window_days: 7,
          baseline: { primary_goal_id: 'companion_delight' },
          goals: {
            companion_delight: {
              id: 'companion_delight',
              enabled: true,
              prompt_guidance: {
                en: 'Make the user feel understood before any suggestion.',
              },
              completion: [],
              on_complete: { action: 'none' },
            },
            gift_upsell_soft: {
              id: 'gift_upsell_soft',
              enabled: true,
              prompt_guidance: {
                en: 'Only mention gifts when timing is natural.',
              },
              completion: [],
              on_complete: { action: 'disable_secondary' },
            },
          },
        },
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      config: {
        goals: Record<string, {
          prompt_guidance?: { en?: string };
        }>;
      };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(
      setPayload.data.config.goals.gift_upsell_soft?.prompt_guidance?.en,
    ).toContain('timing is natural');

    const validateRes = await app.request('http://local/api/v1/goals/config/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: {
          purchase_window_days: 0,
          goals: {
            no_hint_goal: {
              id: 'no_hint_goal',
              enabled: true,
              completion: [],
              on_complete: { action: 'none' },
            },
          },
        },
      }),
    });
    const validatePayload = await validateRes.json() as Envelope<{
      config: {
        purchase_window_days: number;
        baseline: { primary_goal_id: string };
      };
      warnings: string[];
    }>;
    expect(validateRes.status).toBe(200);
    expect(validatePayload.ok).toBe(true);
    expect(validatePayload.data.config.purchase_window_days).toBe(7);
    expect(validatePayload.data.config.baseline.primary_goal_id).toBe('user_delight');
    expect(validatePayload.data.warnings.length).toBeGreaterThan(0);

    const reloadedRaw = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'internal', 'goals.json'), 'utf-8'),
    ) as {
      goals: Record<string, { prompt_guidance?: { en?: string } }>;
    };
    expect(
      reloadedRaw.goals.companion_delight?.prompt_guidance?.en,
    ).toContain('feel understood');
  });

  it('toggles worldbook and preset enabled state via api-v1 routes', async () => {
    const app = createApiV1TestApp(engine);
    const worldbookId = await uploadWorldbook(app, `wb-${Date.now()}`);
    const presetId = await uploadPreset(app, `preset-${Date.now()}`);

    const disableWorldbookRes = await app.request(
      `http://local/api/v1/worldbooks/${worldbookId}/disable`,
      { method: 'POST' },
    );
    const disableWorldbookPayload = await disableWorldbookRes.json() as Envelope<{
      status: 'ok';
      worldbook: { id: string; enabled: boolean };
    }>;
    expect(disableWorldbookRes.status).toBe(200);
    expect(disableWorldbookPayload.ok).toBe(true);
    expect(disableWorldbookPayload.data.worldbook.enabled).toBe(false);

    const enableWorldbookRes = await app.request(
      `http://local/api/v1/worldbooks/${worldbookId}/enable`,
      { method: 'POST' },
    );
    const enableWorldbookPayload = await enableWorldbookRes.json() as Envelope<{
      status: 'ok';
      worldbook: { id: string; enabled: boolean };
    }>;
    expect(enableWorldbookRes.status).toBe(200);
    expect(enableWorldbookPayload.ok).toBe(true);
    expect(enableWorldbookPayload.data.worldbook.enabled).toBe(true);

    const disablePresetRes = await app.request(
      `http://local/api/v1/presets/${presetId}/disable`,
      { method: 'POST' },
    );
    const disablePresetPayload = await disablePresetRes.json() as Envelope<{
      status: 'ok';
      preset: { id: string; enabled: boolean };
    }>;
    expect(disablePresetRes.status).toBe(200);
    expect(disablePresetPayload.ok).toBe(true);
    expect(disablePresetPayload.data.preset.enabled).toBe(false);

    const enablePresetRes = await app.request(
      `http://local/api/v1/presets/${presetId}/enable`,
      { method: 'POST' },
    );
    const enablePresetPayload = await enablePresetRes.json() as Envelope<{
      status: 'ok';
      preset: { id: string; enabled: boolean };
    }>;
    expect(enablePresetRes.status).toBe(200);
    expect(enablePresetPayload.ok).toBe(true);
    expect(enablePresetPayload.data.preset.enabled).toBe(true);
  });

  it('parses provider config text via api-v1 models/parse route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/models/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'curl --url https://api.siliconflow.cn/v1/chat/completions -H "Authorization: Bearer sk-test-1234567890" -d \'{"model":"Pro/moonshotai/Kimi-K2.5"}\'',
      }),
    });

    const payload = await res.json() as Envelope<{
      status: 'ok' | 'error';
      base_url: string | null;
      api_key: string | null;
      model: string | null;
      api_format: 'anthropic' | 'openai';
      parser: 'heuristic';
      warning?: string;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(payload.data.base_url).toBe('https://api.siliconflow.cn');
    expect(payload.data.api_format).toBe('openai');
    expect(payload.data.model).toBe('Pro/moonshotai/Kimi-K2.5');
    expect(payload.data.api_key).toContain('sk-test');
    expect(payload.data.parser).toBe('heuristic');
  });

  it('probes openai-compatible provider via api-v1 models/probe route', async () => {
    vi.stubGlobal('fetch', createOpenAIFetchMock({
      host: 'mock-openai.local',
      models: ['gpt-4o-mini', 'gpt-4.1-nano'],
      testReply: 'hi from probe',
    }));

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/models/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_url: 'http://mock-openai.local',
        api_key: 'sk-probe-test',
      }),
    });

    const payload = await res.json() as Envelope<{
      status: 'ok' | 'error';
      detected_format: 'openai' | 'anthropic' | 'unknown';
      models?: string[];
      test_reply?: string;
      error?: string;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(payload.data.detected_format).toBe('openai');
    expect(payload.data.models).toEqual(['gpt-4o-mini', 'gpt-4.1-nano']);
    expect(payload.data.test_reply).toBe('hi from probe');
  });

  it('returns traces list and trace detail via api-v1 debug routes', async () => {
    const app = createApiV1TestApp(engine);
    const simulateRes = await app.request('http://local/api/v1/debug/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trigger: 'user_message',
        content: 'trace test message',
      }),
    });
    const simulatePayload = await simulateRes.json() as Envelope<{
      status: 'ok';
      trace_id: string;
      decision: string;
      action_types: string[];
    }>;
    expect(simulateRes.status).toBe(200);
    expect(simulatePayload.ok).toBe(true);
    expect(simulatePayload.data.status).toBe('ok');
    expect(typeof simulatePayload.data.trace_id).toBe('string');
    expect(Array.isArray(simulatePayload.data.action_types)).toBe(true);

    const tracesRes = await app.request('http://local/api/v1/debug/traces?last=10');
    const tracesPayload = await tracesRes.json() as Envelope<{
      traces: Array<{ trace_id: string; event: { content: string } }>;
      count: number;
    }>;
    expect(tracesRes.status).toBe(200);
    expect(tracesPayload.ok).toBe(true);
    expect(tracesPayload.data.count).toBeGreaterThanOrEqual(1);
    expect(
      tracesPayload.data.traces.some((trace) => trace.event.content === 'trace test message'),
    ).toBe(true);

    const traceId = simulatePayload.data.trace_id;
    const detailRes = await app.request(`http://local/api/v1/debug/traces/${traceId}`);
    const detailPayload = await detailRes.json() as Envelope<{
      trace_id: string;
      event: { content: string };
      kernel_entry?: import('../behavior/entry-guard.js').BehaviorKernelEntryAudit;
    }>;
    expect(detailRes.status).toBe(200);
    expect(detailPayload.ok).toBe(true);
    expect(detailPayload.data.trace_id).toBe(traceId);
    expect(detailPayload.data.event.content).toBe('trace test message');
    expect(detailPayload.data.kernel_entry).toBeDefined();
    expect(typeof detailPayload.data.kernel_entry?.accepted).toBe('boolean');
    expect(typeof detailPayload.data.kernel_entry?.entry_mode).toBe('string');
    expect(Array.isArray(detailPayload.data.kernel_entry?.reject_reasons)).toBe(true);
    expect(typeof detailPayload.data.kernel_entry?.limited_behavior_stance).toBe('string');
    expect(typeof detailPayload.data.kernel_entry?.limited_act_type).toBe('string');
    expect(typeof detailPayload.data.kernel_entry?.limited_content_frame?.core_message).toBe('string');
    expect(typeof detailPayload.data.kernel_entry?.limited_content_frame?.emotional_tone).toBe('string');
    expect(Array.isArray(detailPayload.data.kernel_entry?.limited_content_frame?.must_avoid)).toBe(true);
    expect(typeof detailPayload.data.kernel_entry?.limited_decision_basis?.interaction_read).toBe('string');
    expect(typeof detailPayload.data.kernel_entry?.limited_decision_basis?.signal_boundary).toBe('number');
    expect(typeof detailPayload.data.kernel_entry?.limited_decision_basis?.high_rupture_state).toBe('boolean');
    expect(typeof detailPayload.data.kernel_entry?.limited_decision_basis?.retelling_pressure === 'string' || detailPayload.data.kernel_entry?.limited_decision_basis?.retelling_pressure === undefined).toBe(true);
    expect(typeof detailPayload.data.kernel_entry?.limited_decision_summary).toBe('string');
    expect(typeof detailPayload.data.kernel_entry?.limited_reply_enforcement).toBe('string');
  });

  it('supports fault injection management via api-v1 debug routes', async () => {
    const app = createApiV1TestApp(engine);

    const initialRes = await app.request('http://local/api/v1/debug/faults');
    const initialPayload = await initialRes.json() as Envelope<{
      enabled: boolean;
      force_s1_degraded: boolean;
      extra_latency_ms: number;
      force_reply_text: string | null;
    }>;
    expect(initialRes.status).toBe(200);
    expect(initialPayload.ok).toBe(true);
    expect(initialPayload.data.enabled).toBe(false);

    const updateRes = await app.request('http://local/api/v1/debug/faults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        force_s1_degraded: true,
        extra_latency_ms: 20_000,
        force_reply_text: '  forced text  ',
      }),
    });
    const updatePayload = await updateRes.json() as Envelope<{
      status: 'ok';
      debug_mode: boolean;
      faults: {
        enabled: boolean;
        force_s1_degraded: boolean;
        extra_latency_ms: number;
        force_reply_text: string | null;
      };
    }>;
    expect(updateRes.status).toBe(200);
    expect(updatePayload.ok).toBe(true);
    expect(updatePayload.data.status).toBe('ok');
    expect(updatePayload.data.debug_mode).toBe(true);
    expect(updatePayload.data.faults.enabled).toBe(true);
    expect(updatePayload.data.faults.force_s1_degraded).toBe(true);
    expect(updatePayload.data.faults.extra_latency_ms).toBe(15000);
    expect(updatePayload.data.faults.force_reply_text).toBe('forced text');

    const presetsRes = await app.request('http://local/api/v1/debug/faults/presets');
    const presetsPayload = await presetsRes.json() as Envelope<{
      presets: Array<{ id: string }>;
    }>;
    expect(presetsRes.status).toBe(200);
    expect(presetsPayload.ok).toBe(true);
    expect(presetsPayload.data.presets.some((p) => p.id === 'canned-reply')).toBe(true);

    const applyRes = await app.request(
      'http://local/api/v1/debug/faults/presets/canned-reply',
      { method: 'POST' },
    );
    const applyPayload = await applyRes.json() as Envelope<{
      status: 'ok';
      preset: { id: string };
      faults: {
        enabled: boolean;
        force_decision: 'reply' | 'hesitate' | 'suppress' | null;
        force_reply_text: string | null;
      };
    }>;
    expect(applyRes.status).toBe(200);
    expect(applyPayload.ok).toBe(true);
    expect(applyPayload.data.status).toBe('ok');
    expect(applyPayload.data.preset.id).toBe('canned-reply');
    expect(applyPayload.data.faults.enabled).toBe(true);
    expect(applyPayload.data.faults.force_decision).toBe('reply');
    expect(applyPayload.data.faults.force_reply_text).toContain('FaultPreset');
  });

  it('returns wi explain validation errors with v1 envelope', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/wi/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('HTTP_400');
    expect(payload.error?.message).toContain('content is required');
  });

  it('exports debug bundle via api-v1 debug/export route', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: {
            id: 'school_crush',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'none' },
          },
          pet_bonding: {
            id: 'pet_bonding',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'switch_to_baseline' },
          },
          upsell_gift: {
            id: 'upsell_gift',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'disable_secondary' },
          },
        },
      }, null, 2),
      'utf-8',
    );
    const setMissionRes = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'export-goal-user',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    expect(setMissionRes.status).toBe(200);

    const simulateRes = await app.request('http://local/api/v1/debug/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trigger: 'user_message',
        content: 'export trace message',
      }),
    });
    expect(simulateRes.status).toBe(200);

    const res = await app.request(
      'http://local/api/v1/debug/export?metrics_last=1&traces_last=1&sessions_limit=1&messages_limit=1&goal_user_id=export-goal-user&goal_audit_limit=5',
    );
    const payload = await res.json() as Envelope<{
      generated_at: string;
      agent_id: string;
      runtime: { uptime_s: number };
      config: { api_keys_masked?: { parse_llm?: string } };
      manifests: Record<string, unknown>;
      traces: Array<{
        trace_id: string;
        kernel_entry?: {
          accepted: boolean;
          entry_mode: string;
          reject_reasons: string[];
          limited_content_frame?: {
            core_message: string;
            emotional_tone: string;
            must_avoid: string[];
            question_budget: number;
            may_open_new_topic: boolean;
            reply_length: string;
            delivery_style: string;
          };
          limited_decision_summary?: string;
          limited_reason_family?: string;
          limited_stability_band?: string;
          limited_decision_basis?: {
            interaction_read: string;
            signal_repair: number;
            signal_boundary: number;
            delta_safety: number;
            delta_rupture_load: number;
            state_rupture_load: number;
            repair_window: boolean;
            high_boundary_pressure: boolean;
            relationship_fatigue_withdrawal: boolean;
            high_rupture_state: boolean;
            dismissive_signal: boolean;
            retelling_pending: boolean;
            momentum_repair_window: boolean;
            repair_recovery_stage?: string;
            high_trust_repair_window: boolean;
            repair_significance_gate: boolean;
            warm_repair_buffer: boolean;
            user_initiated_repair_return_window: boolean;
            residual_hurt_guard: boolean;
            repair_cooldown_guard: boolean;
            cooling_repair_guard: boolean;
            warm_low_pressure_buffer: boolean;
            settled_soft_contact_buffer: boolean;
            reciprocal_response_window: boolean;
            user_initiated_return_window: boolean;
            reciprocity_missing_guard: boolean;
            sustained_momentum_buffer: boolean;
            cooling_momentum_guard: boolean;
            user_initiated_retelling_return_window: boolean;
            warm_retelling_return_buffer: boolean;
            social_retelling_return_buffer: boolean;
            retelling_source_type?: string;
            retelling_pressure?: string;
            bright_retelling_buffer: boolean;
            quiet_retelling_buffer: boolean;
            warmth_buffer_kind?: string;
            buffer_origin?: string;
            cooling_guard_kind?: string;
          };
        };
      }>;
      goals: {
        user_id: string;
        active: { source: string; primary_goal_id: string; secondary_goal_id?: string };
        audit: Array<{ reason: string }>;
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(typeof payload.data.generated_at).toBe('string');
    expect(payload.data.agent_id).toContain('api-v1-test-agent');
    expect(typeof payload.data.runtime.uptime_s).toBe('number');
    expect(payload.data.manifests).toHaveProperty('cards');
    expect(payload.data.manifests).toHaveProperty('models');
    expect(payload.data.traces[0]?.kernel_entry).toBeDefined();
    expect(typeof payload.data.traces[0]?.kernel_entry?.accepted).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_summary).toBe('string');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_reason_family).toBe('string');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_stability_band).toBe('string');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_content_frame?.core_message).toBe('string');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_content_frame?.emotional_tone).toBe('string');
    expect(Array.isArray(payload.data.traces[0]?.kernel_entry?.limited_content_frame?.must_avoid)).toBe(true);
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.interaction_read).toBe('string');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.state_rupture_load).toBe('number');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.retelling_pending).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.relationship_fatigue_withdrawal).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.momentum_repair_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.repair_recovery_stage === 'string' || payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.repair_recovery_stage === undefined).toBe(true);
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.high_trust_repair_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.repair_significance_gate).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.warm_repair_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.user_initiated_repair_return_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.residual_hurt_guard).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.repair_cooldown_guard).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.cooling_repair_guard).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.warm_low_pressure_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.settled_soft_contact_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.reciprocal_response_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.user_initiated_return_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.reciprocity_missing_guard).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.sustained_momentum_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.cooling_momentum_guard).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.user_initiated_retelling_return_window).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.warm_retelling_return_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.social_retelling_return_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.retelling_source_type === 'string' || payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.retelling_source_type === undefined).toBe(true);
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.bright_retelling_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.quiet_retelling_buffer).toBe('boolean');
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.warmth_buffer_kind === 'string' || payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.warmth_buffer_kind === undefined).toBe(true);
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.buffer_origin === 'string' || payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.buffer_origin === undefined).toBe(true);
    expect(typeof payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.cooling_guard_kind === 'string' || payload.data.traces[0]?.kernel_entry?.limited_decision_basis?.cooling_guard_kind === undefined).toBe(true);
    expect(payload.data.goals.user_id).toBe('export-goal-user');
    expect(payload.data.goals.active.source).toBe('mission');
    expect(payload.data.goals.active.primary_goal_id).toBe('pet_bonding');
    expect(payload.data.goals.audit[0]?.reason).toBe('mission_set');
  });

  it('filters mission self-heal audit reason in debug export goal bundle', async () => {
    const app = createApiV1TestApp(engine);
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals.json'),
      JSON.stringify({
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: {
            id: 'school_crush',
            enabled: true,
            confidence_threshold: 0.7,
            completion: [],
            on_complete: { action: 'none' },
          },
        },
      }, null, 2),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals-state.json'),
      JSON.stringify({
        users: {
          'invalid-goal-user': {
            active: {
              source: 'mission',
              primary_goal_id: 'unknown_goal',
            },
            mission: {
              primary_goal_id: 'unknown_goal',
            },
            progress: {},
            audit_log: [],
          },
        },
      }, null, 2),
      'utf-8',
    );

    const res = await app.request(
      'http://local/api/v1/debug/export?goal_user_id=invalid-goal-user&goal_audit_reason=mission_invalid_reset_to_baseline&goal_audit_limit=5',
    );
    const payload = await res.json() as Envelope<{
      goals: {
        active: { source: string; primary_goal_id: string };
        audit: Array<{ reason: string; details?: { error?: string } }>;
        audit_count: number;
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.goals.active.source).toBe('baseline');
    expect(payload.data.goals.active.primary_goal_id).toBe('school_crush');
    expect(payload.data.goals.audit_count).toBe(1);
    expect(payload.data.goals.audit[0]?.reason).toBe('mission_invalid_reset_to_baseline');
    expect(payload.data.goals.audit[0]?.details?.error).toContain('unknown_goal');
  });

  it('returns validation error when debug export goal_audit_reason is invalid', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request(
      'http://local/api/v1/debug/export?goal_audit_reason=invalid_reason',
    );
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('HTTP_400');
    expect(payload.error?.message).toContain('goal_audit_reason is invalid');
  });


  it('returns runtime control-plane debug summary via api-v1 debug route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request(
      'http://local/api/v1/debug/control-plane/runtime?user_id=user-a&session_id=session-1&domain_profile=companion_safe',
    );
    const payload = await res.json() as Envelope<{
      path_kind: string;
      request: { user_id: string; session_id: string; domain_profile: string };
      bootstrap: {
        package_source: { package_class: string; runtime_domain_profile: string };
        policy_resolution: { relationship_seed: string; boundary_profile: string };
        activation_readiness: { lifecycle_state: string };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.path_kind).toBe('runtime');
    expect(payload.data.request).toEqual({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    expect(payload.data.bootstrap.package_source.package_class).toBe('standard_character');
    expect(typeof payload.data.bootstrap.policy_resolution.relationship_seed).toBe('string');
    expect(typeof payload.data.bootstrap.activation_readiness.lifecycle_state).toBe('string');
  });

  it('returns public-profile control-plane debug summary via api-v1 debug route', async () => {
    const creatorEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
        public_profile_external_agent_identity: {
          did: 'did:wba:awiki.ai:cgw:abc',
          handle: 'cgw.awiki.ai',
          provider: 'awiki',
          public_profile_url: 'https://cgw.awiki.ai',
          mailbox_address: 'cgw.awiki.ai',
          verification_method: 'did-wba',
          status: 'linked',
        },
      } as any),
    });

    try {
      const app = createApiV1TestApp(creatorEngine);
      const res = await app.request('http://local/api/v1/debug/control-plane/public-profile');
      const payload = await res.json() as Envelope<{
        path_kind: string;
        bootstrap: {
          package_source: {
            package_class: string;
            runtime_domain_profile: string;
            external_agent_identity?: { handle: string };
          };
          policy_resolution: { relationship_seed: string; boundary_profile: string };
          activation_readiness: { lifecycle_state: string };
        };
      }>;

      expect(res.status).toBe(200);
      expect(payload.ok).toBe(true);
      expect(payload.data.path_kind).toBe('public_profile');
      expect(payload.data.bootstrap.package_source.package_class).toBe('creator_twin');
      expect(payload.data.bootstrap.package_source.runtime_domain_profile).toBe('creator_adult');
      expect(payload.data.bootstrap.package_source.external_agent_identity?.handle).toBe('cgw.awiki.ai');
      expect(typeof payload.data.bootstrap.policy_resolution.relationship_seed).toBe('string');
      expect(typeof payload.data.bootstrap.activation_readiness.lifecycle_state).toBe('string');
    } finally {
      creatorEngine.destroy();
    }
  });

  it('returns control-plane comparison via api-v1 debug route', async () => {
    const creatorEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
        public_profile_external_agent_identity: {
          did: 'did:wba:awiki.ai:cgw:abc',
          handle: 'cgw.awiki.ai',
          provider: 'awiki',
          public_profile_url: 'https://cgw.awiki.ai',
          mailbox_address: 'cgw.awiki.ai',
          verification_method: 'did-wba',
          status: 'linked',
        },
      } as any),
    });

    try {
      const app = createApiV1TestApp(creatorEngine);
      const res = await app.request(
        'http://local/api/v1/debug/control-plane/compare?user_id=user-a&session_id=session-1&domain_profile=companion_safe',
      );
      const payload = await res.json() as Envelope<{
        path_kind: string;
        runtime: {
          package_source: { package_class: string; runtime_domain_profile: string };
          policy_resolution: { relationship_seed: string; boundary_profile: string };
        };
        public_profile: {
          package_source: { package_class: string; runtime_domain_profile: string };
          policy_resolution: { relationship_seed: string; boundary_profile: string };
        };
        comparison: {
          matches: boolean;
          differences: string[];
        };
      }>;

      expect(res.status).toBe(200);
      expect(payload.ok).toBe(true);
      expect(payload.data.path_kind).toBe('compare');
      expect(typeof payload.data.comparison.matches).toBe('boolean');
      expect(Array.isArray(payload.data.comparison.differences)).toBe(true);
    } finally {
      creatorEngine.destroy();
    }
  });


  it('normalizes debug simulate server errors with v1 error envelope', async () => {
    const app = createApiV1TestApp(engine);
    const originalRun = engine.run;
    (engine as { run: typeof engine.run }).run = async () => {
      throw new Error('forced simulate failure');
    };

    try {
      const res = await app.request('http://local/api/v1/debug/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trigger: 'user_message',
          content: 'hello',
        }),
      });
      const payload = await res.json() as Envelope<Record<string, unknown>>;

      expect(res.status).toBe(500);
      expect(payload.ok).toBe(false);
      expect(payload.error?.code).toBe('HTTP_500');
      expect(payload.error?.message).toContain('forced simulate failure');
    } finally {
      (engine as { run: typeof engine.run }).run = originalRun;
    }
  });
});

  it('returns a public profile with presence summary when user scope is provided', async () => {
    const app = createApiV1TestApp(engine);
    await engine.seedPublicLifeForTest?.({
      dispatch_instance: {
        dispatch_instance_id: 'dispatch:presence',
        character_id: 'character',
        user_id: 'user-a',
        source_offer_id: 'offer:presence',
        dispatch_type: 'public_dispatch',
        status: 'completed',
        created_at: '2026-03-08T10:12:00.000Z',
        started_at: '2026-03-08T10:13:00.000Z',
        completed_at: '2026-03-08T10:20:00.000Z',
        dispatch_intent: 'gentle_public_presence',
        intent_summary: 'summary:dispatch:presence',
        candidate_hubs: ['the_midnight_convenience_store'],
        selected_hub: 'the_midnight_convenience_store',
        public_shadow_id: 'shadow:character',
        outcome_level: 'social_echo_return',
        primary_outcome_id: 'outcome:presence',
        created_from: 'accepted_offer',
      },
      placement: {
        placement_id: 'placement:presence',
        dispatch_instance_id: 'dispatch:presence',
        plaza_id: 'the_midnight_convenience_store',
        visibility_state: 'live',
      },
    });

    const res = await app.request('http://local/api/v1/public-profile?user_id=user-a');
    const payload = await res.json() as Envelope<{
      public_presence_summary: {
        status: string;
        latest_plaza_id: string | null;
        latest_outcome_level: string | null;
        recent_public_activity: {
          activity_count: number;
          latest_plaza_id: string | null;
          latest_outcome_level: string | null;
        };
      };
      public_shadow?: {
        shadow_id: string;
        status: string;
        public_identity_handle: string | null;
        latest_anchor?: { plaza_id: string | null; outcome_level: string | null };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });
    expect(payload.data.public_shadow).toBeDefined();
    expect(typeof payload.data.public_shadow?.shadow_id).toBe('string');
    expect(typeof payload.data.public_shadow?.status).toBe('string');
    expect(payload.data.public_shadow?.public_identity_handle ?? null).toBe(null);
    expect(payload.data.public_shadow?.latest_anchor).toEqual({
      plaza_id: 'the_midnight_convenience_store',
      outcome_level: 'social_echo_return',
    });
  });

  it('uses the latest completed scoped dispatch for public profile summary and shadow anchor', async () => {
    const isolatedDir = createTempWorkspace('alan-api-v1-public-profile-latest-');
    const isolatedEngine = createTestAlanEngine({ workspacePath: isolatedDir });

    try {
      const app = createApiV1TestApp(isolatedEngine);
      await isolatedEngine.seedPublicLifeForTest?.({
        dispatch_instance: {
          dispatch_instance_id: 'dispatch:older-created-later-completed',
          character_id: 'character',
          user_id: 'user-a',
          source_offer_id: 'offer:older-created-later-completed',
          dispatch_type: 'public_dispatch',
          status: 'completed',
          created_at: '2026-03-08T10:12:00.000Z',
          started_at: '2026-03-08T10:13:00.000Z',
          completed_at: '2026-03-08T11:20:00.000Z',
          dispatch_intent: 'gentle_public_presence',
          intent_summary: 'late completion wins',
          candidate_hubs: ['the_midnight_convenience_store'],
          selected_hub: 'the_midnight_convenience_store',
          public_shadow_id: 'shadow:character',
          outcome_level: 'social_echo_return',
          primary_outcome_id: 'outcome:late',
          created_from: 'accepted_offer',
        },
        placement: {
          placement_id: 'placement:late-completion',
          dispatch_instance_id: 'dispatch:older-created-later-completed',
          plaza_id: 'the_midnight_convenience_store',
          visibility_state: 'live',
        },
      });
      await isolatedEngine.seedPublicLifeForTest?.({
        dispatch_instance: {
          dispatch_instance_id: 'dispatch:newer-created-earlier-completed',
          character_id: 'character',
          user_id: 'user-a',
          source_offer_id: 'offer:newer-created-earlier-completed',
          dispatch_type: 'public_dispatch',
          status: 'completed',
          created_at: '2026-03-08T11:00:00.000Z',
          started_at: '2026-03-08T11:01:00.000Z',
          completed_at: '2026-03-08T11:10:00.000Z',
          dispatch_intent: 'gentle_public_presence',
          intent_summary: 'earlier completion loses',
          candidate_hubs: ['tea_party_above_the_clouds'],
          selected_hub: 'tea_party_above_the_clouds',
          public_shadow_id: 'shadow:character',
          outcome_level: 'primary_encounter_return',
          primary_outcome_id: 'outcome:earlier',
          created_from: 'accepted_offer',
        },
        placement: {
          placement_id: 'placement:earlier-completion',
          dispatch_instance_id: 'dispatch:newer-created-earlier-completed',
          plaza_id: 'tea_party_above_the_clouds',
          visibility_state: 'live',
        },
      });

      const res = await app.request('http://local/api/v1/public-profile?user_id=user-a');
      const payload = await res.json() as Envelope<{
        public_presence_summary: {
          status: string;
          latest_plaza_id: string | null;
          latest_outcome_level: string | null;
          recent_public_activity: {
            activity_count: number;
            latest_plaza_id: string | null;
            latest_outcome_level: string | null;
          };
        };
        public_shadow?: {
          latest_anchor?: { plaza_id: string | null; outcome_level: string | null };
        };
      }>;

      expect(res.status).toBe(200);
      expect(payload.ok).toBe(true);
      expect(payload.data.public_presence_summary).toEqual({
        status: 'recent_activity',
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
        recent_public_activity: {
          activity_count: 2,
          latest_plaza_id: 'the_midnight_convenience_store',
          latest_outcome_level: 'social_echo_return',
        },
      });
      expect(payload.data.public_shadow?.latest_anchor).toEqual({
        plaza_id: 'the_midnight_convenience_store',
        outcome_level: 'social_echo_return',
      });
    } finally {
      isolatedEngine.destroy();
      removeTempWorkspace(isolatedDir);
    }
  });

  it('returns a creator-twin-aware public profile via api-v1', async () => {
    const creatorEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
        public_profile_external_agent_identity: {
          did: 'did:wba:awiki.ai:cgw:abc',
          handle: 'cgw.awiki.ai',
          provider: 'awiki',
          public_profile_url: 'https://cgw.awiki.ai',
          mailbox_address: 'cgw.awiki.ai',
          verification_method: 'did-wba',
          status: 'linked',
        },
      } as any),
    });
    const app = createApiV1TestApp(creatorEngine);

    const res = await app.request('http://local/api/v1/public-profile');
    const payload = await res.json() as Envelope<{
      public_identity?: { handle: string; profile_url: string; mailbox_address: string };
      public_capabilities: { domain_profile: string };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.public_identity).toEqual({
      handle: 'cgw.awiki.ai',
      profile_url: 'https://cgw.awiki.ai',
      mailbox_address: 'cgw.awiki.ai',
    });
    expect(payload.data.public_capabilities.domain_profile).toBe('creator_adult');

    creatorEngine.destroy();
  });

  it('returns a public profile via api-v1', async () => {
    const app = createApiV1TestApp(engine);

    const res = await app.request('http://local/api/v1/public-profile');
    const payload = await res.json() as Envelope<{
      character_id: string;
      display_name: string;
      summary: string;
      public_identity?: { handle: string; profile_url: string; mailbox_address: string };
      public_capabilities: {
        domain_profile: string;
        public_life_enabled: boolean;
        delegated_public_shadow_ready: boolean;
      };
      public_presence: { status: string; handle: string | null };
      public_presence_summary?: { status: string; latest_plaza_id: string | null; latest_outcome_level: string | null; recent_public_activity: { activity_count: number; latest_plaza_id: string | null; latest_outcome_level: string | null } };
      public_shadow?: {
        shadow_id: string;
        status: string;
        public_identity_handle: string | null;
        latest_anchor?: { plaza_id: string | null; outcome_level: string | null };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(typeof payload.data.character_id).toBe('string');
    expect(payload.data.character_id.length).toBeGreaterThan(0);
    expect(typeof payload.data.display_name).toBe('string');
    expect(typeof payload.data.summary).toBe('string');
    if (payload.data.public_identity) {
      expect(typeof payload.data.public_identity.mailbox_address).toBe('string');
      expect(payload.data.public_identity.mailbox_address.length).toBeGreaterThan(0);
    }
    expect(typeof payload.data.public_capabilities.domain_profile).toBe('string');
    expect(typeof payload.data.public_capabilities.public_life_enabled).toBe('boolean');
    expect(typeof payload.data.public_capabilities.delegated_public_shadow_ready).toBe('boolean');
    expect(typeof payload.data.public_presence.status).toBe('string');
    if (payload.data.public_shadow) {
      expect(typeof payload.data.public_shadow.shadow_id).toBe('string');
      expect(typeof payload.data.public_shadow.status).toBe('string');
    }
  });


it('keeps public-profile and plaza api data across engine recreation for the same workspace', async () => {
  const isolatedDir = createTempWorkspace('alan-api-v1-persisted-public-life-');
  const makeEngine = () => createTestAlanEngine({
    workspacePath: isolatedDir,
    config: ({
      public_profile_package_class: 'creator_twin',
      public_profile_domain_profile: 'creator_adult',
    } as any),
  });

  try {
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

    const appA = createApiV1TestApp(engineA);
    const simulateRes = await appA.request('http://local/api/v1/debug/behavior/public-life/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
        s1_output: {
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
        },
      }),
    });
    expect(simulateRes.status).toBe(200);
    engineA.destroy();

    const engineB = makeEngine();
    const appB = createApiV1TestApp(engineB);

    const profileRes = await appB.request('http://local/api/v1/public-profile?user_id=user-a');
    const profilePayload = await profileRes.json() as Envelope<{
      public_presence_summary: {
        status: string;
        latest_plaza_id: string | null;
        latest_outcome_level: string | null;
        recent_public_activity: { activity_count: number; latest_plaza_id: string | null; latest_outcome_level: string | null };
      };
    }>;
    expect(profileRes.status).toBe(200);
    expect(profilePayload.data.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });

    const plazaRes = await appB.request('http://local/api/v1/plaza/read?user_id=user-a');
    const plazaPayload = await plazaRes.json() as Envelope<{ plazas: Array<{ plaza_id: string }> }>;
    expect(plazaRes.status).toBe(200);
    expect(plazaPayload.data.plazas).toHaveLength(1);
    expect(plazaPayload.data.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engineB.destroy();
  } finally {
    removeTempWorkspace(isolatedDir);
  }
});
