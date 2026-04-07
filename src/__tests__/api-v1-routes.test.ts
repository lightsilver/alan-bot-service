import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';

const clawtiQueryOneMock = vi.fn();
vi.mock('../storage/pg/clawti-pool.js', () => ({
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { AlanEngine } from '../server/engine.js';
import { ProactiveMessageStore } from '../server/routes/proactive.js';
import { createApiV1TestApp } from '../testkit/app-factory.js';
import { createJsonContractRuns } from '../testkit/contract-runner.js';
import { createTestAlanEngine } from '../testkit/engine-factory.js';
import { createOpenAIFetchMock } from '../testkit/provider-mock.js';
import { createTempWorkspace, removeTempWorkspace } from '../testkit/tmp-workspace.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { System1Output } from '../types/index.js';
import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { PipelineTraceRecord } from '../storage/traces.js';

let tmpDir: string;
let engine: AlanEngine;

type Envelope<T> = {
  ok: boolean;
  data: T;
  error?: { code?: string; message?: string };
};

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

function makeDebugState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'api-v1-test-agent',
      character_id: 'debug-char',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 50,
      trust_score: 55,
      attachment_score: 30,
      safety_score: 60,
      initiative_habit: 20,
      rupture_load: 5,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 35,
      inhibition: 60,
      expressivity: 40,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 30,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 0,
      arousal: 20,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeDebugSystem1Output(): System1Output {
  return {
    event_classification: { type: 'neutral_reply', importance: 0.6 },
    emotional_interpretation: { joy: 0.1, trust: 0.1 },
    cognitive_projection: 'gentle reconnection',
    wi_expansion: [],
    impulse_narrative: 'steady',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function makeDebugPlan(): ReplyBehaviorPlan {
  return {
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
      must_include: ['lightly express remembering the user'],
      must_avoid: ['strong pressure'],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 0,
      ending_shape: 'soft_close',
      reply_length: 'short',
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
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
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
  };
}

function makeReplayableTraceRecord(traceId: string): PipelineTraceRecord {
  return {
    trace_id: traceId,
    timestamp: '2026-03-12T10:05:00.000Z',
    trace_version: 2,
    run_kind: 'synthetic',
    debug_capability_level: 1,
    stage_envelope: {
      stage: 'full',
      t0_state: makeDebugState(),
      t3_s1_output: {
        raw: makeDebugSystem1Output(),
      },
      t4_planner_output: {
        rule_id: 'rule-debug',
        rule_summary: 'debug rule summary',
        plan: makeDebugPlan(),
      },
    },
    event: {
      trigger: 'user_message',
      content: 'trace replay input',
      metadata: {
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    },
    decision: 'reply',
    actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
    action_types: ['reply'],
    impulse: {
      value: 0.6,
      components: {
        base_impulse: 0,
        emotion_urgency: 0,
        suppression_pressure: 0,
        memory_pressure: 0,
        time_pressure: 0,
        event_importance: 0,
        user_message_increment: 0,
      },
      fire_threshold: 0.5,
      fired: true,
    },
    emotion_before: {
      current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
      baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: '2026-03-12T10:05:00.000Z',
      session_start: '2026-03-12T10:00:00.000Z',
    },
    emotion_after: {
      current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
      baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: '2026-03-12T10:05:00.000Z',
      session_start: '2026-03-12T10:00:00.000Z',
    },
    system1_output_raw: makeDebugSystem1Output(),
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
      timestamp: '2026-03-12T10:05:00.000Z',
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
  };
}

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
    clawtiQueryOneMock.mockReset();
    clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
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

  it('returns 400 for chat/messages when attachments are provided on text-only route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'hello',
        attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
      }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('ATTACHMENT_MODALITY_UNSUPPORTED');
  });

  it('routes chat/messages to the clawti PG engine when explicit PG scope is provided', async () => {
    const alanSubmitSpy = vi.spyOn(engine.inbox, 'submit');
    const clawtiRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-pg',
      decision: 'reply',
      reply: 'pg hello',
      actions: [],
      metrics: { token_usage: { s2_out: 2 } },
      impulse: { value: 0.7 },
      emotion: { current: { joy: 0.5 } },
      merged_messages: 1,
      segments: [{ content: 'pg hello', delay_ms: 0 }],
      delivery_mode: 'single',
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: { run: clawtiRun } as any,
    });

    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'hello pg',
        product: 'soulvai2',
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
      }),
    });

    const payload = await res.json() as Envelope<{ reply: string; trace_id: string }>;
    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.reply).toBe('pg hello');
    expect(payload.data.trace_id).toBe('trace-pg');
    expect(clawtiRun).toHaveBeenCalledTimes(1);
    expect(clawtiRun.mock.calls[0]?.[2]).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'companion_safe',
    });
    expect(alanSubmitSpy).not.toHaveBeenCalled();
  });

  it('routes public-profile and plaza reads to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetPublicProfile = vi.fn().mockResolvedValue({
      character_id: 'char-a',
      display_name: 'PG Character',
      summary: 'pg summary',
      public_capabilities: {
        domain_profile: 'creator_adult',
        public_life_enabled: true,
        delegated_public_shadow_ready: true,
      },
      public_presence: {
        status: 'public_ready',
        handle: 'pg.handle',
      },
      public_presence_summary: {
        status: 'recent_activity',
        latest_plaza_id: 'plaza-pg',
        latest_outcome_level: 'social_echo_return',
        recent_public_activity: {
          activity_count: 1,
          latest_plaza_id: 'plaza-pg',
          latest_outcome_level: 'social_echo_return',
        },
      },
    });
    const clawtiGetPlazaReadModel = vi.fn().mockResolvedValue({
      plazas: [{ plaza_id: 'plaza-pg' }],
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getPublicProfile: clawtiGetPublicProfile,
        getPlazaReadModel: clawtiGetPlazaReadModel,
      } as any,
    });

    const profileRes = await app.request(
      'http://local/api/v1/public-profile?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );
    const plazaRes = await app.request(
      'http://local/api/v1/plaza/read?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );

    const profilePayload = await profileRes.json() as Envelope<{ display_name: string }>;
    const plazaPayload = await plazaRes.json() as Envelope<{ plazas: Array<{ plaza_id: string }> }>;

    expect(profileRes.status).toBe(200);
    expect(profilePayload.ok).toBe(true);
    expect(profilePayload.data.display_name).toBe('PG Character');
    expect(plazaRes.status).toBe(200);
    expect(plazaPayload.ok).toBe(true);
    expect(plazaPayload.data.plazas[0]?.plaza_id).toBe('plaza-pg');
    expect(clawtiGetPublicProfile).toHaveBeenCalledTimes(1);
    expect(clawtiGetPlazaReadModel).toHaveBeenCalledTimes(1);
  });

  it('routes chat sessions and history to the clawti PG engine when PG scope is provided', async () => {
    const clawtiListChatSessions = vi.fn().mockResolvedValue([
      {
        session_id: 'conversation-1',
        last_message: '2026-03-09T10:00:00.000Z',
        message_count: 3,
      },
    ]);
    const clawtiGetChatHistory = vi.fn().mockResolvedValue([
      {
        id: 0,
        session_id: 'conversation-1',
        role: 'user',
        content: 'hello pg history',
        timestamp: '2026-03-09T09:59:00.000Z',
      },
      {
        id: 1,
        session_id: 'conversation-1',
        role: 'assistant',
        content: 'hello back',
        timestamp: '2026-03-09T10:00:00.000Z',
      },
    ]);
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        listChatSessions: clawtiListChatSessions,
        getChatHistory: clawtiGetChatHistory,
      } as any,
    });

    const sessionsRes = await app.request(
      'http://local/api/v1/chat/sessions?workspace_key=ws-1&character_id=char-a&user_id=user-a&limit=5',
    );
    const historyRes = await app.request(
      'http://local/api/v1/chat/history?workspace_key=ws-1&character_id=char-a&user_id=user-a&session_id=conversation-1&limit=10',
    );

    const sessionsPayload = await sessionsRes.json() as Envelope<{
      sessions: Array<{ session_id: string; last_message: string; message_count: number }>;
      count: number;
    }>;
    const historyPayload = await historyRes.json() as Envelope<{
      messages: Array<{ session_id: string; role: string; content: string }>;
      count: number;
    }>;

    expect(sessionsRes.status).toBe(200);
    expect(sessionsPayload.ok).toBe(true);
    expect(sessionsPayload.data.count).toBe(1);
    expect(sessionsPayload.data.sessions[0]?.session_id).toBe('conversation-1');

    expect(historyRes.status).toBe(200);
    expect(historyPayload.ok).toBe(true);
    expect(historyPayload.data.count).toBe(2);
    expect(historyPayload.data.messages[0]?.content).toBe('hello pg history');
    expect(historyPayload.data.messages[1]?.content).toBe('hello back');

    expect(clawtiListChatSessions).toHaveBeenCalledTimes(1);
    expect(clawtiListChatSessions).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      limit: 5,
    });
    expect(clawtiGetChatHistory).toHaveBeenCalledTimes(1);
    expect(clawtiGetChatHistory).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      session_id: 'conversation-1',
      limit: 10,
    });
  });

  it('routes metrics and traces to the clawti PG engine when PG scope is provided', async () => {
    const clawtiListMetrics = vi.fn().mockResolvedValue([
      {
        timestamp: '2026-03-09T12:00:00.000Z',
        trigger: 'user_message',
        duration_ms: 321,
      },
    ]);
    const clawtiListTraces = vi.fn().mockResolvedValue([
      {
        trace_id: 'trace-pg',
        timestamp: '2026-03-09T12:00:00.000Z',
        event: { content: 'hello trace' },
      },
    ]);
    const clawtiGetTraceById = vi.fn().mockResolvedValue({
      trace_id: 'trace-pg',
      timestamp: '2026-03-09T12:00:00.000Z',
      event: { content: 'hello trace' },
      stage_envelope: {
        stage: 'full',
        full_path_evidence: {
          request_overlay: {
            relationship: { effective_level: 4 },
          },
          prompt_context: {
            behavior_runtime_context: 'Behavior runtime supplement',
          },
        },
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        listMetrics: clawtiListMetrics,
        listTraces: clawtiListTraces,
        getTraceById: clawtiGetTraceById,
      } as any,
    });

    const metricsRes = await app.request(
      'http://local/api/v1/metrics?workspace_key=ws-1&character_id=char-a&user_id=user-a&last=5',
    );
    const tracesRes = await app.request(
      'http://local/api/v1/debug/traces?workspace_key=ws-1&character_id=char-a&user_id=user-a&last=5',
    );
    const traceRes = await app.request(
      'http://local/api/v1/debug/traces/trace-pg?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );

    const metricsPayload = await metricsRes.json() as Envelope<{
      metrics: Array<{ duration_ms: number }>;
      count: number;
    }>;
    const tracesPayload = await tracesRes.json() as Envelope<{
      traces: Array<{ trace_id: string }>;
      count: number;
    }>;
    const tracePayload = await traceRes.json() as Envelope<{
      trace_id: string;
      event: { content: string };
      stage_envelope?: {
        stage?: string;
        full_path_evidence?: {
          request_overlay?: {
            relationship?: { effective_level?: number };
          };
          prompt_context?: {
            behavior_runtime_context?: string;
          };
        };
      };
    }>;

    expect(metricsRes.status).toBe(200);
    expect(metricsPayload.ok).toBe(true);
    expect(metricsPayload.data.count).toBe(1);
    expect(metricsPayload.data.metrics[0]?.duration_ms).toBe(321);

    expect(tracesRes.status).toBe(200);
    expect(tracesPayload.ok).toBe(true);
    expect(tracesPayload.data.count).toBe(1);
    expect(tracesPayload.data.traces[0]?.trace_id).toBe('trace-pg');

    expect(traceRes.status).toBe(200);
    expect(tracePayload.ok).toBe(true);
    expect(tracePayload.data.trace_id).toBe('trace-pg');
    expect(tracePayload.data.event.content).toBe('hello trace');
    expect(tracePayload.data.stage_envelope?.stage).toBe('full');
    expect(
      tracePayload.data.stage_envelope?.full_path_evidence?.request_overlay?.relationship?.effective_level,
    ).toBe(4);
    expect(
      tracePayload.data.stage_envelope?.full_path_evidence?.prompt_context?.behavior_runtime_context,
    ).toContain('Behavior runtime supplement');

    expect(clawtiListMetrics).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      limit: 5,
    });
    expect(clawtiListTraces).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      limit: 5,
    });
    expect(clawtiGetTraceById).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      trace_id: 'trace-pg',
    });
  });

  it('routes debug simulate to the clawti PG engine when PG scope is provided', async () => {
    const alanRunSpy = vi.spyOn(engine, 'run');
    const clawtiRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-pg-sim',
      decision: 'reply',
      reply: 'pg debug hello',
      actions: [{ type: 'reply', content: 'pg debug hello' }],
      impulse: { value: 0.7 },
      emotion: { current: { joy: 0.5 } },
      goal_runtime: null,
      metrics: { duration_ms: 123 },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: { run: clawtiRun } as any,
    });

    const res = await app.request('http://local/api/v1/debug/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product: 'soulvai2',
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        content: 'hello pg simulate',
      }),
    });
    const payload = await res.json() as Envelope<{
      status: 'ok';
      trace_id: string;
      reply: string | null;
      action_types: string[];
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(payload.data.trace_id).toBe('trace-pg-sim');
    expect(payload.data.reply).toBe('pg debug hello');
    expect(payload.data.action_types).toEqual(['reply']);
    expect(clawtiRun).toHaveBeenCalledTimes(1);
    expect(clawtiRun.mock.calls[0]?.[2]).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'companion_safe',
    });
    expect(alanRunSpy).not.toHaveBeenCalled();
  });

  it('returns 400 for debug simulate when attachments are provided on text-only route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hello simulate',
        attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
      }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('ATTACHMENT_MODALITY_UNSUPPORTED');
  });

  it('routes state snapshot to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetDebugStateSnapshot = vi.fn().mockResolvedValue({
      emotion: { current: { joy: 0.5 } },
      impulse: 'impulse text',
      wi_total: 7,
      card: { character_name: 'PG Character' },
      preset: null,
      session: {
        session_id: 'conversation-1',
        last_message: '2026-03-09T10:00:00.000Z',
        message_count: 3,
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getDebugStateSnapshot: clawtiGetDebugStateSnapshot,
      } as any,
    });

    const res = await app.request(
      'http://local/api/v1/state?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );
    const payload = await res.json() as Envelope<{
      wi: { total: number };
      card: { character_name: string };
      session: { session_id: string };
      agent_id: string;
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.wi.total).toBe(7);
    expect(payload.data.card.character_name).toBe('PG Character');
    expect(payload.data.session.session_id).toBe('conversation-1');
    expect(payload.data.agent_id).toBe('ws-1');
    expect(clawtiGetDebugStateSnapshot).toHaveBeenCalledTimes(1);
    expect(clawtiGetDebugStateSnapshot).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });
  });

  it('routes chat/messages/stream to the clawti PG engine when explicit PG scope is provided', async () => {
    const alanSubmitSpy = vi.spyOn(engine.inbox, 'submit');
    const clawtiRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-pg-stream',
      decision: 'reply',
      reply: 'pg stream hello',
      actions: [],
      metrics: { token_usage: { s2_out: 3 } },
      impulse: { value: 0.7 },
      emotion: { current: { joy: 0.5 } },
      merged_messages: 1,
      segments: [{ content: 'pg stream hello', delay_ms: 0 }],
      delivery_mode: 'single',
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: { run: clawtiRun } as any,
    });

    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'hello pg stream',
        product: 'soulvai2',
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('event: start');
    expect(text).toContain('event: done');
    expect(text).toContain('"trace_id":"trace-pg-stream"');
    expect(text).toContain('"reply":"pg stream hello"');
    expect(clawtiRun).toHaveBeenCalledTimes(1);
    expect(clawtiRun.mock.calls[0]?.[2]).toEqual({
      userId: 'user-a',
      characterId: 'char-a',
      domainProfile: 'companion_safe',
    });
    expect(alanSubmitSpy).not.toHaveBeenCalled();
  });

  it('routes debug behavior public-life simulate to the clawti PG engine when explicit PG scope is provided', async () => {
    const clawtiBridge = vi.fn().mockResolvedValue({
      public_life: {
        created_offer: true,
        created_dispatch: true,
        created_retelling_hook: true,
      },
      retelling: {
        consumed_pending_hook: false,
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: { runBehaviorPublicLifeBridge: clawtiBridge } as any,
    });

    const res = await app.request(
      'http://local/api/v1/debug/behavior/public-life/simulate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_key: 'ws-1',
          character_id: 'char-a',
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
      },
    );

    const payload = await res.json() as Envelope<{
      public_life: { created_offer: boolean };
    }>;
    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.public_life.created_offer).toBe(true);
    expect(clawtiBridge).toHaveBeenCalledTimes(1);
  });

  it('returns 400 for debug behavior public-life simulate when attachments are provided on text-only route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request(
      'http://local/api/v1/debug/behavior/public-life/simulate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: 'hello public life',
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
          attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
        }),
      },
    );
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('ATTACHMENT_MODALITY_UNSUPPORTED');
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
    expect(profilePayload.data.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));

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

  it('returns 400 for chat/messages/stream when attachments are provided on text-only route', async () => {
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'hello',
        attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
      }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('ATTACHMENT_MODALITY_UNSUPPORTED');
  });


  it('returns display_segments in chat/messages JSON when inbox result carries marked narration', async () => {
    const app = createApiV1TestApp(engine);
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async () => ({
      trace_id: 'trace-display',
      decision: 'reply',
      reply: '她走近一步，**轻轻握住你的手**“别紧张，我在这里。”',
      display_segments: [
        { type: 'narration' as const, content: '她走近一步，' },
        { type: 'narration' as const, content: '轻轻握住你的手' },
        { type: 'dialogue' as const, content: '别紧张，我在这里。' },
      ],
      display_segment_source: 'explicit' as const,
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
      body: JSON.stringify({ message: 'show me display segments' }),
    });
    const payload = await res.json() as Envelope<Record<string, unknown>>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect((payload.data as any).display_segments).toEqual([
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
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

  it('returns display_segments in chat/messages/stream done event when inbox result carries marked narration', async () => {
    const app = createApiV1TestApp(engine);
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async () => ({
      trace_id: 'trace-display',
      decision: 'reply',
      reply: '她走近一步，**轻轻握住你的手**“别紧张，我在这里。”',
      display_segments: [
        { type: 'narration' as const, content: '她走近一步，' },
        { type: 'narration' as const, content: '轻轻握住你的手' },
        { type: 'dialogue' as const, content: '别紧张，我在这里。' },
      ],
      display_segment_source: 'explicit' as const,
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
      body: JSON.stringify({ message: 'stream display segments' }),
    });
    const body = await res.text();
    const doneMatch = body.match(/event: done\ndata: (.+)\n/);
    expect(doneMatch).not.toBeNull();
    const doneData = JSON.parse(doneMatch![1]);
    expect(doneData.display_segments).toEqual([
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
    expect(body).toContain('event: segments_complete');
  });

  it('emits segments_complete in chat/messages/stream when inbox result carries explicit display_segments', async () => {
    const app = createApiV1TestApp(engine);
    const originalSubmit = engine.inbox.submit.bind(engine.inbox);
    (engine.inbox as { submit: typeof originalSubmit }).submit = async () => ({
      trace_id: 'trace-explicit-segments',
      decision: 'reply',
      reply: '**She paused.** "Okay."',
      display_segments: [
        { type: 'narration' as const, content: 'She paused.' },
        { type: 'dialogue' as const, content: 'Okay.' },
      ],
      display_segment_source: 'explicit' as const,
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
      body: JSON.stringify({ message: 'stream explicit segments' }),
    });
    const body = await res.text();
    const segMatch = body.match(/event: segments_complete\ndata: (.+)\n/);
    expect(segMatch).not.toBeNull();
    const segData = JSON.parse(segMatch![1]);
    expect(segData.segment_source).toBe('explicit');
    expect(segData.display_segments).toEqual([
      { type: 'narration', content: 'She paused.' },
      { type: 'dialogue', content: 'Okay.' },
    ]);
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
    expect(payload.data.kernel_entry?.run_kind).toBe('real');
    expect(payload.data.kernel_entry?.debug_capability_level).toBe(2);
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
        content: 'I miss you. ![photo](https://example.com/share.jpg)',
        triggerType: 'emotion',
        goalContext: {
          userId: 'client-abc',
          source: 'mission',
          primaryGoalId: 'user_delight',
        },
        richPayload: {
          kind: 'proactive_share',
          image: {
            url: 'https://example.com/share.jpg',
          },
        },
      }),
    });
    const createPayload = await createRes.json() as Envelope<{
      id: string;
      goalContext?: { userId?: string };
      richPayload?: { kind?: string; image?: { url?: string } };
    }>;
    expect(createRes.status).toBe(201);
    expect(createPayload.ok).toBe(true);
    const messageId = createPayload.data.id;
    expect(typeof messageId).toBe('string');
    expect(createPayload.data.goalContext?.userId).toBe('client-abc');
    expect(createPayload.data.richPayload?.kind).toBe('proactive_share');

    const listRes = await app.request('http://local/api/v1/proactive/messages?unread=true');
    const listPayload = await listRes.json() as Envelope<{
      messages: Array<{
        id: string;
        goalContext?: { userId?: string };
        richPayload?: { kind?: string; image?: { url?: string } };
      }>;
    }>;
    expect(listRes.status).toBe(200);
    expect(listPayload.ok).toBe(true);
    expect(listPayload.data.messages.some((m) => m.id === messageId)).toBe(true);
    const createdMessage = listPayload.data.messages.find((m) => m.id === messageId);
    expect(createdMessage?.goalContext?.userId).toBe('client-abc');
    expect(createdMessage?.richPayload?.image?.url).toBe('https://example.com/share.jpg');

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

  it('routes proactive message and status APIs to the clawti PG engine when PG scope is provided', async () => {
    const clawtiListProactiveMessages = vi.fn().mockResolvedValue([
      {
        id: 'pg-msg-1',
        characterId: 'char-a',
        content: 'PG proactive',
        createdAt: '2026-03-09T10:00:00.000Z',
        isRead: false,
        isMuted: false,
      },
    ]);
    const clawtiGetProactiveStatus = vi.fn().mockResolvedValue({
      isTyping: true,
      lastMessageTime: '2026-03-09T10:00:00.000Z',
      unreadCount: 1,
    });
    const clawtiMarkProactiveMessageRead = vi.fn().mockResolvedValue(true);
    const clawtiMuteProactiveMessage = vi.fn().mockResolvedValue(true);
    const clawtiEnqueueProactiveMessage = vi.fn().mockResolvedValue({
      id: 'pg-msg-2',
      characterId: 'char-a',
      content: 'PG queued proactive',
      createdAt: '2026-03-09T10:05:00.000Z',
      isRead: false,
      isMuted: false,
      goalContext: {
        userId: 'user-a',
        source: 'mission',
        primaryGoalId: 'user_delight',
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        listProactiveMessages: clawtiListProactiveMessages,
        getProactiveStatus: clawtiGetProactiveStatus,
        markProactiveMessageRead: clawtiMarkProactiveMessageRead,
        muteProactiveMessage: clawtiMuteProactiveMessage,
        enqueueProactiveMessage: clawtiEnqueueProactiveMessage,
      } as any,
    });

    const listRes = await app.request(
      'http://local/api/v1/proactive/messages?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2&unread=true&limit=5',
    );
    const statusRes = await app.request(
      'http://local/api/v1/proactive/status?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const createRes = await app.request('http://local/api/v1/proactive/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        content: 'PG queued proactive',
        goalContext: {
          userId: 'user-a',
          source: 'mission',
          primaryGoalId: 'user_delight',
        },
      }),
    });
    const readRes = await app.request('http://local/api/v1/proactive/messages/pg-msg-1/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });
    const muteRes = await app.request('http://local/api/v1/proactive/messages/pg-msg-1/mute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });

    const listPayload = await listRes.json() as Envelope<{
      messages: Array<{ id: string }>;
      total: number;
    }>;
    const statusPayload = await statusRes.json() as Envelope<{
      isTyping: boolean;
      unreadCount: number;
    }>;
    const createPayload = await createRes.json() as Envelope<{
      id: string;
      goalContext?: { userId?: string };
    }>;
    const readPayload = await readRes.json() as Envelope<Record<string, never>>;
    const mutePayload = await muteRes.json() as Envelope<Record<string, never>>;

    expect(listRes.status).toBe(200);
    expect(listPayload.ok).toBe(true);
    expect(listPayload.data.messages[0]?.id).toBe('pg-msg-1');
    expect(listPayload.data.total).toBe(1);
    expect(clawtiListProactiveMessages).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      unread_only: true,
      limit: 5,
    });

    expect(statusRes.status).toBe(200);
    expect(statusPayload.ok).toBe(true);
    expect(statusPayload.data.isTyping).toBe(true);
    expect(statusPayload.data.unreadCount).toBe(1);
    expect(clawtiGetProactiveStatus).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    expect(createRes.status).toBe(201);
    expect(createPayload.ok).toBe(true);
    expect(createPayload.data.id).toBe('pg-msg-2');
    expect(createPayload.data.goalContext?.userId).toBe('user-a');
    expect(clawtiEnqueueProactiveMessage).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      message: expect.objectContaining({
        characterId: 'char-a',
        content: 'PG queued proactive',
      }),
    });

    expect(readRes.status).toBe(200);
    expect(readPayload.ok).toBe(true);
    expect(clawtiMarkProactiveMessageRead).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      id: 'pg-msg-1',
    });

    expect(muteRes.status).toBe(200);
    expect(mutePayload.ok).toBe(true);
    expect(clawtiMuteProactiveMessage).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      id: 'pg-msg-1',
    });
  });

  it('routes proactive check generation to the clawti PG engine when PG scope is provided', async () => {
    const clawtiRunProactiveCheck = vi.fn().mockResolvedValue({
      status: 'generated',
      evaluation: {
        status: 'ok',
        winner: {
          type: 'idle',
          fired: true,
          confidence: 0.88,
          reason: 'idle gap=8h',
          suggestedAction: 'message',
        },
      },
      message: {
        id: 'pg-msg-3',
        characterId: 'char-a',
        content: 'Just thought of you.',
        createdAt: '2026-03-11T08:00:00.000Z',
        isRead: false,
        isMuted: false,
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        runProactiveCheck: clawtiRunProactiveCheck,
      } as any,
    });

    const res = await app.request('http://local/api/v1/proactive/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        response_locale: 'zh-CN',
        bootstrap_mode: 'guest_light',
      }),
    });
    const payload = await res.json() as Envelope<{
      status: string;
      message?: { id: string; content: string };
      evaluation?: {
        winner?: { type?: string; fired?: boolean };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('generated');
    expect(payload.data.message?.id).toBe('pg-msg-3');
    expect(payload.data.evaluation?.winner?.type).toBe('idle');
    expect(clawtiRunProactiveCheck).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      character_id: 'char-a',
      request: expect.objectContaining({
        response_locale: 'zh',
        bootstrap_mode: 'guest_light',
      }),
    });
  });

  it('allows proactive checks for public active characters even when the caller is not the owner', async () => {
    clawtiQueryOneMock.mockImplementation(async (query: string) => {
      if (query.includes('is_public = true')) {
        return { workspace_key: 'ws-public' };
      }
      return null;
    });

    const clawtiRunProactiveCheck = vi.fn().mockResolvedValue({
      status: 'skipped',
      reason: 'No proactive trigger fired',
      settings: {
        enabled: true,
        expressiveness: 50,
        minExpressiveness: 50,
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        runProactiveCheck: clawtiRunProactiveCheck,
      } as any,
    });

    const res = await app.request('http://local/api/v1/proactive/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-public',
        character_id: 'public-char',
        user_id: 'guest-user',
        product: 'soulvai2',
        response_locale: 'en',
      }),
    });
    const payload = await res.json() as Envelope<{ status: string }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe('skipped');
    expect(clawtiRunProactiveCheck).toHaveBeenCalledWith({
      workspace_key: 'ws-public',
      user_id: 'guest-user',
      character_id: 'public-char',
      request: expect.objectContaining({
        response_locale: 'en',
      }),
    });
  });

  it('routes proactive policy and evaluation APIs to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetProactivePolicyInfo = vi.fn().mockResolvedValue({
      path: 'pg://clawti.alan_proactive_policy/ws-1',
      file_exists: true,
      policy: {
        template_id: 'companion_default',
        cooldown_hours_by_type: { emotion: 4, idle: 8, night_checkin: 12, commitment_due: 2 },
        quiet_hours: {
          enabled: true,
          start_hour: 23,
          end_hour: 7,
          urgent_confidence: 0.92,
          allow_types: ['commitment_due'],
        },
      },
    });
    const clawtiUpdateProactivePolicy = vi.fn().mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: { emotion: 3, idle: 8, night_checkin: 12, commitment_due: 2 },
      quiet_hours: {
        enabled: false,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
    });
    const clawtiResetProactivePolicy = vi.fn().mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: { emotion: 4, idle: 8, night_checkin: 12, commitment_due: 2 },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
    });
    const clawtiApplyTemplate = vi.fn().mockResolvedValue({
      template_id: 'quiet_mode',
      cooldown_hours_by_type: { emotion: 6, idle: 12, night_checkin: 18, commitment_due: 4 },
      quiet_hours: {
        enabled: true,
        start_hour: 22,
        end_hour: 8,
        urgent_confidence: 0.97,
        allow_types: ['commitment_due'],
      },
    });
    const clawtiGetProactivePolicyAudit = vi.fn().mockResolvedValue([
      { template_id: 'quiet_mode', actor: 'ops', reason: 'qa-check' },
    ]);
    const clawtiEvaluateProactiveNow = vi.fn().mockResolvedValue({
      winner: { type: 'emotion', confidence: 0.82 },
      candidates: [{ type: 'emotion', confidence: 0.82 }],
      suppression_summary: { total_suppressed: 0 },
      goal_context: { user_id: 'user-a' },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getProactivePolicyInfo: clawtiGetProactivePolicyInfo,
        listProactivePolicyTemplates: () => [{ id: 'quiet_mode' }],
        updateProactivePolicy: clawtiUpdateProactivePolicy,
        resetProactivePolicy: clawtiResetProactivePolicy,
        applyProactivePolicyTemplate: clawtiApplyTemplate,
        getProactivePolicyAudit: clawtiGetProactivePolicyAudit,
        evaluateProactiveNow: clawtiEvaluateProactiveNow,
      } as any,
    });

    const getRes = await app.request(
      'http://local/api/v1/proactive/policy?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const setRes = await app.request('http://local/api/v1/proactive/policy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        quiet_hours: { enabled: false },
        actor: 'ops',
        reason: 'qa-check',
      }),
    });
    const resetRes = await app.request('http://local/api/v1/proactive/policy/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });
    const templatesRes = await app.request(
      'http://local/api/v1/proactive/policy/templates?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const applyRes = await app.request('http://local/api/v1/proactive/policy/templates/quiet_mode/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        actor: 'ops',
        reason: 'qa-check',
      }),
    });
    const auditRes = await app.request(
      'http://local/api/v1/proactive/policy/audit?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2&limit=5',
    );
    const evalRes = await app.request('http://local/api/v1/proactive/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        local_hour: 2,
        hours_since_last_interaction: 4,
      }),
    });

    expect(getRes.status).toBe(200);
    expect((await getRes.json() as Envelope<{ policy: { quiet_hours: { enabled: boolean } } }>).data.policy.quiet_hours.enabled).toBe(true);
    expect(clawtiGetProactivePolicyInfo).toHaveBeenCalledWith({ workspace_key: 'ws-1' });

    expect(setRes.status).toBe(200);
    expect((await setRes.json() as Envelope<{ policy: { quiet_hours: { enabled: boolean } } }>).data.policy.quiet_hours.enabled).toBe(false);
    expect(clawtiUpdateProactivePolicy).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      patch: { cooldown_hours_by_type: undefined, quiet_hours: { enabled: false } },
      actor: 'ops',
      reason: 'qa-check',
    });

    expect(resetRes.status).toBe(200);
    expect((await resetRes.json() as Envelope<{ policy: { quiet_hours: { enabled: boolean } } }>).data.policy.quiet_hours.enabled).toBe(true);
    expect(clawtiResetProactivePolicy).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      actor: undefined,
      reason: undefined,
    });

    expect(templatesRes.status).toBe(200);
    expect((await templatesRes.json() as Envelope<{ templates: Array<{ id: string }> }>).data.templates[0]?.id).toBe('quiet_mode');

    expect(applyRes.status).toBe(200);
    expect((await applyRes.json() as Envelope<{ template_id: string }>).data.template_id).toBe('quiet_mode');
    expect(clawtiApplyTemplate).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      template_id: 'quiet_mode',
      actor: 'ops',
      reason: 'qa-check',
    });

    expect(auditRes.status).toBe(200);
    expect((await auditRes.json() as Envelope<{ entries: Array<{ actor: string }> }>).data.entries[0]?.actor).toBe('ops');
    expect(clawtiGetProactivePolicyAudit).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      limit: 5,
    });

    expect(evalRes.status).toBe(200);
    expect((await evalRes.json() as Envelope<{ goal_context: { user_id: string } }>).data.goal_context.user_id).toBe('user-a');
    expect(clawtiEvaluateProactiveNow).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      request: expect.objectContaining({
        local_hour: 2,
        hours_since_last_interaction: 4,
      }),
    });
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

  it('routes memory snapshot and persist stats to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetStructuredMemorySnapshot = vi.fn().mockResolvedValue({
      facts: [{ key: 'user.name', value: '小林' }],
      episodes: [{ summary: '今天很开心。' }],
      affective: [{ emotion: 'joy', summary: '开心' }],
      commitments: [{ id: 1, content: '喝水', status: 'open' }],
    });
    const clawtiGetStructuredMemoryPersistStats = vi.fn().mockResolvedValue({
      flushAttempts: 3,
      flushSuccesses: 3,
      flushRuns: 3,
      noOpSkips: 0,
      flushErrors: 0,
      lastErrorAt: null,
      lastErrorMessage: null,
      factsUpserts: 1,
      factsDeletes: 0,
      episodesUpserts: 1,
      episodesDeletes: 0,
      affectiveUpserts: 1,
      affectiveDeletes: 0,
      commitmentsUpserts: 1,
      commitmentsDeletes: 0,
    });
    const clawtiResetStructuredMemoryPersistStats = vi.fn().mockResolvedValue({
      flushAttempts: 0,
      flushSuccesses: 0,
      flushRuns: 0,
      noOpSkips: 0,
      flushErrors: 0,
      lastErrorAt: null,
      lastErrorMessage: null,
      factsUpserts: 0,
      factsDeletes: 0,
      episodesUpserts: 0,
      episodesDeletes: 0,
      affectiveUpserts: 0,
      affectiveDeletes: 0,
      commitmentsUpserts: 0,
      commitmentsDeletes: 0,
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getStructuredMemorySnapshot: clawtiGetStructuredMemorySnapshot,
        getStructuredMemoryPersistStats: clawtiGetStructuredMemoryPersistStats,
        resetStructuredMemoryPersistStats: clawtiResetStructuredMemoryPersistStats,
      } as any,
    });

    const snapshotRes = await app.request(
      'http://local/api/v1/memory/snapshot?workspace_key=ws-1&character_id=char-a&user_id=user-a&include_persist_stats=1&fact_limit=5',
    );
    const persistRes = await app.request(
      'http://local/api/v1/memory/persist-stats?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );
    const resetRes = await app.request('http://local/api/v1/memory/persist-stats/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
      }),
    });

    const snapshotPayload = await snapshotRes.json() as Envelope<{
      facts: Array<{ key: string; value: string }>;
      persist_stats: { flushAttempts: number };
    }>;
    const persistPayload = await persistRes.json() as Envelope<{
      persist_stats: { flushAttempts: number };
    }>;
    const resetPayload = await resetRes.json() as Envelope<{
      reset: boolean;
      persist_stats: { flushAttempts: number };
    }>;

    expect(snapshotRes.status).toBe(200);
    expect(snapshotPayload.ok).toBe(true);
    expect(snapshotPayload.data.facts[0]?.key).toBe('user.name');
    expect(snapshotPayload.data.persist_stats.flushAttempts).toBe(3);

    expect(persistRes.status).toBe(200);
    expect(persistPayload.ok).toBe(true);
    expect(persistPayload.data.persist_stats.flushAttempts).toBe(3);

    expect(resetRes.status).toBe(200);
    expect(resetPayload.ok).toBe(true);
    expect(resetPayload.data.reset).toBe(true);
    expect(resetPayload.data.persist_stats.flushAttempts).toBe(0);

    expect(clawtiGetStructuredMemorySnapshot).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      fact_limit: 5,
      episode_limit: 4,
      affective_limit: 3,
      commitment_limit: 3,
      include_expired_facts: false,
      mark_episode_recalled: false,
      now_iso: undefined,
    });
  });

  it('routes commitments list and status updates to the clawti PG engine when PG scope is provided', async () => {
    const clawtiListCommitments = vi.fn().mockResolvedValue([
      { id: 1, content: '喝水', status: 'open' },
    ]);
    const clawtiSetCommitmentStatus = vi.fn().mockResolvedValue({
      id: 1,
      content: '喝水',
      status: 'done',
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        listCommitments: clawtiListCommitments,
        setCommitmentStatus: clawtiSetCommitmentStatus,
      } as any,
    });

    const listRes = await app.request(
      'http://local/api/v1/memory/commitments?workspace_key=ws-1&character_id=char-a&user_id=user-a&status=open&limit=5',
    );
    const updateRes = await app.request('http://local/api/v1/memory/commitments/1/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        status: 'done',
      }),
    });

    const listPayload = await listRes.json() as Envelope<{
      commitments: Array<{ id: number; status: string }>;
      total: number;
    }>;
    const updatePayload = await updateRes.json() as Envelope<{
      commitment: { id: number; status: string };
    }>;

    expect(listRes.status).toBe(200);
    expect(listPayload.ok).toBe(true);
    expect(listPayload.data.total).toBe(1);
    expect(listPayload.data.commitments[0]?.status).toBe('open');

    expect(updateRes.status).toBe(200);
    expect(updatePayload.ok).toBe(true);
    expect(updatePayload.data.commitment.status).toBe('done');

    expect(clawtiListCommitments).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      status: 'open',
      limit: 5,
    });
    expect(clawtiSetCommitmentStatus).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      id: 1,
      status: 'done',
      completed_at: undefined,
    });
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

  it('routes goal APIs to the clawti PG engine when PG scope is provided', async () => {
    const goalState = {
      active: {
        source: 'mission',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      mission: {
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      progress: {},
      audit_log: [],
      last_audit: { reason: 'mission_set' },
    };
    const clawtiGetGoalState = vi.fn().mockResolvedValue(goalState);
    const clawtiGetGoalAudit = vi.fn().mockResolvedValue([
      { reason: 'mission_set', user_id: 'user-a' },
    ]);
    const clawtiSetMissionGoals = vi.fn().mockResolvedValue(goalState);
    const clawtiClearMissionGoals = vi.fn().mockResolvedValue({
      ...goalState,
      active: { source: 'baseline', primary_goal_id: 'school_crush' },
      mission: undefined,
      last_audit: { reason: 'mission_cleared' },
    });
    const clawtiSwapMissionGoals = vi.fn().mockResolvedValue({
      swapped: true,
      state: {
        ...goalState,
        active: {
          source: 'mission',
          primary_goal_id: 'upsell_gift',
          secondary_goal_id: 'pet_bonding',
        },
      },
      transition: { reason: 'mission_swapped' },
    });
    const clawtiGetGoalConfig = vi.fn().mockResolvedValue({
      path: 'pg://clawti.alan_goal_config/ws-1',
      file_exists: true,
      config: {
        baseline: { primary_goal_id: 'school_crush' },
        goals: {
          school_crush: { id: 'school_crush', enabled: true },
        },
      },
    });
    const clawtiSaveGoalConfig = vi.fn().mockResolvedValue({
      path: 'pg://clawti.alan_goal_config/ws-1',
      file_exists: true,
      config: {
        baseline: { primary_goal_id: 'user_delight' },
        goals: {
          user_delight: { id: 'user_delight', enabled: true },
        },
      },
      warnings: ['normalized'],
    });
    const clawtiValidateGoalConfig = vi.fn().mockResolvedValue({
      config: {
        purchase_window_days: 7,
        baseline: { primary_goal_id: 'user_delight' },
        goals: {
          user_delight: { id: 'user_delight', enabled: true },
        },
      },
      warnings: ['normalized'],
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getGoalState: clawtiGetGoalState,
        getGoalAudit: clawtiGetGoalAudit,
        setMissionGoals: clawtiSetMissionGoals,
        clearMissionGoals: clawtiClearMissionGoals,
        swapMissionGoals: clawtiSwapMissionGoals,
        getGoalConfig: clawtiGetGoalConfig,
        saveGoalConfig: clawtiSaveGoalConfig,
        validateGoalConfig: clawtiValidateGoalConfig,
      } as any,
    });

    const stateRes = await app.request(
      'http://local/api/v1/goals/state?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const auditRes = await app.request(
      'http://local/api/v1/goals/audit?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2&reason=mission_set&limit=5',
    );
    const setRes = await app.request('http://local/api/v1/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    const swapRes = await app.request('http://local/api/v1/goals/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });
    const clearRes = await app.request('http://local/api/v1/goals/mission/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
      }),
    });
    const getConfigRes = await app.request(
      'http://local/api/v1/goals/config?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const setConfigRes = await app.request('http://local/api/v1/goals/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        config: {
          baseline: { primary_goal_id: 'user_delight' },
          goals: {
            user_delight: { id: 'user_delight', enabled: true },
          },
        },
      }),
    });
    const validateConfigRes = await app.request('http://local/api/v1/goals/config/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        config: {
          goals: {
            user_delight: { id: 'user_delight', enabled: true },
          },
        },
      }),
    });

    expect(stateRes.status).toBe(200);
    expect((await stateRes.json() as Envelope<{ active: { primary_goal_id: string } }>).data.active.primary_goal_id).toBe('pet_bonding');
    expect(clawtiGetGoalState).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    expect(auditRes.status).toBe(200);
    expect((await auditRes.json() as Envelope<{ count: number }>).data.count).toBe(1);
    expect(clawtiGetGoalAudit).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      query: { limit: 5, reason: 'mission_set' },
    });

    expect(setRes.status).toBe(200);
    expect((await setRes.json() as Envelope<{ active: { source: string } }>).data.active.source).toBe('mission');
    expect(clawtiSetMissionGoals).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      mission: {
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
    });

    expect(swapRes.status).toBe(200);
    expect((await swapRes.json() as Envelope<{ swapped: boolean }>).data.swapped).toBe(true);
    expect(clawtiSwapMissionGoals).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    expect(clearRes.status).toBe(200);
    expect((await clearRes.json() as Envelope<{ active: { source: string } }>).data.active.source).toBe('baseline');
    expect(clawtiClearMissionGoals).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    expect(getConfigRes.status).toBe(200);
    expect((await getConfigRes.json() as Envelope<{ file_exists: boolean }>).data.file_exists).toBe(true);
    expect(clawtiGetGoalConfig).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
    });

    expect(setConfigRes.status).toBe(200);
    expect((await setConfigRes.json() as Envelope<{ warnings: string[] }>).data.warnings[0]).toBe('normalized');
    expect(clawtiSaveGoalConfig).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      raw: {
        baseline: { primary_goal_id: 'user_delight' },
        goals: {
          user_delight: { id: 'user_delight', enabled: true },
        },
      },
    });

    expect(validateConfigRes.status).toBe(200);
    expect((await validateConfigRes.json() as Envelope<{ warnings: string[] }>).data.warnings[0]).toBe('normalized');
    expect(clawtiValidateGoalConfig).toHaveBeenCalledWith({
      raw: {
        goals: {
          user_delight: { id: 'user_delight', enabled: true },
        },
      },
    });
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
      kernel_entry?: import('../behavior/entry-guard.js').BehaviorKernelEntryAudit;
    }>;
    expect(simulateRes.status).toBe(200);
    expect(simulatePayload.ok).toBe(true);
    expect(simulatePayload.data.status).toBe('ok');
    expect(typeof simulatePayload.data.trace_id).toBe('string');
    expect(simulatePayload.data.kernel_entry?.run_kind).toBe('synthetic');
    expect(simulatePayload.data.kernel_entry?.debug_capability_level).toBe(2);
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
      run_kind?: string;
      debug_capability_level?: number;
      trace_version?: number;
      stage_envelope?: { stage?: string };
      event: { content: string };
      kernel_entry?: import('../behavior/entry-guard.js').BehaviorKernelEntryAudit;
    }>;
    expect(detailRes.status).toBe(200);
    expect(detailPayload.ok).toBe(true);
    expect(detailPayload.data.trace_id).toBe(traceId);
    expect(detailPayload.data.run_kind).toBe('synthetic');
    expect(detailPayload.data.debug_capability_level).toBe(2);
    expect(detailPayload.data.trace_version).toBe(2);
    expect(detailPayload.data.stage_envelope?.stage).toBe('full');
    expect(detailPayload.data.event.content).toBe('trace test message');
    expect(detailPayload.data.kernel_entry).toBeDefined();
    expect(detailPayload.data.kernel_entry?.run_kind).toBe('synthetic');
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

  it('returns isolated S1 stage debug output via api-v1 debug route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);
      if (url.host !== 'localhost:19991') {
        throw new TypeError('fetch failed');
      }
      return new Response(JSON.stringify(url.pathname === '/v1/messages'
        ? {
            content: [{
              type: 'tool_use',
              name: 'process_event',
              input: {
                event_classification: { type: 'neutral_reply', importance: 0.6 },
                emotional_interpretation: { joy: 0.1, trust: 0.1 },
                cognitive_projection: 'gentle reconnection',
                wi_expansion: [],
                impulse_narrative: 'steady',
                memory_consolidation: { should_save: false, summary: '' },
              },
            }],
          }
        : {
            choices: [{
              message: {
                tool_calls: [{
                  function: {
                    name: 'process_event',
                    arguments: JSON.stringify({
                      event_classification: { type: 'neutral_reply', importance: 0.6 },
                      emotional_interpretation: { joy: 0.1, trust: 0.1 },
                      cognitive_projection: 'gentle reconnection',
                      wi_expansion: [],
                      impulse_narrative: 'steady',
                      memory_consolidation: { should_save: false, summary: '' },
                    }),
                  },
                }],
              },
            }],
          }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/s1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hello debug s1',
        trigger: 'user_message',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        interpretation: { event_interpretation: { primary_meaning: string } };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t3_s1_output?: unknown;
          t4_planner_output?: unknown;
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('s1');
    expect(payload.data.business_output.interpretation.event_interpretation.primary_meaning).toBe('gentle reconnection');
    expect(payload.data.debug.run_kind).toBe('synthetic');
    expect(payload.data.debug.debug_capability_level).toBe(2);
    expect(payload.data.debug.stage_envelope.stage).toBe('s1');
    expect(payload.data.debug.stage_envelope.t3_s1_output).toBeDefined();
    expect(payload.data.debug.stage_envelope.t4_planner_output).toBeUndefined();
  });

  it('returns isolated planner stage debug output via api-v1 debug route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        trigger: 'user_message',
        system1_output: makeDebugSystem1Output(),
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        rule_id: string;
        plan: { speech_act_blueprint: { act_type: string } };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t4_planner_output?: unknown;
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('planner');
    expect(typeof payload.data.business_output.rule_id).toBe('string');
    expect(payload.data.business_output.plan.speech_act_blueprint.act_type).toBeTruthy();
    expect(payload.data.debug.run_kind).toBe('synthetic');
    expect(payload.data.debug.debug_capability_level).toBe(2);
    expect(payload.data.debug.stage_envelope.stage).toBe('planner');
    expect(payload.data.debug.stage_envelope.t4_planner_output).toBeDefined();
  });

  it('accepts override_s1_output on the planner debug route without requiring system1_output', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');

    const overrideS1 = makeDebugSystem1Output();
    overrideS1.cognitive_projection = 'override-led interpretation';
    overrideS1.emotional_interpretation = { trust: 0.9 };

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        trigger: 'user_message',
        override_s1_output: overrideS1,
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        interpretation: { event_interpretation: { primary_meaning: string } };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t3_s1_output?: { source?: string; raw?: { cognitive_projection?: string } };
          t4_planner_output?: { plan?: { speech_act_blueprint?: { act_type?: string } } };
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('planner');
    expect(payload.data.business_output.interpretation.event_interpretation.primary_meaning).toBe('override-led interpretation');
    expect(payload.data.debug.run_kind).toBe('overridden');
    expect(payload.data.debug.debug_capability_level).toBeGreaterThanOrEqual(1);
    expect(payload.data.debug.stage_envelope.stage).toBe('planner');
    expect(payload.data.debug.stage_envelope.t3_s1_output?.source).toBe('override_s1_output');
    expect(payload.data.debug.stage_envelope.t3_s1_output?.raw?.cognitive_projection).toBe('override-led interpretation');
    expect(payload.data.debug.stage_envelope.t4_planner_output?.plan?.speech_act_blueprint?.act_type).toBeTruthy();
  });

  it('returns isolated S2 stage debug output via api-v1 debug route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/s2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        plan: makeDebugPlan(),
        situation_summary: 'Debug stage execution.',
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        result: { attempted: boolean };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t6_s2_execution?: unknown;
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('s2');
    expect(payload.data.business_output.result.attempted).toBe(true);
    expect(payload.data.debug.run_kind).toBe('synthetic');
    expect(payload.data.debug.debug_capability_level).toBe(2);
    expect(payload.data.debug.stage_envelope.stage).toBe('s2');
    expect(payload.data.debug.stage_envelope.t6_s2_execution).toBeDefined();
  });

  it('returns structured optional execution context, retelling context, and cognitive modifier audit via the S2 debug route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['I wanted to bring back a small thing I noticed.'])));

    const plan = makeDebugPlan();
    plan.speech_act_blueprint.act_type = 'retelling_update';
    plan.content_strategy.core_message = 'lightly_share_a_recent_public_life_result';
    plan.content_strategy.emotional_tone = 'warm_reflective';
    plan.tool_orchestration_blueprint = {
      tool_needed: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      blocking: false,
    };
    plan.media_payload_blueprint = {
      enabled: true,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'share_memory',
      caption_required: true,
    };
    plan.outing_offer_blueprint = {
      enabled: true,
      offer_type: 'public_dispatch',
      dispatch_intent: 'gentle_public_presence',
      intent_summary: 'Bring back a small public-life update.',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      user_visible_pitch: 'I might wander a little and bring it back to you.',
      shadow_ref: 'shadow:alan',
      public_identity_handle: null,
    };
    plan.cognitive_modifier_proposals = [
      { tag: 'honeymoon_phase', intensity: 62, ttl_hours: 24, rationale: 'recent warmth spike' },
      { tag: '', intensity: 40, ttl_hours: 12, rationale: 'invalid should reject' },
    ];

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/s2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        plan,
        situation_summary: 'Debug stage execution.',
        retelling_context: {
          anchor_kind: 'social_echo_return',
          anchor_summary: 'Wanted to bring back a public-life echo.',
          retelling_pressure: 'medium',
          relationship_rendering: 'warm_reflective',
          fact_stability_rule: 'Preserve hard public event anchors.',
        },
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        optional_execution_context: {
          tool_result_context: { tool_family: string } | null;
          media_execution_context: { status: string };
          outing_execution_context: { status: string; candidate_hubs: string[] };
        };
        retelling_context: { anchor_kind: string; relationship_rendering: string } | null;
        cognitive_modifier_audit: { proposed_count: number; accepted_count: number; accepted_tags: string[]; rejected: Array<{ tag: string }> };
      };
      debug: {
        stage_envelope: {
          stage: string;
          t4_planner_output?: { cognitive_modifier_audit?: { proposed_count: number } };
          t6_s2_execution?: {
            optional_execution_context?: { tool_result_context: { tool_family: string } | null };
            retelling_context?: { anchor_kind: string } | null;
          };
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.business_output.optional_execution_context.tool_result_context?.tool_family).toBe('calendar');
    expect(payload.data.business_output.optional_execution_context.media_execution_context.status).toBe('planned_only');
    expect(payload.data.business_output.optional_execution_context.outing_execution_context.candidate_hubs).toEqual(['the_midnight_convenience_store']);
    expect(payload.data.business_output.retelling_context?.anchor_kind).toBe('social_echo_return');
    expect(payload.data.business_output.retelling_context?.relationship_rendering).toBe('warm_reflective');
    expect(payload.data.business_output.cognitive_modifier_audit.proposed_count).toBe(2);
    expect(payload.data.business_output.cognitive_modifier_audit.accepted_count).toBe(1);
    expect(payload.data.business_output.cognitive_modifier_audit.accepted_tags).toEqual(['honeymoon_phase']);
    expect(payload.data.debug.stage_envelope.stage).toBe('s2');
    expect(payload.data.debug.stage_envelope.t4_planner_output?.cognitive_modifier_audit?.proposed_count).toBe(2);
    expect(payload.data.debug.stage_envelope.t6_s2_execution?.optional_execution_context?.tool_result_context?.tool_family).toBe('calendar');
    expect(payload.data.debug.stage_envelope.t6_s2_execution?.retelling_context?.anchor_kind).toBe('social_echo_return');
  });

  it('accepts override_planner_output and override_tool_result_context on the S2 debug route without requiring plan', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['A routed override came through.'])));

    const overridePlan = makeDebugPlan();
    overridePlan.tool_orchestration_blueprint = {
      tool_needed: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: true,
      blocking: true,
    };

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/s2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        override_planner_output: overridePlan,
        override_tool_result_context: {
          tool_family: 'calendar',
          source: 'override',
          status: 'success',
          goal_alignment: 'schedule_reconnect',
          user_visible: true,
          result_summary: 'Calendar lookup already completed in debug override.',
          provenance_label: 'manual-debug',
          broker_id: 'dbg-calendar-1',
          failure_node: null,
          failure_summary: null,
          requested_at: '2026-03-12T10:00:00.000Z',
          resolved_at: '2026-03-12T10:00:01.000Z',
        },
        situation_summary: 'Use the overridden planner output.',
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        result: { attempted: boolean };
        optional_execution_context: {
          tool_result_context: { source: string; status: string; broker_id: string | null } | null;
        };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t4_planner_output?: { source?: string; plan?: { tool_orchestration_blueprint?: { tool_family?: string | null } } };
          t6_s2_execution?: {
            optional_execution_context?: {
              tool_result_context: { source: string; status: string; broker_id: string | null } | null;
            };
          };
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('s2');
    expect(payload.data.business_output.result.attempted).toBe(true);
    expect(payload.data.business_output.optional_execution_context.tool_result_context).toMatchObject({
      source: 'override',
      status: 'success',
      broker_id: 'dbg-calendar-1',
    });
    expect(payload.data.debug.run_kind).toBe('overridden');
    expect(payload.data.debug.debug_capability_level).toBeGreaterThanOrEqual(1);
    expect(payload.data.debug.stage_envelope.stage).toBe('s2');
    expect(payload.data.debug.stage_envelope.t4_planner_output?.source).toBe('override_planner_output');
    expect(payload.data.debug.stage_envelope.t4_planner_output?.plan?.tool_orchestration_blueprint?.tool_family).toBe('calendar');
    expect(payload.data.debug.stage_envelope.t6_s2_execution?.optional_execution_context?.tool_result_context).toMatchObject({
      source: 'override',
      status: 'success',
      broker_id: 'dbg-calendar-1',
    });
  });

  it('runs state override debug without persisting the override', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));

    const before = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/state-override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        trigger_event: {
          trigger: 'user_message',
          content: 'hello debug override',
          timestamp: '2026-03-12T10:00:00.000Z',
        },
        state_override: {
          relationship_profile: {
            rupture_load: 88,
          },
        },
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        final: { reply: string | null };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t0_state?: { relationship_profile?: { rupture_load?: number } };
          t7_delivery?: { delivery_mode?: string | null };
        };
      };
    }>;

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('full');
    expect(payload.data.business_output.final.reply).toBeTruthy();
    expect(payload.data.debug.run_kind).toBe('injected');
    expect(payload.data.debug.debug_capability_level).toBe(2);
    expect(payload.data.debug.stage_envelope.stage).toBe('full');
    expect(payload.data.debug.stage_envelope.t0_state?.relationship_profile?.rupture_load).toBe(88);
    expect(typeof payload.data.debug.stage_envelope.t7_delivery?.delivery_mode === 'string' || payload.data.debug.stage_envelope.t7_delivery?.delivery_mode === null).toBe(true);
    expect(before.relationship_profile.rupture_load).not.toBe(88);
    expect(after.relationship_profile.rupture_load).toBe(before.relationship_profile.rupture_load);
  });

  it('runs replay debug against a provided state snapshot without persisting anything', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));

    const before = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    const stateSnapshot = makeDebugState();
    stateSnapshot.temporal_context.turn_count = 42;
    stateSnapshot.relationship_profile.rupture_load = 17;

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_id: 'debug-char',
        state_snapshot: stateSnapshot,
        trigger_event: {
          trigger: 'user_message',
          content: 'hello debug replay',
          timestamp: '2026-03-12T10:05:00.000Z',
        },
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        interpretation: { event_interpretation: { primary_meaning: string } };
        planner: { rule_id: string; plan: { speech_act_blueprint: { act_type: string } } };
        s2: { attempted: boolean; eligible: boolean };
        delivery: { delivery_mode: string | null };
        final: { reply: string | null };
      };
      debug: {
        run_kind: string;
        debug_capability_level: number;
        stage_envelope: {
          stage: string;
          t0_state?: { temporal_context?: { turn_count?: number } };
          t3_s1_output?: unknown;
          t4_planner_output?: unknown;
          t6_s2_execution?: unknown;
          t7_delivery?: unknown;
        };
      };
    }>;

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('full');
    expect(payload.data.business_output.interpretation.event_interpretation.primary_meaning).toBeTruthy();
    expect(typeof payload.data.business_output.planner.rule_id).toBe('string');
    expect(payload.data.business_output.planner.plan.speech_act_blueprint.act_type).toBeTruthy();
    expect(payload.data.business_output.s2.attempted).toBe(true);
    expect(typeof payload.data.business_output.delivery.delivery_mode === 'string' || payload.data.business_output.delivery.delivery_mode === null).toBe(true);
    expect(payload.data.business_output.final.reply).toBeTruthy();
    expect(payload.data.debug.run_kind).toBe('replay');
    expect(payload.data.debug.debug_capability_level).toBe(2);
    expect(payload.data.debug.stage_envelope.stage).toBe('full');
    expect(payload.data.debug.stage_envelope.t0_state?.temporal_context?.turn_count).toBe(42);
    expect(payload.data.debug.stage_envelope.t3_s1_output).toBeDefined();
    expect(payload.data.debug.stage_envelope.t4_planner_output).toBeDefined();
    expect(payload.data.debug.stage_envelope.t6_s2_execution).toBeDefined();
    expect(payload.data.debug.stage_envelope.t7_delivery).toBeDefined();
    expect(after.temporal_context.turn_count).toBe(before.temporal_context.turn_count);
    expect(after.relationship_profile.rupture_load).toBe(before.relationship_profile.rupture_load);
  });

  it('replays the S1 stage from explicit inputs via the stage replay route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', async (input: Request | URL | string, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);
      if (url.host !== 'localhost:19991') {
        throw new TypeError('fetch failed');
      }
      return new Response(JSON.stringify({
        content: [{
          type: 'tool_use',
          name: 'process_event',
          input: {
            event_classification: { type: 'neutral_reply', importance: 0.4 },
            emotional_interpretation: { trust: 0.4 },
            cognitive_projection: 'replayed s1 meaning',
            wi_expansion: [],
            impulse_narrative: 'steady',
            memory_consolidation: { should_save: false, summary: '' },
          },
        }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/replay/s1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hello replay s1',
        trigger: 'user_message',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        interpretation: { event_interpretation: { primary_meaning: string } };
      };
      debug: {
        run_kind: string;
        stage_envelope: {
          stage: string;
          replay_source?: string;
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('s1');
    expect(payload.data.business_output.interpretation.event_interpretation.primary_meaning).toBe('replayed s1 meaning');
    expect(payload.data.debug.run_kind).toBe('replay');
    expect(payload.data.debug.stage_envelope.stage).toBe('s1');
    expect(payload.data.debug.stage_envelope.replay_source).toBe('explicit_inputs');
  });

  it('replays the planner stage from a trace_id with override substitution', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    engine.traceWriter.write(makeReplayableTraceRecord('trace-replay-planner'));

    const overrideS1 = makeDebugSystem1Output();
    overrideS1.cognitive_projection = 'trace replay override';

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/replay/planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trace_id: 'trace-replay-planner',
        override_s1_output: overrideS1,
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        interpretation: { event_interpretation: { primary_meaning: string } };
      };
      debug: {
        run_kind: string;
        stage_envelope: {
          stage: string;
          replay_source?: string;
          t3_s1_output?: { source?: string; raw?: { cognitive_projection?: string } };
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('planner');
    expect(payload.data.business_output.interpretation.event_interpretation.primary_meaning).toBe('trace replay override');
    expect(payload.data.debug.run_kind).toBe('replay');
    expect(payload.data.debug.stage_envelope.stage).toBe('planner');
    expect(payload.data.debug.stage_envelope.replay_source).toBe('trace_id');
    expect(payload.data.debug.stage_envelope.t3_s1_output?.source).toBe('override_s1_output');
    expect(payload.data.debug.stage_envelope.t3_s1_output?.raw?.cognitive_projection).toBe('trace replay override');
  });

  it('replays the S2 stage from explicit inputs via the stage replay route', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['Replay S2 reply.'])));

    const app = createApiV1TestApp(engine);
    const res = await app.request('http://local/api/v1/debug/replay/s2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state: makeDebugState(),
        plan: makeDebugPlan(),
        situation_summary: 'Replay S2 execution.',
      }),
    });
    const payload = await res.json() as Envelope<{
      stage: string;
      business_output: {
        result: { attempted: boolean };
      };
      debug: {
        run_kind: string;
        stage_envelope: {
          stage: string;
          replay_source?: string;
          t6_s2_execution?: unknown;
        };
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.stage).toBe('s2');
    expect(payload.data.business_output.result.attempted).toBe(true);
    expect(payload.data.debug.run_kind).toBe('replay');
    expect(payload.data.debug.stage_envelope.stage).toBe('s2');
    expect(payload.data.debug.stage_envelope.replay_source).toBe('explicit_inputs');
    expect(payload.data.debug.stage_envelope.t6_s2_execution).toBeDefined();
  });

  it('gates state override and replay debug routes by debug capability level', async () => {
    const debugOffEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: ({ debug_mode: false } as any),
    });

    try {
      const app = createApiV1TestApp(debugOffEngine);
      const stateOverrideRes = await app.request('http://local/api/v1/debug/state-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
          trigger_event: {
            trigger: 'user_message',
            content: 'hello debug override',
          },
          state_override: {
            relationship_profile: { rupture_load: 88 },
          },
        }),
      });
      const replayRes = await app.request('http://local/api/v1/debug/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: 'debug-char',
          state_snapshot: makeDebugState(),
          trigger_event: {
            trigger: 'user_message',
            content: 'hello debug replay',
          },
        }),
      });

      expect(stateOverrideRes.status).toBe(404);
      expect(replayRes.status).toBe(404);
    } finally {
      debugOffEngine.destroy();
    }
  });

  it('allows replay at capability level 1 but blocks state injection and override surfaces', async () => {
    fs.writeFileSync(path.join(tmpDir, 'IDENTITY.md'), '# Debug Character', 'utf-8');
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# Soul', 'utf-8');
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'internal', 'card-data.json'), JSON.stringify({
      character_name: 'Debug Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2), 'utf-8');
    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['Replay-level route still works.'])));

    const debugLevelOneEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: ({ debug_mode: 1 } as any),
    });

    try {
      const app = createApiV1TestApp(debugLevelOneEngine);

      const replayRes = await app.request('http://local/api/v1/debug/replay/s2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: makeDebugState(),
          plan: makeDebugPlan(),
          situation_summary: 'Capability level one replay.',
        }),
      });
      const replayPayload = await replayRes.json() as Envelope<{
        debug: { run_kind: string; debug_capability_level: number };
      }>;

      const overrideRes = await app.request('http://local/api/v1/debug/planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: makeDebugState(),
          trigger: 'user_message',
          override_s1_output: makeDebugSystem1Output(),
        }),
      });

      const stateOverrideRes = await app.request('http://local/api/v1/debug/state-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
          trigger_event: {
            trigger: 'user_message',
            content: 'hello capability gate',
          },
          state_override: {
            relationship_profile: {
              rupture_load: 99,
            },
          },
        }),
      });

      expect(replayRes.status).toBe(200);
      expect(replayPayload.ok).toBe(true);
      expect(replayPayload.data.debug.run_kind).toBe('replay');
      expect(replayPayload.data.debug.debug_capability_level).toBe(1);
      expect(overrideRes.status).toBe(404);
      expect(stateOverrideRes.status).toBe(404);
    } finally {
      debugLevelOneEngine.destroy();
    }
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

  it('routes testing reply-mode to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetReplyTestMode = vi.fn().mockResolvedValue({
      status: 'ok',
      mode: 'force_reply',
      canned_text: null,
      faults: {
        enabled: true,
        force_decision: 'reply',
        force_reply_text: null,
      },
    });
    const clawtiSetReplyTestMode = vi.fn().mockResolvedValue({
      status: 'ok',
      mode: 'force_canned',
      canned_text: 'pg canned reply',
      faults: {
        enabled: true,
        force_decision: 'reply',
        force_reply_text: 'pg canned reply',
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getReplyTestMode: clawtiGetReplyTestMode,
        setReplyTestMode: clawtiSetReplyTestMode,
      } as any,
    });

    const getRes = await app.request(
      'http://local/api/v1/testing/reply-mode?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const getPayload = await getRes.json() as Envelope<{
      mode: string;
      canned_text: string | null;
      faults: { enabled: boolean; force_decision: string | null };
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.mode).toBe('force_reply');
    expect(clawtiGetReplyTestMode).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    const setRes = await app.request('http://local/api/v1/testing/reply-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        mode: 'force_canned',
        canned_text: 'pg canned reply',
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      mode: string;
      canned_text: string | null;
      faults: { enabled: boolean; force_reply_text: string | null };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(setPayload.data.mode).toBe('force_canned');
    expect(setPayload.data.canned_text).toBe('pg canned reply');
    expect(clawtiSetReplyTestMode).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      mode: 'force_canned',
      canned_text: 'pg canned reply',
    });
  });

  it('routes fault injection management to the clawti PG engine when PG scope is provided', async () => {
    const clawtiGetFaultInjectionState = vi.fn().mockResolvedValue({
      enabled: false,
      force_s1_degraded: false,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 0,
      force_decision: null,
      force_reply_text: null,
    });
    const clawtiSetFaultInjectionState = vi.fn().mockResolvedValue({
      enabled: true,
      force_s1_degraded: true,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 2000,
      force_decision: null,
      force_reply_text: null,
    });
    const clawtiApplyFaultPreset = vi.fn().mockResolvedValue({
      enabled: true,
      force_s1_degraded: false,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 0,
      force_decision: 'reply',
      force_reply_text: '[FaultPreset] forced canned reply',
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getFaultInjectionState: clawtiGetFaultInjectionState,
        setFaultInjectionState: clawtiSetFaultInjectionState,
        applyFaultPreset: clawtiApplyFaultPreset,
      } as any,
    });

    const getRes = await app.request(
      'http://local/api/v1/debug/faults?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
    );
    const getPayload = await getRes.json() as Envelope<{
      enabled: boolean;
      extra_latency_ms: number;
    }>;
    expect(getRes.status).toBe(200);
    expect(getPayload.ok).toBe(true);
    expect(getPayload.data.enabled).toBe(false);
    expect(clawtiGetFaultInjectionState).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    const setRes = await app.request('http://local/api/v1/debug/faults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        character_id: 'char-a',
        user_id: 'user-a',
        product: 'soulvai2',
        enabled: true,
        force_s1_degraded: true,
        extra_latency_ms: 2000,
      }),
    });
    const setPayload = await setRes.json() as Envelope<{
      status: string;
      faults: { enabled: boolean; force_s1_degraded: boolean; extra_latency_ms: number };
    }>;
    expect(setRes.status).toBe(200);
    expect(setPayload.ok).toBe(true);
    expect(setPayload.data.faults.force_s1_degraded).toBe(true);
    expect(clawtiSetFaultInjectionState).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      reset: false,
      patch: {
        enabled: true,
        force_s1_degraded: true,
        force_s2_degraded: undefined,
        disable_wi: undefined,
        extra_latency_ms: 2000,
        force_decision: undefined,
        force_reply_text: undefined,
      },
    });

    const presetRes = await app.request(
      'http://local/api/v1/debug/faults/presets/canned-reply?workspace_key=ws-1&character_id=char-a&user_id=user-a&product=soulvai2',
      { method: 'POST' },
    );
    const presetPayload = await presetRes.json() as Envelope<{
      preset: { id: string };
      faults: { force_decision: string | null; force_reply_text: string | null };
    }>;
    expect(presetRes.status).toBe(200);
    expect(presetPayload.ok).toBe(true);
    expect(presetPayload.data.preset.id).toBe('canned-reply');
    expect(presetPayload.data.faults.force_reply_text).toContain('FaultPreset');
    expect(clawtiApplyFaultPreset).toHaveBeenCalledTimes(1);
    expect(clawtiApplyFaultPreset.mock.calls[0]?.[0]).toMatchObject({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      preset: { id: 'canned-reply' },
    });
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

  it('exports a PG-scoped debug bundle via api-v1 debug/export route', async () => {
    const clawtiListMetrics = vi.fn().mockResolvedValue([
      {
        timestamp: '2026-03-09T10:00:00.000Z',
        trigger: 'user_message',
        duration_ms: 111,
      },
    ]);
    const clawtiListTraces = vi.fn().mockResolvedValue([
      {
        trace_id: 'trace-pg-export',
        timestamp: '2026-03-09T10:00:00.000Z',
        event: { content: 'hello from pg export' },
      },
    ]);
    const clawtiGetGoalState = vi.fn().mockResolvedValue({
      active: {
        source: 'mission',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      mission: {
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      progress: {},
      audit_log: [],
      last_audit: { reason: 'mission_set' },
    });
    const clawtiGetGoalAudit = vi.fn().mockResolvedValue([
      { reason: 'mission_set', user_id: 'ignored-goal-user' },
    ]);
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getDebugStateSnapshot: vi.fn().mockResolvedValue({
          emotion: { current: { joy: 0.5 } },
          impulse: null,
          wi_total: 5,
          card: { character_name: 'PG Character' },
          preset: null,
          session: {
            session_id: 'conversation-1',
            last_message: '2026-03-09T10:00:00.000Z',
            message_count: 3,
          },
        }),
        listChatSessions: vi.fn().mockResolvedValue([
          {
            session_id: 'conversation-1',
            last_message: '2026-03-09T10:00:00.000Z',
            message_count: 3,
          },
        ]),
        getChatHistory: vi.fn().mockResolvedValue([
          {
            id: 0,
            session_id: 'conversation-1',
            role: 'user',
            content: 'hello from pg export',
            timestamp: '2026-03-09T09:59:00.000Z',
          },
        ]),
        listMetrics: clawtiListMetrics,
        listTraces: clawtiListTraces,
        getFaultInjectionState: vi.fn().mockResolvedValue({
          enabled: true,
          force_s1_degraded: false,
          force_s2_degraded: false,
          disable_wi: false,
          extra_latency_ms: 0,
          force_decision: 'reply',
          force_reply_text: '[FaultPreset] forced canned reply',
        }),
        getGoalState: clawtiGetGoalState,
        getGoalAudit: clawtiGetGoalAudit,
      } as any,
    });

    const res = await app.request(
      'http://local/api/v1/debug/export?workspace_key=ws-1&character_id=char-a&user_id=user-a&sessions_limit=1&messages_limit=1&goal_user_id=ignored-goal-user&goal_audit_reason=mission_set',
    );
    const payload = await res.json() as Envelope<{
      agent_id: string;
      state: { wi_total: number };
      manifests: { cards: { character_name: string } };
      sessions: Array<{ session_id: string }>;
      chat_messages: Array<{ content: string }>;
      metrics: Array<{ duration_ms: number }>;
      traces: Array<{ trace_id: string }>;
      fault_injection: { force_reply_text: string | null };
      goals: {
        availability: string;
        source: string;
        requested_user_id: string | null;
        requested_audit_reason: string | null;
        user_id: string | null;
        active: { primary_goal_id: string; secondary_goal_id?: string } | null;
        audit: Array<{ reason: string; user_id: string }>;
        audit_count: number;
      };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.agent_id).toBe('ws-1');
    expect(payload.data.state.wi_total).toBe(5);
    expect(payload.data.manifests.cards.character_name).toBe('PG Character');
    expect(payload.data.sessions[0]?.session_id).toBe('conversation-1');
    expect(payload.data.chat_messages[0]?.content).toBe('hello from pg export');
    expect(payload.data.metrics[0]?.duration_ms).toBe(111);
    expect(payload.data.traces[0]?.trace_id).toBe('trace-pg-export');
    expect(payload.data.fault_injection.force_reply_text).toContain('FaultPreset');
    expect(payload.data.goals.availability).toBe('pg_scope');
    expect(payload.data.goals.source).toBe('clawti_goal_runtime');
    expect(payload.data.goals.requested_user_id).toBe('ignored-goal-user');
    expect(payload.data.goals.requested_audit_reason).toBe('mission_set');
    expect(payload.data.goals.user_id).toBe('ignored-goal-user');
    expect(payload.data.goals.active?.primary_goal_id).toBe('pet_bonding');
    expect(payload.data.goals.audit[0]?.reason).toBe('mission_set');
    expect(payload.data.goals.audit_count).toBe(1);
    expect(clawtiListMetrics).toHaveBeenCalled();
    expect(clawtiListTraces).toHaveBeenCalled();
    expect(clawtiGetGoalState).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'ignored-goal-user',
    });
    expect(clawtiGetGoalAudit).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      user_id: 'ignored-goal-user',
      query: {
        limit: 20,
        reason: 'mission_set',
      },
    });
  });

  it('exports a PG-scoped debug bundle even when Alan debug_mode is disabled', async () => {
    const nonDebugEngine = createTestAlanEngine({
      workspacePath: tmpDir,
      config: { debug_mode: false },
    });

    try {
      const app = createApiV1TestApp(nonDebugEngine, undefined, {
        clawti: {
          getDebugStateSnapshot: vi.fn().mockResolvedValue({
            emotion: { current: { joy: 0.5 } },
            impulse: null,
            wi_total: 1,
            card: { character_name: 'PG Character' },
            preset: null,
            session: null,
          }),
          listChatSessions: vi.fn().mockResolvedValue([]),
          getChatHistory: vi.fn().mockResolvedValue([]),
          listMetrics: vi.fn().mockResolvedValue([]),
          listTraces: vi.fn().mockResolvedValue([]),
          getFaultInjectionState: vi.fn().mockResolvedValue({
            enabled: false,
            force_s1_degraded: false,
            force_s2_degraded: false,
            disable_wi: false,
            extra_latency_ms: 0,
            force_decision: null,
            force_reply_text: null,
          }),
          getGoalState: vi.fn().mockResolvedValue({
            active: {
              source: 'baseline',
              primary_goal_id: 'school_crush',
            },
            mission: undefined,
            progress: {},
            audit_log: [],
          }),
          getGoalAudit: vi.fn().mockResolvedValue([]),
        } as any,
      });

      const res = await app.request(
        'http://local/api/v1/debug/export?workspace_key=ws-1&character_id=char-a&user_id=user-a',
      );
      const payload = await res.json() as Envelope<{
        agent_id: string;
        debug_mode: boolean;
        goals: {
          availability: string;
        };
      }>;

      expect(res.status).toBe(200);
      expect(payload.ok).toBe(true);
      expect(payload.data.agent_id).toBe('ws-1');
      expect(payload.data.debug_mode).toBe(false);
      expect(payload.data.goals.availability).toBe('pg_scope');
    } finally {
      nonDebugEngine.destroy();
    }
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
        activation_readiness: { lifecycle_state: string; commissioning_state: string };
        artifacts: {
          import_recipe_version: string;
          compile_report: { blockers: string[] };
        };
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
    expect(typeof payload.data.bootstrap.activation_readiness.commissioning_state).toBe('string');
    expect(payload.data.bootstrap.artifacts.import_recipe_version).toBe('alan_control_plane_v1');
    expect(Array.isArray(payload.data.bootstrap.artifacts.compile_report.blockers)).toBe(true);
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
          activation_readiness: { lifecycle_state: string; commissioning_state: string };
          artifacts: {
            import_recipe_version: string;
            validation_profile: { runtime_domain_profile: string };
          };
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
      expect(typeof payload.data.bootstrap.activation_readiness.commissioning_state).toBe('string');
      expect(payload.data.bootstrap.artifacts.import_recipe_version).toBe('alan_control_plane_v1');
      expect(payload.data.bootstrap.artifacts.validation_profile.runtime_domain_profile).toBe('creator_adult');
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

  it('routes runtime control-plane debug to the clawti PG engine when explicit PG scope is provided', async () => {
    const clawtiRuntimeDebug = vi.fn().mockResolvedValue({
      package_source: {
        source_id: 'pkg-runtime',
        package_class: 'creator_twin',
        runtime_domain_profile: 'creator_adult',
      },
      policy_resolution: {
        runtime_domain_profile: 'creator_adult',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: true,
        lifecycle_state: 'active',
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getBehaviorRuntimeControlPlaneDebug: clawtiRuntimeDebug,
      } as any,
    });

    const res = await app.request(
      'http://local/api/v1/debug/control-plane/runtime?workspace_key=ws-1&character_id=char-a&user_id=user-a&session_id=session-pg&domain_profile=creator_adult',
    );
    const payload = await res.json() as Envelope<{
      package_source: { package_class: string; runtime_domain_profile: string };
      policy_resolution: { relationship_seed: string; boundary_profile: string };
      activation_readiness: { lifecycle_state: string };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.package_source.package_class).toBe('creator_twin');
    expect(payload.data.package_source.runtime_domain_profile).toBe('creator_adult');
    expect(payload.data.policy_resolution.relationship_seed).toBe('safe_default');
    expect(payload.data.activation_readiness.lifecycle_state).toBe('active');
    expect(clawtiRuntimeDebug).toHaveBeenCalledTimes(1);
    expect(clawtiRuntimeDebug).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-pg',
      domain_profile: 'creator_adult',
    });
  });

  it('routes public-profile control-plane debug to the clawti PG engine when explicit PG scope is provided', async () => {
    const clawtiPublicProfileDebug = vi.fn().mockResolvedValue({
      package_source: {
        source_id: 'pkg-public',
        package_class: 'creator_twin',
        runtime_domain_profile: 'creator_adult',
        external_agent_identity: { handle: 'pg.handle' },
      },
      policy_resolution: {
        runtime_domain_profile: 'creator_adult',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: true,
        lifecycle_state: 'active',
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getPublicProfileControlPlaneDebug: clawtiPublicProfileDebug,
      } as any,
    });

    const res = await app.request(
      'http://local/api/v1/debug/control-plane/public-profile?workspace_key=ws-1&character_id=char-a&user_id=user-a',
    );
    const payload = await res.json() as Envelope<{
      package_source: {
        package_class: string;
        runtime_domain_profile: string;
        external_agent_identity?: { handle: string };
      };
      policy_resolution: { relationship_seed: string; boundary_profile: string };
      activation_readiness: { lifecycle_state: string };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.package_source.package_class).toBe('creator_twin');
    expect(payload.data.package_source.runtime_domain_profile).toBe('creator_adult');
    expect(payload.data.package_source.external_agent_identity?.handle).toBe('pg.handle');
    expect(payload.data.policy_resolution.relationship_seed).toBe('safe_default');
    expect(payload.data.activation_readiness.lifecycle_state).toBe('active');
    expect(clawtiPublicProfileDebug).toHaveBeenCalledTimes(1);
    expect(clawtiPublicProfileDebug).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      character_id: 'char-a',
    });
  });

  it('routes control-plane compare to the clawti PG engine when explicit PG scope is provided', async () => {
    const clawtiRuntimeDebug = vi.fn().mockResolvedValue({
      package_source: {
        source_id: 'pkg-runtime',
        package_class: 'standard_character',
        runtime_domain_profile: 'creator_adult',
      },
      policy_resolution: {
        runtime_domain_profile: 'creator_adult',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: false,
        lifecycle_state: 'runtime_only',
      },
    });
    const clawtiPublicProfileDebug = vi.fn().mockResolvedValue({
      package_source: {
        source_id: 'pkg-public',
        package_class: 'creator_twin',
        runtime_domain_profile: 'creator_adult',
      },
      policy_resolution: {
        runtime_domain_profile: 'creator_adult',
        relationship_seed: 'unknown',
        boundary_profile: 'review_required',
        warnings: [],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: true,
        lifecycle_state: 'active',
      },
    });
    const app = createApiV1TestApp(engine, undefined, {
      clawti: {
        getBehaviorRuntimeControlPlaneDebug: clawtiRuntimeDebug,
        getPublicProfileControlPlaneDebug: clawtiPublicProfileDebug,
      } as any,
    });

    const res = await app.request(
      'http://local/api/v1/debug/control-plane/compare?workspace_key=ws-1&character_id=char-a&user_id=user-a&session_id=session-pg&domain_profile=creator_adult',
    );
    const payload = await res.json() as Envelope<{
      runtime: { package_source: { package_class: string } };
      public_profile: { package_source: { package_class: string } };
      comparison: { matches: boolean; differences: string[] };
    }>;

    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.runtime.package_source.package_class).toBe('standard_character');
    expect(payload.data.public_profile.package_source.package_class).toBe('creator_twin');
    expect(payload.data.comparison.matches).toBe(false);
    expect(payload.data.comparison.differences).toEqual([
      'package_class mismatch',
      'relationship_seed mismatch',
      'boundary_profile mismatch',
    ]);
    expect(clawtiRuntimeDebug).toHaveBeenCalledTimes(1);
    expect(clawtiPublicProfileDebug).toHaveBeenCalledTimes(1);
    expect(clawtiRuntimeDebug).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-pg',
      domain_profile: 'creator_adult',
    });
    expect(clawtiPublicProfileDebug).toHaveBeenCalledWith({
      workspace_key: 'ws-1',
      character_id: 'char-a',
    });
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
    expect(payload.data.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));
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
      expect(payload.data.public_presence_summary).toEqual(expect.objectContaining({
        status: 'recent_activity',
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
        recent_public_activity: {
          activity_count: 2,
          latest_plaza_id: 'the_midnight_convenience_store',
          latest_outcome_level: 'social_echo_return',
        },
      }));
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
    expect(profilePayload.data.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));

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
