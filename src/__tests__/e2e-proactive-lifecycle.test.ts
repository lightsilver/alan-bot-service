/**
 * E2E tests for proactive scheduler lifecycle with fake timers.
 *
 * Verifies that:
 *   1. Proactive tick fires after the computed interval
 *   2. Social events flow through the full pipeline
 *   3. Emotional chat shortens the proactive interval
 *   4. Night timezone elongates the interval
 *   5. Consecutive ticks chain without leaks
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AlanEngine } from '../server/engine.js';
import type { AlanConfig } from '../types/actions.js';
import { DEFAULT_WI_WEIGHTS, DEFAULT_WI_ACTIVATION_THRESHOLD } from '../types/actions.js';
import { EmotionStateStore } from '../storage/emotion-state.js';

// ── Helpers ──────────────────────────────────────────────────

let tmpDir: string;
let originalFetch: typeof globalThis.fetch;

function makeConfig(workspacePath: string, overrides?: Partial<AlanConfig>): AlanConfig {
  return {
    port: 19810,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19811',
    system2_base_url: 'http://localhost:19812',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: 'http://localhost:19813',
    event_bus_key: '',
    agent_id: 'e2e-proactive-test',
    fire_threshold: 0.5,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 4000,
    character_language: 'zh',
    merge_window_ms: 0,
    proactive_base_minutes: 2,
    proactive_min_minutes: 1,
    proactive_max_minutes: 60,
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
          message: { id: 'msg_proactive', type: 'message', role: 'assistant', usage: { input_tokens: inputTokens } },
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

/**
 * Install full fetch mocks — S1, S2, and event bus endpoints.
 * Returns the mock fn and arrays to track heartbeat/event calls.
 */
function installMocks(options: {
  s2Reply?: string;
  socialEvents?: unknown[];
  s1Importance?: number;
  s1EmotionDelta?: Record<string, number>;
} = {}) {
  const {
    s2Reply = '这是一个测试回复。',
    socialEvents = [],
    s1Importance = 0.6,
    s1EmotionDelta = { joy: 0.1 },
  } = options;

  const heartbeatCalls: string[] = [];
  const eventPollCalls: string[] = [];

  const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

    // Event bus: heartbeat
    if (url.includes('localhost:19813') && url.includes('heartbeat')) {
      heartbeatCalls.push(url);
      return new Response('OK', { status: 200 });
    }

    // Event bus: event poll
    if (url.includes('localhost:19813') && url.includes('/events')) {
      eventPollCalls.push(url);
      return new Response(JSON.stringify(socialEvents), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Event bus: register
    if (url.includes('localhost:19813') && url.includes('/agents/register')) {
      return new Response('OK', { status: 200 });
    }

    // S1 mock
    if (url.includes('localhost:19811') && url.includes('/v1/messages')) {
      return new Response(JSON.stringify({
        content: [{
          type: 'tool_use',
          name: 'process_event',
          input: {
            event_classification: { type: 'user_message', importance: s1Importance },
            emotional_interpretation: s1EmotionDelta,
            cognitive_projection: 'Processing.',
            wi_expansion: [],
            impulse_narrative: 'Engaged.',
            memory_consolidation: { should_save: false, summary: '' },
          },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // S2 mock
    if (url.includes('localhost:19812')) {
      return new Response(mockS2Stream(s2Reply), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }

    return originalFetch(input, init);
  });

  globalThis.fetch = mockFn as typeof fetch;
  return { mockFn, heartbeatCalls, eventPollCalls };
}

// ── Tests ────────────────────────────────────────────────────

describe('Proactive scheduler lifecycle E2E', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-proactive-'));
    seedWorkspace(tmpDir);
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  it('proactive tick fires after computed interval', async () => {
    vi.useFakeTimers();

    const { heartbeatCalls } = installMocks();

    const engine = new AlanEngine(makeConfig(tmpDir));

    // Scheduler was initialized during construction — it called reschedule() once.
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    expect(scheduler.lastScheduledMs).toBeGreaterThan(0);

    const firstInterval = scheduler.lastScheduledMs;

    // Advance time to trigger the tick
    await vi.advanceTimersByTimeAsync(firstInterval + 1);

    // Heartbeat should have been called at least once
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(1);

    // Scheduler should have rescheduled (new interval set)
    expect(scheduler.lastScheduledMs).toBeGreaterThan(0);

    engine.destroy();
  });

  it('idle window keeps scheduling ticks even when no social events', async () => {
    vi.useFakeTimers();

    const { heartbeatCalls } = installMocks({ socialEvents: [] });
    const engine = new AlanEngine(makeConfig(tmpDir));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;

    const firstInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(firstInterval + 1);
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(1);

    const secondInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(secondInterval + 1);

    // In idle windows the scheduler must keep ticking, not stop after the first run.
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(2);

    engine.destroy();
  });

  it('cold-start idle window keeps scheduling without emotion_state.md', async () => {
    vi.useFakeTimers();

    // Simulate first boot before cold-start pipeline writes emotion_state.md.
    fs.rmSync(path.join(tmpDir, 'emotion_state.md'), { force: true });

    const { heartbeatCalls } = installMocks({ socialEvents: [] });
    const engine = new AlanEngine(makeConfig(tmpDir));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;

    const firstInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(firstInterval + 1);
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(1);

    const secondInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(secondInterval + 1);

    // Even without emotion_state on disk, scheduler must not stall after first tick.
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(2);

    engine.destroy();
  });

  it('idle tick runs pipeline when proactive trigger fires', async () => {
    vi.useFakeTimers();

    const { heartbeatCalls } = installMocks({ socialEvents: [] });
    const emotionStore = new EmotionStateStore();
    const sixHoursAgo = new Date(Date.now() - 6 * 3600_000).toISOString();
    emotionStore.write(tmpDir, {
      current: { joy: 0.4, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.8, trust: 0.6 },
      baseline: { joy: 0.4, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.6, trust: 0.6 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: sixHoursAgo,
      session_start: sixHoursAgo,
    });

    const engine = new AlanEngine(makeConfig(tmpDir));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const firstInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(firstInterval + 1);

    // Heartbeat occurred and a trigger-driven pipeline run should call S1.
    expect(heartbeatCalls.length).toBeGreaterThanOrEqual(1);
    const mockCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls;
    const s1Calls = mockCalls.filter((c: unknown[]) => String(c[0]).includes('localhost:19811'));
    expect(s1Calls.length).toBeGreaterThanOrEqual(1);

    engine.destroy();
  });

  it('destroy aborts an in-flight proactive tick before pipeline work starts', async () => {
    vi.useFakeTimers();

    let resolveEvents!: (response: Response) => void;
    const eventsGate = new Promise<Response>((resolve) => {
      resolveEvents = resolve;
    });

    const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

      if (url.includes('localhost:19813') && url.includes('heartbeat')) {
        return new Response('OK', { status: 200 });
      }

      if (url.includes('localhost:19813') && url.includes('/events')) {
        return eventsGate;
      }

      if (url.includes('localhost:19813') && url.includes('/agents/register')) {
        return new Response('OK', { status: 200 });
      }

      if (url.includes('localhost:19811') || url.includes('localhost:19812')) {
        return new Response('unexpected', { status: 500 });
      }

      return originalFetch(input, init);
    });

    globalThis.fetch = mockFn as typeof fetch;

    const engine = new AlanEngine(makeConfig(tmpDir));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const firstInterval = scheduler.lastScheduledMs;

    const tickPromise = vi.advanceTimersByTimeAsync(firstInterval + 1);
    await Promise.resolve();

    engine.destroy();
    resolveEvents(new Response(JSON.stringify([{
      id: 'evt-1',
      source_agent: 'friend-agent',
      target_agent: null,
      type: 'social_post',
      payload: { content: 'destroy should cancel this tick' },
      created_at: new Date().toISOString(),
      delivered_at: null,
    }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    await tickPromise;

    const s1OrS2Calls = mockFn.mock.calls.filter((call: unknown[]) => {
      const url = String(call[0]);
      return url.includes('localhost:19811') || url.includes('localhost:19812');
    });
    expect(s1OrS2Calls).toHaveLength(0);
  });

  it.skip('proactive trigger reply is enqueued to proactive sink', async () => {
    vi.useFakeTimers();

    installMocks({
      socialEvents: [],
      s1Importance: 1.0,
      s1EmotionDelta: { longing: 0.2, joy: 0.1 },
      s2Reply: '刚刚想起你，就来找你了。',
    });

    const emotionStore = new EmotionStateStore();
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60_000).toISOString();
    emotionStore.write(tmpDir, {
      current: { joy: 0.4, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.5, trust: 0.7 },
      baseline: { joy: 0.4, sadness: 0.2, anger: 0.1, anxiety: 0.2, longing: 0.5, trust: 0.6 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: thirtyMinutesAgo,
      session_start: thirtyMinutesAgo,
    });

    const queued: Array<{ content: string; triggerType?: string }> = [];
    const typingStates: boolean[] = [];
    const engine = new AlanEngine(
      makeConfig(tmpDir, { fire_threshold: 0.1 }),
      {
        proactiveSink: {
          enqueue(msg) {
            queued.push({
              content: msg.content,
              triggerType: msg.triggerType,
            });
          },
          setTyping(typing) {
            typingStates.push(typing);
          },
        },
      },
    );
    engine.structuredMemoryStore.addCommitment('提醒用户明天面试', {
      dueAt: new Date(Date.now() - 3600_000).toISOString(),
      createdAt: new Date(Date.now() - 4 * 3600_000).toISOString(),
      source: 'test',
    });

    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const firstInterval = scheduler.lastScheduledMs;
    await vi.advanceTimersByTimeAsync(firstInterval + 1);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1);

    expect(queued.length).toBeGreaterThanOrEqual(1);
    expect(queued[0]?.content).toContain('刚刚想起你');
    expect(typingStates).toContain(true);
    expect(typingStates[typingStates.length - 1]).toBe(false);

    engine.destroy();
  });

  it('proactive tick with social event triggers full pipeline', async () => {
    // Simulate what the proactive tick does: map a social event → run() → reschedule.
    // We call engine.run() directly with the mapped event to test the full pipeline,
    // avoiding fake-timer interaction issues with fetch streaming.
    installMocks({
      s2Reply: '是啊，阳光真好呢。',
      s1Importance: 1.0,
    });

    const engine = new AlanEngine(makeConfig(tmpDir, { fire_threshold: 0.1 }));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const initialInterval = scheduler.lastScheduledMs;

    // Run a social_notification event (same as what mapSocialEvent produces)
    const result = await engine.run({
      trigger: 'social_notification',
      content: '[Social] friend-agent posted: 今天天气真好！',
      timestamp: new Date().toISOString(),
      metadata: {
        client_id: 'user-a',
        social_notification_visibility: 'visible',
        social_notification_delivery_scope: 'single',
      },
    });

    // Pipeline processed the event — decision made
    expect(result.decision).toBeDefined();
    expect(['reply', 'suppress', 'hesitate']).toContain(result.decision);

    // With low fire_threshold and high importance, should reply
    expect(result.decision).toBe('reply');
    expect(result.reply).toBeDefined();

    // S1 and S2 were both called
    const mockCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls;
    const s1Calls = mockCalls.filter((c: unknown[]) => String(c[0]).includes('localhost:19811'));
    const s2Calls = mockCalls.filter((c: unknown[]) => String(c[0]).includes('localhost:19812'));
    expect(s1Calls.length).toBeGreaterThanOrEqual(1);
    expect(s2Calls.length).toBeGreaterThanOrEqual(1);

    // Scheduler rescheduled with updated state
    expect(scheduler.lastScheduledMs).toBeGreaterThan(0);

    engine.destroy();
  });

  it('after emotional chat, proactive interval is shorter', async () => {
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    // Engine A: baseline (no prior chat)
    const { heartbeatCalls: hbA } = installMocks();
    const engineA = new AlanEngine(makeConfig(tmpDir));
    const schedulerA = (engineA as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const baselineInterval = schedulerA.lastScheduledMs;
    engineA.destroy();

    // Reset fetch + create engine B with high-emotion chat first
    globalThis.fetch = originalFetch;

    const tmpDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-proactive-b-'));
    seedWorkspace(tmpDirB);

    installMocks({
      s2Reply: '我也很开心！',
      s1EmotionDelta: { joy: 0.3, longing: 0.2 },
      s1Importance: 0.9,
    });

    const engineB = new AlanEngine(makeConfig(tmpDirB));

    // Run an emotional chat
    await engineB.run({
      trigger: 'user_message',
      content: '我好想你啊！',
      timestamp: new Date().toISOString(),
    });

    const schedulerB = (engineB as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const chatInterval = schedulerB.lastScheduledMs;

    // After emotional chat, interval should be shorter than baseline when not clamped,
    // or at worst equal because the scheduler bottoms out at the 1-minute floor.
    expect(chatInterval).toBeLessThanOrEqual(baselineInterval);

    engineB.destroy();
    randomSpy.mockRestore();
    try { fs.rmSync(tmpDirB, { recursive: true, force: true }); } catch {}
  });

  it('night timezone → much longer interval', async () => {
    vi.useFakeTimers();

    // Engine A: force daytime (noon local)
    const now = new Date();
    const currentUTCHour = now.getUTCHours();
    const noonOffset = (12 - currentUTCHour + 24) % 24;

    installMocks();
    const engineDay = new AlanEngine(makeConfig(tmpDir, {
      proactive_timezone_offset_hours: noonOffset,
    }));
    const schedulerDay = (engineDay as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const dayInterval = schedulerDay.lastScheduledMs;
    engineDay.destroy();

    // Engine B: force 2am local
    globalThis.fetch = originalFetch;
    const tmpDirNight = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-e2e-proactive-night-'));
    seedWorkspace(tmpDirNight);

    const nightOffset = (2 - currentUTCHour + 24) % 24;
    installMocks();
    const engineNight = new AlanEngine(makeConfig(tmpDirNight, {
      proactive_timezone_offset_hours: nightOffset,
    }));
    const schedulerNight = (engineNight as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;
    const nightInterval = schedulerNight.lastScheduledMs;

    // Night interval should be significantly longer (10x factor from getTimeOfDayFactor)
    expect(nightInterval).toBeGreaterThan(dayInterval);

    engineNight.destroy();
    try { fs.rmSync(tmpDirNight, { recursive: true, force: true }); } catch {}
  });

  it('consecutive ticks chain without leak', async () => {
    // Simulate 3 consecutive proactive ticks by calling run() directly.
    // Each run() calls reschedule(), which sets a new interval.
    // Verifies no resource leaks (intervals keep getting set, no unhandled rejections).
    installMocks({
      s1Importance: 1.0,
    });

    const engine = new AlanEngine(makeConfig(tmpDir, { fire_threshold: 0.1 }));
    const scheduler = (engine as unknown as { proactiveScheduler: { lastScheduledMs: number } }).proactiveScheduler;

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandledRejections.push(reason); };
    process.on('unhandledRejection', onUnhandled);

    const intervals: number[] = [];

    // Run 3 consecutive proactive-style events
    for (let i = 0; i < 3; i++) {
      const result = await engine.run({
        trigger: 'social_notification',
        content: `[Social] friend-agent posted: tick ${i + 1}`,
        timestamp: new Date().toISOString(),
        metadata: {
          client_id: 'user-a',
          social_notification_visibility: 'visible',
          social_notification_delivery_scope: 'single',
        },
      });

      expect(result.decision).toBeDefined();

      // Each run should produce a new schedule
      expect(scheduler.lastScheduledMs).toBeGreaterThan(0);
      intervals.push(scheduler.lastScheduledMs);
    }

    // All 3 runs produced intervals (scheduler kept working)
    expect(intervals).toHaveLength(3);
    for (const ms of intervals) {
      expect(ms).toBeGreaterThan(0);
    }

    // No unhandled rejections
    expect(unhandledRejections).toHaveLength(0);

    process.off('unhandledRejection', onUnhandled);
    engine.destroy();
  });
});
