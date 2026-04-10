import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pipeline, buildIdentityStateQueryReply, isIdentityStateQuery, resolveEffectiveUserName } from '../pipeline.js';
import type { CoordinatorEvent } from '../types.js';
import type { AlanConfig } from '../../types/actions.js';
import { DEFAULT_WI_ACTIVATION_THRESHOLD, DEFAULT_WI_WEIGHTS } from '../../types/actions.js';
import { StructuredMemoryStore } from '../../memory/store.js';
import { initDatabase } from '../../storage/database.js';

let tmpDir: string;
let db: ReturnType<typeof initDatabase>;
let memoryStore: StructuredMemoryStore;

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
  };
}

function seedWorkspace(dir: string): void {
  fs.mkdirSync(path.join(dir, 'internal'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'IDENTITY.md'),
    '# Identity\nName: 顾时礼\nPersonality: 冷静，直接。\n',
  );
}

describe('identity state query helpers', () => {
  it.each([
    '你知道我叫什么吗',
    '你记得我名字吗',
    '你刚刚为什么这么叫我',
    '谁是 illy',
    'do you remember my name?',
  ])('detects identity state query: %s', (text) => {
    expect(isIdentityStateQuery(text, text.includes('do you') ? 'en' : 'zh')).toBe(true);
  });

  it('prefers memory user.name over metadata.user_name', () => {
    expect(resolveEffectiveUserName(
      [
        {
          id: 1,
          key: 'user.name',
          value: '小林',
          confidence: 0.9,
          source: 'conversation',
          updated_at: '2026-04-11T00:00:00.000Z',
          expires_at: null,
        },
      ],
      { user_name: ' illy ' },
    )).toBe('小林');
  });

  it('builds a direct no-follow-up reply from known state', () => {
    const reply = buildIdentityStateQueryReply('你知道我叫什么吗', 'illy', 'zh');
    expect(reply).toContain('illy');
    expect(reply).not.toContain('？');
    expect(reply).not.toContain('?');
  });
});

describe('identity state query pipeline shortcut', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-identity-query-'));
    seedWorkspace(tmpDir);
    db = initDatabase(tmpDir);
    memoryStore = new StructuredMemoryStore(db);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('answers from memory and skips System 2 for name queries', async () => {
    memoryStore.ingest('用户叫小林。');

    const originalFetch = globalThis.fetch;
    const mockFn = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (url.includes('localhost:9999/v1/messages')) {
        return new Response(
          JSON.stringify({
            content: [
              {
                type: 'tool_use',
                name: 'process_event',
                input: {
                  event_classification: { type: 'user_message', importance: 0.5 },
                  emotional_interpretation: {},
                  cognitive_projection: 'Need to answer a direct identity-state question.',
                  wi_expansion: [],
                  impulse_narrative: '先把这个状态问题答清楚。',
                  memory_consolidation: { should_save: false, summary: '' },
                },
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
        throw new Error('System 2 should not run for identity state queries');
      }
      return originalFetch(input);
    });
    vi.stubGlobal('fetch', mockFn as typeof fetch);

    const pipeline = new Pipeline(makeConfig(tmpDir), undefined, undefined, undefined, memoryStore);
    const event: CoordinatorEvent = {
      trigger: 'user_message',
      content: '你知道我叫什么吗',
      timestamp: new Date().toISOString(),
      metadata: {
        user_name: ' illy ',
      },
    };

    const result = await pipeline.run(event);

    expect(result.decision).toBe('reply');
    expect(result.reply).toContain('小林');
    expect(mockFn.mock.calls.some((call) => {
      const url = typeof call[0] === 'string'
        ? call[0]
        : call[0] instanceof URL
          ? call[0].href
          : (call[0] as Request).url;
      return url.includes('localhost:9998');
    })).toBe(false);
  });
});
