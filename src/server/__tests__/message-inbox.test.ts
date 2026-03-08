import { describe, it, expect, vi, afterEach } from 'vitest';
import { MessageInbox } from '../message-inbox.js';
import type { CoordinatorEvent, ActionList } from '../../coordinator/types.js';
import type { MergedUserTurn } from '../../behavior/intake/turn-assembler.js';

function makeEvent(content: string, trigger: CoordinatorEvent['trigger'] = 'user_message', timestamp = new Date().toISOString()): CoordinatorEvent {
  return {
    trigger,
    content,
    timestamp,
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
    vi.useRealTimers();
  });

  it('single debounced message passes through in one deep-processing run', async () => {
    vi.useFakeTimers();
    const pipeline = vi.fn().mockResolvedValue(makeResult('Hello'));
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 25 });

    const promise = inbox.submit(makeEvent('Hi'));
    expect(pipeline).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(25);
    const result = await promise;

    expect(pipeline).toHaveBeenCalledOnce();
    expect(result.reply).toBe('Hello');
  });

  it('debounces an idle burst into one merged deep-processing run', async () => {
    vi.useFakeTimers();
    let capturedEvent: CoordinatorEvent | undefined;
    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      capturedEvent = event;
      return makeResult('merged');
    });
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 25 });

    const p1 = inbox.submit(makeEvent('哦', 'user_message', '2026-03-07T10:00:00.000Z'));
    const p2 = inbox.submit(makeEvent('刚才有点事', 'user_message', '2026-03-07T10:00:05.000Z'));
    const p3 = inbox.submit(makeEvent('别生气', 'user_message', '2026-03-07T10:00:10.000Z'));

    expect(pipeline).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(25);
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(r1.merged_messages).toBe(3);
    expect(r2.merged_messages).toBe(3);
    expect(r3.merged_messages).toBe(3);
    expect(capturedEvent?.timestamp).toBe('2026-03-07T10:00:00.000Z');
    expect(capturedEvent?.content).toBe('哦\n刚才有点事\n别生气');
    expect(capturedEvent?.content).not.toContain('[你');
  });

  it('preserves typed merged turn metadata for debounced runs', async () => {
    vi.useFakeTimers();
    let capturedEvent: CoordinatorEvent | undefined;
    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      capturedEvent = event;
      return makeResult('merged');
    });
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 25 });

    const p1 = inbox.submit(makeEvent('我还没说完', 'user_message', '2026-03-07T10:00:05.000Z'));
    const p2 = inbox.submit(makeEvent('还有一件事', 'user_message', '2026-03-07T10:00:10.000Z'));

    await vi.advanceTimersByTimeAsync(25);
    await Promise.all([p1, p2]);

    const mergedTurn = capturedEvent!.metadata!.merged_turn as MergedUserTurn;
    expect(mergedTurn.first_arrival_at).toBe('2026-03-07T10:00:05.000Z');
    expect(mergedTurn.last_arrival_at).toBe('2026-03-07T10:00:10.000Z');
    expect(mergedTurn.fragments).toHaveLength(2);
  });

  it('forms a second batch if a later message arrives while the first batch is already processing', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    let releaseFirst: (() => void) | undefined;

    const pipeline = vi.fn().mockImplementation(async (event: CoordinatorEvent) => {
      callCount++;
      if (callCount === 1) {
        await new Promise<void>((resolve) => { releaseFirst = resolve; });
        return makeResult(`first:${event.content}`);
      }
      return makeResult(`second:${event.content}`);
    });

    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 10 });

    const p1 = inbox.submit(makeEvent('A', 'user_message', '2026-03-07T10:00:00.000Z'));
    const p2 = inbox.submit(makeEvent('B', 'user_message', '2026-03-07T10:00:01.000Z'));
    await vi.advanceTimersByTimeAsync(10);

    const p3 = inbox.submit(makeEvent('C', 'user_message', '2026-03-07T10:00:20.000Z'));
    releaseFirst!();
    await vi.advanceTimersByTimeAsync(10);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(pipeline).toHaveBeenCalledTimes(2);
    expect(r1.reply).toContain('first:A\nB');
    expect(r2.reply).toContain('first:A\nB');
    expect(r3.reply).toContain('second:C');
  });

  it('non-user triggers still pass through directly when idle', async () => {
    const pipeline = vi.fn().mockResolvedValue(makeResult('fact synced'));
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 25 });

    const result = await inbox.submit(makeEvent('sync', 'fact_sync'));

    expect(pipeline).toHaveBeenCalledOnce();
    expect(result.reply).toBe('fact synced');
  });

  it('pipeline error rejects all promises in the debounced batch', async () => {
    vi.useFakeTimers();
    const pipeline = vi.fn().mockRejectedValue(new Error('Pipeline failed'));
    const inbox = new MessageInbox(pipeline, { mergeWindowMs: 10 });

    const p1 = inbox.submit(makeEvent('A'));
    const p2 = inbox.submit(makeEvent('B'));
    const settled = Promise.allSettled([p1, p2]);

    await vi.advanceTimersByTimeAsync(10);

    const results = await settled;
    expect(results[0].status).toBe('rejected');
    expect(results[1].status).toBe('rejected');
    if (results[0].status === 'rejected') expect(results[0].reason.message).toContain('Pipeline failed');
    if (results[1].status === 'rejected') expect(results[1].reason.message).toContain('Pipeline failed');
  });
});
