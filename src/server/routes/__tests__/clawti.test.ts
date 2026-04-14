import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { DISPLAY_SEGMENT_SAMPLES } from '../../../action/__tests__/fixtures/display-segment-samples.js';

const clawtiQueryOneMock = vi.fn();
const clawtiQueryMock = vi.fn();
vi.mock('../../../storage/pg/clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { clawtiRoutes } from '../clawti.js';

function createApp(runImpl: (...args: unknown[]) => Promise<unknown>) {
  const app = new Hono();
  app.route('/', clawtiRoutes({ run: runImpl } as any));
  return app;
}

beforeEach(() => {
  process.env.CLAWTI_SERVICE_KEY = 'test-clawti-key';
  clawtiQueryMock.mockReset();
  clawtiQueryOneMock.mockReset();
  clawtiQueryMock.mockResolvedValue([]);
  clawtiQueryOneMock.mockResolvedValue({ workspace_key: 'ws-1' });
});

afterEach(() => {
  delete process.env.CLAWTI_SERVICE_KEY;
});

describe('clawti routes contract', () => {
  it('allows health without auth', async () => {
    const app = createApp(async () => ({ reply: '', decision: 'hesitate' }));
    const res = await app.request('http://local/clawti/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('x-deprecated')).toBe('Use /soulvai2/* instead');
    await expect(res.json()).resolves.toEqual({ status: 'ok', mode: 'clawti-pg' });
  });

  it('returns the documented non-streaming chat contract', async () => {
    const app = createApp(async () => ({
      reply: '**她走近一步，轻轻握住你的手**“别紧张，我在这里。”',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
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
        limited_reply_enforcement: 'safe_fallback',
        limited_reply_validation_errors: ['SEMANTIC_RISK_BLOCKED'],
      },
      merged_messages: 2,
      segments: [{ content: '**她走近一步，轻轻握住你的手**“别紧张，我在这里。”', delay_ms: 0 }],
      display_segments: [
        { type: 'narration' as const, content: '她走近一步，轻轻握住你的手' },
        { type: 'dialogue' as const, content: '别紧张，我在这里。' },
      ],
      display_segment_source: 'explicit' as const,
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 7 } },
    }));

    const res = await app.request('http://local/clawti/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    const body = await res.json() as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(res.headers.get('x-deprecated')).toBe('Use /soulvai2/* instead');
    expect(body.reply).toBe('**她走近一步，轻轻握住你的手**“别紧张，我在这里。”');
    expect(body.trace_id).toBe('trace-1');
    expect(body.decision).toBe('reply');
    expect(body.merged_messages).toBe(2);
    expect(body.delivery_mode).toBe('single');
    expect(body.segments).toBeTruthy();
    expect(body.display_segments).toEqual([
      { type: 'narration', content: '她走近一步，轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
    expect(body.kernel_entry).toBeTruthy();
    expect((body.kernel_entry as Record<string, unknown>).entry_mode).toBe('limited');
    expect(body.metrics).toBeTruthy();
  });

  it('returns Anthropic-style SSE events for streaming chat', async () => {
    const app = createApp(async () => ({
      reply: '**她走近一步，轻轻握住你的手**“别紧张，我在这里。”',
      trace_id: 'trace-1',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      kernel_entry: {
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
      },
      merged_messages: 1,
      segments: [{ content: '**她走近一步，轻轻握住你的手**“别紧张，我在这里。”', delay_ms: 0 }],
      display_segments: [
        { type: 'narration' as const, content: '她走近一步，轻轻握住你的手' },
        { type: 'dialogue' as const, content: '别紧张，我在这里。' },
      ],
      display_segment_source: 'explicit' as const,
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 11 } },
    }));

    const res = await app.request('http://local/clawti/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('event: message_start');
    expect(text).toContain('event: content_block_start');
    expect(text).toContain('event: content_block_delta');
    expect(text).toContain('event: content_block_stop');
    expect(text).toContain('event: message_delta');
    expect(text).toContain('event: message_stop');
    expect(text).toContain('"trace_id":"trace-1"');
    expect(text).toContain('"delivery_mode":"single"');
    expect(text).toContain('"kernel_entry"');
    expect(text).toContain('"entry_mode":"limited"');
    expect(text).toContain('"display_segments"');
  });

  it('returns corpus-backed display_segments for narration marker plus plain dialogue continuation', async () => {
    const sample = DISPLAY_SEGMENT_SAMPLES.find(
      (entry) =>
        entry.name === 'double-asterisk narration followed by plain dialogue continuation'
    );
    expect(sample).toBeDefined();

    const app = createApp(async () => ({
      reply: sample!.input,
      trace_id: 'trace-corpus-2',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: sample!.input, delay_ms: 0 }],
      display_segments: sample!.expected,
      display_segment_source: 'explicit' as const,
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 8 } },
    }));

    const res = await app.request('http://local/clawti/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    const body = await res.json() as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.display_segments).toEqual(sample!.expected);
  });

  it('emits segments_complete in streaming when falling back to route parser', async () => {
    const app = createApp(async () => ({
      reply: '**她抬头看了看窗外。**\n\n你说得对。',
      trace_id: 'trace-sse-seg',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: '**她抬头看了看窗外。**\n\n你说得对。', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 8 } },
    }));

    const res = await app.request('http://local/clawti/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();

    const messageStopIdx = text.indexOf('event: message_stop');
    const segmentsCompleteIdx = text.indexOf('event: segments_complete');
    expect(messageStopIdx).toBeGreaterThan(-1);
    expect(segmentsCompleteIdx).toBeGreaterThan(messageStopIdx);
    const segLine = text.split('\n').find(l => l.includes('"segments_complete"') && l.startsWith('data:'));
    expect(segLine).toBeDefined();
    const segData = JSON.parse(segLine!.replace('data: ', ''));
    expect(segData.segment_source).toBe('parser_fallback');
    expect(segData.display_segments).toEqual([
      { type: 'narration', content: '她抬头看了看窗外。' },
      { type: 'dialogue', content: '你说得对。' },
    ]);
  });

  it('uses pipeline display_segments and marks source as explicit in segments_complete', async () => {
    const explicitSegs = [
      { type: 'narration', content: 'She paused.' },
      { type: 'dialogue', content: 'Okay.' },
    ];

    const app = createApp(async () => ({
      reply: '**She paused.** "Okay."',
      trace_id: 'trace-explicit-sse',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: '**She paused.** "Okay."', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 4 } },
      display_segments: explicitSegs,
      display_segment_source: 'explicit',
    }));

    const res = await app.request('http://local/clawti/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    const segLine = text.split('\n').find(l => l.includes('"segments_complete"') && l.startsWith('data:'));
    expect(segLine).toBeDefined();
    const segData = JSON.parse(segLine!.replace('data: ', ''));
    expect(segData.segment_source).toBe('explicit');
    expect(segData.display_segments).toEqual(explicitSegs);
  });

  it('emits the first segment_start before the first visible content_block_delta', async () => {
    const app = createApp(async () => ({
      reply: '**She paused.** "Okay."',
      trace_id: 'trace-leading-segment',
      decision: 'reply',
      emotion: { current: { joy: 0.5 } },
      impulse: { value: 0.7 },
      merged_messages: 1,
      segments: [{ content: '**She paused.** "Okay."', delay_ms: 0 }],
      delivery_mode: 'single',
      metrics: { token_usage: { s2_out: 4 } },
      display_segments: [
        { type: 'narration', content: 'She paused.' },
        { type: 'dialogue', content: 'Okay.' },
      ],
      display_segment_source: 'explicit',
    }));

    const res = await app.request('http://local/clawti/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test-clawti-key',
      },
      body: JSON.stringify({
        workspace_key: 'ws-1',
        message: 'hi',
        user_id: 'user-a',
        character_id: 'char-a',
      }),
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    const firstSegmentStartIdx = text.indexOf('event: segment_start');
    const firstContentDeltaIdx = text.indexOf('event: content_block_delta');

    expect(firstSegmentStartIdx).toBeGreaterThan(-1);
    expect(firstContentDeltaIdx).toBeGreaterThan(-1);
    expect(firstSegmentStartIdx).toBeLessThan(firstContentDeltaIdx);
  });
});
