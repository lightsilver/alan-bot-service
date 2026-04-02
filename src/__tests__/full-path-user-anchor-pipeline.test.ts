import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Pipeline } from '../coordinator/pipeline.js';
import { EmotionStateStore } from '../storage/emotion-state.js';
import { TraceWriter } from '../storage/traces.js';
import type { EmotionSnapshot } from '../types/index.js';
import type { AlanConfig } from '../types/actions.js';
import { DEFAULT_WI_ACTIVATION_THRESHOLD, DEFAULT_WI_WEIGHTS } from '../types/actions.js';
import type { CoordinatorEvent } from '../coordinator/types.js';

let tmpDir: string;

function makeConfig(workspacePath: string): AlanConfig {
  return {
    port: 3000,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:9999',
    system2_base_url: 'http://localhost:9998',
    system1_model: 'test-model',
    system2_model: 'test-model',
    embedding_url: 'http://localhost:9999',
    event_bus_url: 'http://localhost:9999',
    event_bus_key: 'test-key',
    agent_id: 'test-agent',
    fire_threshold: 0.6,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 4000,
    character_language: 'zh',
    full_path_behavior_context_view: true,
  };
}

function seedWorkspace(dir: string): void {
  fs.mkdirSync(path.join(dir, 'internal'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'IDENTITY.md'),
    '# Identity\nName: 顾时礼\nPersonality: 冷静，直接。\n',
  );

  const snapshot: EmotionSnapshot = {
    current: { joy: 0.5, sadness: 0.1, anger: 0.05, anxiety: 0.1, longing: 0.2, trust: 0.6 },
    baseline: { joy: 0.5, sadness: 0.1, anger: 0.05, anxiety: 0.1, longing: 0.2, trust: 0.6 },
    suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
    last_interaction: new Date().toISOString(),
    session_start: new Date().toISOString(),
  };
  new EmotionStateStore().write(dir, snapshot);
}

function seedPresetWithAssistantPrefill(dir: string): void {
  fs.writeFileSync(
    path.join(dir, 'internal', 'preset.json'),
    JSON.stringify({
      source_name: 'test-preset',
      imported_at: new Date().toISOString(),
      sampler: null,
      system_prefix: '',
      post_history: '',
      depth_injections: [],
      assistant_prefill: '**她抬起头，像是正要继续自己的话。**',
      max_context_tokens: 128000,
      max_output_tokens: 512,
      raw_prompt_order: [],
    }, null, 2),
    'utf-8',
  );
}

function readTrace(workspacePath: string, traceId: string) {
  return new TraceWriter(workspacePath).getById(traceId);
}

function mockS2Stream(text: string, inputTokens = 10, outputTokens = 5): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const chunks = text.match(/.{1,10}/g) ?? [text];

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(
        `event: message_start\ndata: ${JSON.stringify({
          type: 'message_start',
          message: { id: 'msg_mock', type: 'message', role: 'assistant', usage: { input_tokens: inputTokens } },
        })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: content_block_start\ndata: ${JSON.stringify({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        })}\n\n`,
      ));
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(
          `event: content_block_delta\ndata: ${JSON.stringify({
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: chunk },
          })}\n\n`,
        ));
      }
      controller.enqueue(encoder.encode(
        `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: message_delta\ndata: ${JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'end_turn' },
          usage: { output_tokens: outputTokens },
        })}\n\n`,
      ));
      controller.enqueue(encoder.encode(
        `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
      ));
      controller.close();
    },
  });
}

function mockSystem1AndSystem2Fetch(
  system1ToolInput: Record<string, unknown>,
  replyText: string,
) {
  const originalFetch = globalThis.fetch;
  const mockFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    if (url.includes('localhost:9999/v1/messages')) {
      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'tool_use',
              name: 'process_event',
              input: system1ToolInput,
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
    if (url.includes('localhost:9998')) {
      return new Response(mockS2Stream(replyText), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    return originalFetch(input, init);
  });

  globalThis.fetch = mockFn as typeof fetch;
  return { restore: () => { globalThis.fetch = originalFetch; } };
}

describe('full-path user-anchor pipeline regression', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-user-anchor-pipeline-'));
    seedWorkspace(tmpDir);
    seedPresetWithAssistantPrefill(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps reactive full-path grounded on the user turn when authenticated upstream overlay is missing', async () => {
    const config = makeConfig(tmpDir);
    const pipeline = new Pipeline(config);
    const mocked = mockSystem1AndSystem2Fetch(
      {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.05, trust: 0.1, anxiety: 0.1, longing: 0.15 },
        cognitive_projection: 'The user wants me to act more concretely right now.',
        wi_expansion: [],
        impulse_narrative: '指尖停住了一瞬，然后决定直接接住这句话。',
        memory_consolidation: { should_save: false, summary: '' },
      },
      '那我就直接来。**她向前一步，把话接实了。**',
    );

    try {
      const event: CoordinatorEvent = {
        trigger: 'user_message',
        content: '一般，怎么没有些其他动作',
        timestamp: new Date().toISOString(),
        metadata: {
          user_name: '测试用户',
        },
      };

      const result = await pipeline.run(event);
      expect(result.trace_id).toBeTruthy();
      const trace = readTrace(tmpDir, result.trace_id!);
      expect(trace).toBeTruthy();
      expect(trace?.s1_input?.system).toContain('## Execute-First Intent Recognition');
      expect(trace?.s1_input?.messages[0]?.content).toContain('Relationship Runtime Context');
      expect(trace?.s1_input?.messages[0]?.content).toContain('"level":3');
      expect(trace?.s1_input?.messages[0]?.content).toContain('"effective_level":3');
      expect(trace?.s2_input?.messages.at(-1)?.role).toBe('user');
      expect(JSON.stringify(trace?.s2_input?.messages ?? [])).not.toContain('她抬起头，像是正要继续自己的话');
      expect((trace?.s2_input?.messages ?? []).filter((m) => m.role === 'user').map((m) => m.content).join('\n')).toContain('请在回复中自然地关注用户');
    } finally {
      mocked.restore();
    }
  });
});
