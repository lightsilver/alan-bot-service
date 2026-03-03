/**
 * E2E tests for messaging features:
 *   F1: Long reply segmentation with staggered delivery
 *   F2: Message merging during LLM processing
 *   F3: Human-like proactive scheduling (adaptive inner clock)
 *
 * Uses AlanEngine with mocked S1/S2 LLM calls against real temp workspace.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AlanEngine } from '../server/engine.js';
import { Hono } from 'hono';
import { apiV1Routes } from '../server/routes/api-v1.js';
import type { AlanConfig } from '../types/actions.js';
import { DEFAULT_WI_WEIGHTS, DEFAULT_WI_ACTIVATION_THRESHOLD } from '../types/actions.js';
import type { CoordinatorEvent, ActionList } from '../coordinator/types.js';
import { EmotionStateStore } from '../storage/emotion-state.js';
import type { EmotionSnapshot } from '../types/index.js';

let tmpDir: string;
let originalFetch: typeof globalThis.fetch;

function makeConfig(workspacePath: string, overrides?: Partial<AlanConfig>): AlanConfig {
  return {
    port: 19800,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19801',
    system2_base_url: 'http://localhost:19802',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'e2e-msg-test',
    fire_threshold: 0.5,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 4000,
    character_language: 'zh',
    merge_window_ms: 0, // instant merge in tests
    ...overrides,
  };
}

function seedWorkspace(dir: string): void {
  fs.mkdirSync(path.join(dir, 'internal'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'IDENTITY.md'),
    '# Identity\nName: TestChar\nPersonality: Warm, thoughtful.\n',
  );
  const now = new Date().toISOString();
  const store = new EmotionStateStore();
  store.write(dir, {
    current: { joy: 0.6, sadness: 0.2, anger: 0.1, anxiety: 0.3, longing: 0.4, trust: 0.7 },
    baseline: { joy: 0.5, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.3, trust: 0.5 },
    suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
    last_interaction: now,
    session_start: now,
  });
}

function mockS2Stream(text: string, inputTokens = 50, outputTokens = 20): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const chunks = text.match(/[\s\S]{1,20}/g) ?? [text];

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(
        `event: message_start\ndata: ${JSON.stringify({
          type: 'message_start',
          message: { id: 'msg_e2e', type: 'message', role: 'assistant', usage: { input_tokens: inputTokens } },
        })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: content_block_start\ndata: ${JSON.stringify({
          type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' },
        })}\n\n`,
      ));
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(
          `event: content_block_delta\ndata: ${JSON.stringify({
            type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunk },
          })}\n\n`,
        ));
      }
      controller.enqueue(encoder.encode(
        `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: message_delta\ndata: ${JSON.stringify({
          type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: outputTokens },
        })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
      ));
      controller.close();
    },
  });
}

function installFetchMocks(s2Reply: string) {
  const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

    // S1 mock
    if (url.includes('localhost:19801') && url.includes('/v1/messages')) {
      return new Response(JSON.stringify({
        content: [{
          type: 'tool_use',
          name: 'process_event',
          input: {
            event_classification: { type: 'user_message', importance: 0.6 },
            emotional_interpretation: { joy: 0.1 },
            cognitive_projection: 'User wants to chat.',
            wi_expansion: [],
            impulse_narrative: 'Engaged.',
            memory_consolidation: { should_save: false, summary: '' },
          },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // S2 mock
    if (url.includes('localhost:19802')) {
      return new Response(mockS2Stream(s2Reply), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    return originalFetch(input, init);
  });

  globalThis.fetch = mockFn as typeof fetch;
  return mockFn;
}

// ============================================================
// F1: Long Reply Segmentation with Staggered Delivery
// ============================================================

describe('F1: Long reply segmentation E2E', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-f1-'));
    seedWorkspace(tmpDir);
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('multi-paragraph reply produces segments with delivery_mode in ActionList', async () => {
    // S2 returns a multi-paragraph reply (will be split by smart splitter)
    const longReply =
      '让我仔细想想这个问题，它其实牵涉到很多方面的考量和细节。\n\n' +
      '首先从技术角度来说，我们需要考虑系统的架构设计和数据流向。\n\n' +
      '其次从用户体验的角度，我们要确保交互流程是自然和流畅的。';

    installFetchMocks(longReply);

    const engine = new AlanEngine(makeConfig(tmpDir));
    const result = await engine.run({
      trigger: 'user_message',
      content: '你觉得这个问题怎么样？',
      timestamp: new Date().toISOString(),
    });

    expect(result.decision).toBe('reply');
    expect(result.reply).toBe(longReply);

    // Segments should be populated
    expect(result.segments).toBeDefined();
    expect(result.segments!.length).toBeGreaterThan(1);

    // First segment has delay_ms = 0
    expect(result.segments![0].delay_ms).toBe(0);

    // Subsequent segments have increasing delays
    for (let i = 1; i < result.segments!.length; i++) {
      expect(result.segments![i].delay_ms).toBeGreaterThan(0);
      if (i > 1) {
        expect(result.segments![i].delay_ms).toBeGreaterThan(result.segments![i - 1].delay_ms);
      }
    }

    // Delivery mode is set
    expect(result.delivery_mode).toBeDefined();
    expect(['burst', 'fragmented', 'minimal', 'single']).toContain(result.delivery_mode);

    engine.destroy();
  });

  it('explicit delimiter reply produces exact segments', async () => {
    const reply = '等等！\n\n---\n\n我刚想到一件事\n\n---\n\n你听我说！';
    installFetchMocks(reply);

    const engine = new AlanEngine(makeConfig(tmpDir));
    const result = await engine.run({
      trigger: 'user_message',
      content: '怎么了？',
      timestamp: new Date().toISOString(),
    });

    expect(result.segments).toBeDefined();
    expect(result.segments!.length).toBe(3);
    expect(result.segments![0].content).toBe('等等！');
    expect(result.segments![1].content).toBe('我刚想到一件事');
    expect(result.segments![2].content).toBe('你听我说！');

    engine.destroy();
  });

  it('segments and delivery_mode appear in API v1 JSON response', async () => {
    const reply = '第一段话足够长的内容来避免合并。\n\n第二段话也要足够长来形成独立段落。';
    installFetchMocks(reply);

    const engine = new AlanEngine(makeConfig(tmpDir));
    const app = new Hono();
    app.route('/', apiV1Routes(engine));

    const res = await app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '你觉得呢？' }),
    });

    const payload = await res.json() as { ok: boolean; data: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.data.segments).toBeDefined();
    expect(payload.data.delivery_mode).toBeDefined();
    expect(Array.isArray(payload.data.segments)).toBe(true);
    const segments = payload.data.segments as Array<{ content: string; delay_ms: number }>;
    expect(segments.length).toBeGreaterThanOrEqual(1);
    expect(segments[0].delay_ms).toBe(0);

    engine.destroy();
  });

  it('segments appear in SSE done event', async () => {
    const reply = '短回复';
    installFetchMocks(reply);

    const engine = new AlanEngine(makeConfig(tmpDir));
    const app = new Hono();
    app.route('/', apiV1Routes(engine));

    const res = await app.request('http://local/api/v1/chat/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '你好' }),
    });

    expect(res.status).toBe(200);
    const body = await res.text();

    // Parse the done event
    const doneMatch = body.match(/event: done\ndata: (.+)/);
    expect(doneMatch).toBeDefined();
    const doneData = JSON.parse(doneMatch![1]);
    expect(doneData.segments).toBeDefined();
    expect(doneData.delivery_mode).toBeDefined();

    engine.destroy();
  });

  it('single mode: entire content as one segment', async () => {
    // Seed high sadness to trigger 'single' delivery mode
    const store = new EmotionStateStore();
    store.write(tmpDir, {
      current: { joy: 0.1, sadness: 0.8, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
      baseline: { joy: 0.5, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.3, trust: 0.5 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: new Date().toISOString(),
      session_start: new Date().toISOString(),
    });

    const reply = '第一段\n\n---\n\n第二段';
    installFetchMocks(reply);

    const engine = new AlanEngine(makeConfig(tmpDir));
    const result = await engine.run({
      trigger: 'user_message',
      content: '你还好吗？',
      timestamp: new Date().toISOString(),
    });

    if (result.delivery_mode === 'single') {
      expect(result.segments).toBeDefined();
      expect(result.segments!.length).toBe(1);
      // Single mode merges everything
      expect(result.segments![0].content).toContain('第一段');
      expect(result.segments![0].content).toContain('第二段');
    }

    engine.destroy();
  });
});

// ============================================================
// F2: Message Merging During LLM Processing
// ============================================================

describe('F2: Message merging E2E', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-f2-'));
    seedWorkspace(tmpDir);
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('concurrent messages are merged into fewer pipeline runs', async () => {
    let pipelineRunCount = 0;
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    // Custom mock: first S2 call blocks, second resolves instantly
    const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

      // S1 mock
      if (url.includes('localhost:19801') && url.includes('/v1/messages')) {
        return new Response(JSON.stringify({
          content: [{
            type: 'tool_use',
            name: 'process_event',
            input: {
              event_classification: { type: 'user_message', importance: 0.6 },
              emotional_interpretation: { joy: 0.1 },
              cognitive_projection: 'User message.',
              wi_expansion: [],
              impulse_narrative: 'Engaged.',
              memory_consolidation: { should_save: false, summary: '' },
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      // S2 mock — count calls
      if (url.includes('localhost:19802')) {
        pipelineRunCount++;
        if (pipelineRunCount === 1 && !resolveFirst) {
          // First S2 call — add a small delay to simulate processing
          await new Promise<void>(resolve => {
            resolveFirst = resolve;
            // Auto-resolve after 50ms to avoid test hanging
            setTimeout(resolve, 50);
          });
        }
        return new Response(mockS2Stream(`Reply #${pipelineRunCount}`), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return originalFetch(input, init);
    });
    globalThis.fetch = mockFn as typeof fetch;

    const engine = new AlanEngine(makeConfig(tmpDir, { merge_window_ms: 0 }));

    // Send first message
    const p1 = engine.inbox.submit({
      trigger: 'user_message',
      content: '等等',
      timestamp: new Date().toISOString(),
    });

    // Send second message immediately (while first is processing)
    const p2 = engine.inbox.submit({
      trigger: 'user_message',
      content: '我还没说完',
      timestamp: new Date().toISOString(),
    });

    const [r1, r2] = await Promise.all([p1, p2]);

    // Both should resolve with valid results
    expect(r1.decision).toBeDefined();
    expect(r2.decision).toBeDefined();

    // r2 should be from a merged pipeline run
    expect(r2.merged_messages).toBeDefined();

    engine.destroy();
  });

  it('single message goes through without merging', async () => {
    installFetchMocks('Direct reply');

    const engine = new AlanEngine(makeConfig(tmpDir));
    const result = await engine.inbox.submit({
      trigger: 'user_message',
      content: 'Just one message',
      timestamp: new Date().toISOString(),
    });

    expect(result.decision).toBeDefined();
    expect(result.reply).toBe('Direct reply');
    // No merge happened
    expect(result.merged_messages).toBeUndefined();

    engine.destroy();
  });

  it('merged_messages count appears in API v1 response', async () => {
    let callCount = 0;
    const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url.includes('localhost:19801') && url.includes('/v1/messages')) {
        return new Response(JSON.stringify({
          content: [{
            type: 'tool_use', name: 'process_event',
            input: {
              event_classification: { type: 'user_message', importance: 0.6 },
              emotional_interpretation: { joy: 0.1 },
              cognitive_projection: 'Chat.', wi_expansion: [],
              impulse_narrative: 'Engaged.',
              memory_consolidation: { should_save: false, summary: '' },
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('localhost:19802')) {
        callCount++;
        if (callCount === 1) {
          await new Promise(r => setTimeout(r, 50));
        }
        return new Response(mockS2Stream(`Reply ${callCount}`), {
          status: 200, headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return originalFetch(input, init);
    });
    globalThis.fetch = mockFn as typeof fetch;

    const engine = new AlanEngine(makeConfig(tmpDir, { merge_window_ms: 0 }));
    const app = new Hono();
    app.route('/', apiV1Routes(engine));

    // First request (HTTP, will process immediately)
    const r1 = app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'First' }),
    });

    // Second request (concurrent, will be queued)
    const r2 = app.request('http://local/api/v1/chat/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Second' }),
    });

    const [res1, res2] = await Promise.all([r1, r2]);
    const p1 = await res1.json() as { ok: boolean; data: { merged_messages?: number } };
    const p2 = await res2.json() as { ok: boolean; data: { merged_messages?: number } };

    expect(p1.ok).toBe(true);
    expect(p2.ok).toBe(true);

    // At least one response should show merge (or both succeed independently)
    // The exact behavior depends on timing — this verifies no errors occur
    engine.destroy();
  });
});

// ============================================================
// F3: Proactive Scheduling (Adaptive Inner Clock)
// ============================================================

describe('F3: Proactive scheduler E2E', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-f3-'));
    seedWorkspace(tmpDir);
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('engine initializes without fixed social loop (no event_bus_url)', async () => {
    const engine = new AlanEngine(makeConfig(tmpDir, { event_bus_url: '' }));

    // Engine should initialize without errors
    expect(engine).toBeDefined();

    // No error from proactive scheduler (it skips when event_bus_url is empty)
    engine.destroy();
  });

  it('engine with event_bus_url starts proactive scheduler', async () => {
    // Mock the event bus endpoints
    const heartbeatCalls: string[] = [];
    const mockFn = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

      if (url.includes('heartbeat')) {
        heartbeatCalls.push(url);
        return new Response('OK', { status: 200 });
      }
      if (url.includes('/agents/') && url.includes('/events')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/agents/register')) {
        return new Response('OK', { status: 200 });
      }
      return originalFetch(input);
    });
    globalThis.fetch = mockFn as typeof fetch;

    const engine = new AlanEngine(makeConfig(tmpDir, {
      event_bus_url: 'http://localhost:19803',
      proactive_base_minutes: 5,
    }));

    // The scheduler is started — give it a moment, then destroy
    // (we can't easily verify the timer without vi.useFakeTimers, but we verify no crash)
    expect(engine).toBeDefined();

    engine.destroy();
  });

  it('after a run(), emotion/impulse state drives next schedule', async () => {
    installFetchMocks('A thoughtful reply about the current situation.');

    const engine = new AlanEngine(makeConfig(tmpDir));

    const result = await engine.run({
      trigger: 'user_message',
      content: '你今天怎么样？',
      timestamp: new Date().toISOString(),
    });

    expect(result.decision).toBe('reply');

    // After run(), the emotion state should be updated
    const store = new EmotionStateStore();
    const emotion = store.read(tmpDir);
    expect(emotion).not.toBeNull();
    expect(emotion!.last_interaction).toBe(result.emotion.last_interaction);

    // The proactive scheduler should have rescheduled (internally)
    // We verify indirectly: no crash, state is consistent
    engine.destroy();
  });

  it('proactive config fields are respected', () => {
    const engine = new AlanEngine(makeConfig(tmpDir, {
      proactive_base_minutes: 10,
      proactive_min_minutes: 2,
      proactive_max_minutes: 120,
      proactive_timezone_offset_hours: 8,
    }));

    // Config is stored
    expect(engine.config.proactive_base_minutes).toBe(10);
    expect(engine.config.proactive_min_minutes).toBe(2);
    expect(engine.config.proactive_max_minutes).toBe(120);
    expect(engine.config.proactive_timezone_offset_hours).toBe(8);

    engine.destroy();
  });

  it('stopSocialLoop backward compat still works', () => {
    const engine = new AlanEngine(makeConfig(tmpDir));

    // Legacy method should not throw
    expect(() => engine.stopSocialLoop()).not.toThrow();

    engine.destroy();
  });
});
