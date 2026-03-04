import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { MessageInbox } from '../message-inbox.js';
import type { CoordinatorEvent, ActionList } from '../../coordinator/types.js';

function makeEvent(content: string, trigger = 'user_message' as const): CoordinatorEvent {
  return {
    trigger,
    content,
    timestamp: new Date().toISOString(),
  };
}

function makeResult(reply: string, overrides: Partial<ActionList> = {}): ActionList {
  return {
    trace_id: `trace_${Date.now()}`,
    decision: 'reply',
    actions: [{ type: 'reply', content: reply }],
    metrics: {
      timestamp: new Date().toISOString(),
      trigger: 'user_message',
      duration_ms: 100,
      system1_ms: 50,
      system2_ms: 50,
      emotion_delta: {},
      wi_activated: 0,
      wi_total: 0,
      actions: ['reply'],
      token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
      degraded: false,
    },
    impulse: {
      value: 0.5,
      components: {
        base_impulse: 0.5, emotion_urgency: 0, suppression_pressure: 0,
        memory_pressure: 0,
        time_pressure: 0, event_importance: 0, user_message_increment: 0,
      },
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
    reply,
    ...overrides,
  };
}

describe('MessageInbox', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('single message passes through directly', async () => {
    const pipeline = vi.fn().mockResolvedValue(makeResult('Hello'));
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    const result = await inbox.submit(makeEvent('Hi'));

    expect(pipeline).toHaveBeenCalledOnce();
    expect(result.reply).toBe('Hello');
  });

  it('concurrent messages: second message gets queued and merged', async () => {
    let pipelineCallCount = 0;
    let resolveFirst: (() => void) | undefined;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      pipelineCallCount++;
      if (pipelineCallCount === 1) {
        // First call blocks until we release it
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('Response to first');
      }
      // Merged call
      return makeResult('Response to merged');
    });

    // Use 0 merge window to avoid timer issues in tests
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    // Submit first message (starts pipeline immediately)
    const p1 = inbox.submit(makeEvent('Hello'));

    // Submit second message while first is processing
    const p2 = inbox.submit(makeEvent('Wait'));

    // Queue should have one pending message
    expect(inbox.queueDepth).toBe(1);

    // Release first pipeline
    resolveFirst!();
    const r1 = await p1;
    expect(r1.reply).toBe('Response to first');

    const r2 = await p2;
    expect(pipelineCallCount).toBe(2);
    expect(r2.reply).toBe('Response to merged');
  });

  it('merge format: Chinese', async () => {
    let capturedEvent: CoordinatorEvent | undefined;
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('first response');
      }
      capturedEvent = event;
      return makeResult('merged response');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0, language: 'zh' });

    const p1 = inbox.submit(makeEvent('等等'));
    const p2 = inbox.submit(makeEvent('我还没说完'));
    const p3 = inbox.submit(makeEvent('还有一件事'));

    resolveFirst!();
    await p1;
    await Promise.all([p2, p3]);

    expect(capturedEvent).toBeDefined();
    expect(capturedEvent!.content).toContain('s前说:]');
    expect(capturedEvent!.content).toContain('[你又说:]');
    expect(capturedEvent!.content).toContain('我还没说完');
    expect(capturedEvent!.content).toContain('还有一件事');
  });

  it('merge format: English', async () => {
    let capturedEvent: CoordinatorEvent | undefined;
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('first');
      }
      capturedEvent = event;
      return makeResult('merged');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0, language: 'en' });

    const p1 = inbox.submit(makeEvent('Wait'));
    const p2 = inbox.submit(makeEvent("I'm not done"));
    const p3 = inbox.submit(makeEvent('One more thing'));

    resolveFirst!();
    await p1;
    await Promise.all([p2, p3]);

    expect(capturedEvent!.content).toContain('[You said');
    expect(capturedEvent!.content).toContain('[You continued:]');
    expect(capturedEvent!.content).toContain("I'm not done");
    expect(capturedEvent!.content).toContain('One more thing');
  });

  it('merge format: Japanese', async () => {
    let capturedEvent: CoordinatorEvent | undefined;
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('first');
      }
      capturedEvent = event;
      return makeResult('merged');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0, language: 'ja' });

    const p1 = inbox.submit(makeEvent('ちょっと待って'));
    const p2 = inbox.submit(makeEvent('まだ話してる'));
    const p3 = inbox.submit(makeEvent('もう一つ'));

    resolveFirst!();
    await p1;
    await Promise.all([p2, p3]);

    expect(capturedEvent!.content).toContain('前に:]');
    expect(capturedEvent!.content).toContain('[続けて:]');
    expect(capturedEvent!.content).toContain('まだ話してる');
  });

  it('pipeline error rejects all queued promises', async () => {
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('ok');
      }
      throw new Error('Pipeline failed');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    const p1 = inbox.submit(makeEvent('A'));
    const p2 = inbox.submit(makeEvent('B'));

    resolveFirst!();
    await p1;

    await expect(p2).rejects.toThrow('Pipeline failed');
  });

  it('no messages during processing means no merge run', async () => {
    const pipeline = vi.fn().mockResolvedValue(makeResult('Solo'));
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    await inbox.submit(makeEvent('Only one'));

    // Only the one direct call
    expect(pipeline).toHaveBeenCalledOnce();
  });

  it('merged result includes merged_messages count', async () => {
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('first');
      }
      return makeResult('merged');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    const p1 = inbox.submit(makeEvent('A'));
    const p2 = inbox.submit(makeEvent('B'));
    const p3 = inbox.submit(makeEvent('C'));

    resolveFirst!();
    await p1;

    const r2 = await p2;
    expect(r2.merged_messages).toBe(2);
  });

  it('metadata includes merge count and timestamps', async () => {
    let capturedEvent: CoordinatorEvent | undefined;
    let resolveFirst: (() => void) | undefined;
    let callCount = 0;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { resolveFirst = resolve; });
        return makeResult('first');
      }
      capturedEvent = event;
      return makeResult('merged');
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 0 });

    const p1 = inbox.submit(makeEvent('A'));
    const p2 = inbox.submit(makeEvent('B'));
    const p3 = inbox.submit(makeEvent('C'));

    resolveFirst!();
    await p1;
    await Promise.all([p2, p3]);

    expect(capturedEvent!.metadata).toBeDefined();
    expect(capturedEvent!.metadata!.merged_count).toBe(2);
    expect((capturedEvent!.metadata!.merge_timestamps as string[]).length).toBe(2);
  });
});
