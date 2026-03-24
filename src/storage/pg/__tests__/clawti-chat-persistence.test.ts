import { afterEach, describe, expect, it, vi } from 'vitest';

import { closeClawtiPool } from '../clawti-pool.js';
import {
  persistClawtiChatTurn,
  persistClawtiProactiveTurn,
} from '../clawti-chat-persistence.js';

describe('persistClawtiChatTurn', () => {
  const originalClawtiPgUrl = process.env.CLAWTI_PG_URL;
  const originalClawtiPgSchema = process.env.CLAWTI_PG_SCHEMA;

  afterEach(async () => {
    if (originalClawtiPgUrl === undefined) {
      delete process.env.CLAWTI_PG_URL;
    } else {
      process.env.CLAWTI_PG_URL = originalClawtiPgUrl;
    }
    if (originalClawtiPgSchema === undefined) {
      delete process.env.CLAWTI_PG_SCHEMA;
    } else {
      process.env.CLAWTI_PG_SCHEMA = originalClawtiPgSchema;
    }
    await closeClawtiPool();
  });

  it('upserts the conversation row and inserts both user and assistant messages', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValue({ rows: [] });

    const resolved = await persistClawtiChatTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'user-a',
      sessionId: 'session-1',
      sessionTimeoutHours: 12,
      userMessage: 'hello there',
      userTimestamp: '2026-03-09T10:00:00.000Z',
      assistantMessage: 'hello back',
      assistantTimestamp: '2026-03-09T10:00:02.000Z',
      assistantModel: 'Qwen/Qwen3-32B',
      assistantDisplaySegments: [{ type: 'dialogue', content: 'hello back' }],
      inputTokens: 111,
      outputTokens: 22,
      traceId: 'trace-1',
    });

    expect(resolved).toBe('session-1');
    expect(query).toHaveBeenCalledTimes(5);
    expect(query.mock.calls[0]?.[0]).toContain('FROM clawti.vibe_agent');
    expect(query.mock.calls[1]?.[0]).toContain('FROM clawti.vibe_conversation');
    expect(query.mock.calls[2]?.[0]).toContain('INSERT INTO clawti.vibe_conversation');
    expect(query.mock.calls[2]?.[1]).toEqual([
      'session-1',
      'user-a',
      'agent-1',
      'hello there',
      '2026-03-09T10:00:02.000Z',
      '2026-03-09T10:00:00.000Z',
      '2026-03-09T10:00:02.000Z',
    ]);
    expect(query.mock.calls[3]?.[0]).toContain('INSERT INTO clawti.vibe_message');
    expect(query.mock.calls[3]?.[1]?.[1]).toBe('session-1');
    expect(query.mock.calls[3]?.[1]?.[2]).toBe('user');
    expect(query.mock.calls[4]?.[1]).toEqual([
      expect.any(String),
      'session-1',
      'assistant',
      'hello back',
      JSON.stringify([{ type: 'dialogue', content: 'hello back' }]),
      'Qwen/Qwen3-32B',
      111,
      22,
      null,
      'trace-1',
      '2026-03-09T10:00:02.000Z',
    ]);
  });

  it('ensures guest users exist before persisting chat conversations', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValue({ rows: [] });

    await persistClawtiChatTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'guest_user_a',
      sessionId: 'session-1',
      sessionTimeoutHours: 12,
      userMessage: 'hello there',
      userTimestamp: '2026-03-09T10:00:00.000Z',
      assistantMessage: 'hello back',
      assistantTimestamp: '2026-03-09T10:00:02.000Z',
    });

    expect(query.mock.calls[1]?.[0]).toContain('INSERT INTO clawti."user"');
    expect(query.mock.calls[1]?.[1]).toEqual([
      'guest_user_a',
      'Guest User',
      'guest_user_a@guest.soulvai.local',
      'guest_user_a@guest.soulvai.local',
      false,
      null,
      '2026-03-09T10:00:00.000Z',
      '2026-03-09T10:00:00.000Z',
      'guest',
      false,
      null,
      null,
      null,
      null,
    ]);
    expect(query.mock.calls[2]?.[0]).toContain('FROM clawti.vibe_conversation');
  });

  it('throws when the workspace has no mapped vibe_agent row', async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });

    await expect(
      persistClawtiChatTurn({ query } as any, {
        workspaceKey: 'ws-missing',
        userId: 'user-a',
        sessionId: 'session-1',
        sessionTimeoutHours: 12,
        userMessage: 'hello',
        userTimestamp: '2026-03-09T10:00:00.000Z',
      }),
    ).rejects.toThrow('No clawti.vibe_agent found');
  });

  it('reuses the latest active session within the timeout window', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValueOnce({ rows: [{
        id: 'session-existing',
        last_message_at: '2026-03-09T10:05:00.000Z',
        updated_at: '2026-03-09T10:05:00.000Z',
      }] })
      .mockResolvedValue({ rows: [] });

    const resolved = await persistClawtiChatTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'user-a',
      sessionId: 'session-new',
      sessionTimeoutHours: 12,
      userMessage: 'follow-up',
      userTimestamp: '2026-03-09T10:06:00.000Z',
      assistantMessage: 'ack',
      assistantTimestamp: '2026-03-09T10:06:01.000Z',
    });

    expect(resolved).toBe('session-existing');
    expect(query.mock.calls[2]?.[1]?.[0]).toBe('session-existing');
    expect(query.mock.calls[3]?.[1]?.[1]).toBe('session-existing');
    expect(query.mock.calls[4]?.[1]?.[1]).toBe('session-existing');
  });

  it('rewrites persistence queries to the configured PG schema', async () => {
    process.env.CLAWTI_PG_URL = 'postgres://example.invalid/db?schema=soulvai2';
    delete process.env.CLAWTI_PG_SCHEMA;

    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValue({ rows: [] });

    await persistClawtiChatTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'user-a',
      sessionId: 'session-1',
      sessionTimeoutHours: 12,
      userMessage: 'hello there',
      userTimestamp: '2026-03-09T10:00:00.000Z',
      assistantMessage: 'hello back',
      assistantTimestamp: '2026-03-09T10:00:02.000Z',
    });

    expect(query.mock.calls[0]?.[0]).toContain('FROM soulvai2.vibe_agent');
    expect(query.mock.calls[1]?.[0]).toContain('FROM soulvai2.vibe_conversation');
    expect(query.mock.calls[2]?.[0]).toContain('INSERT INTO soulvai2.vibe_conversation');
    expect(query.mock.calls[3]?.[0]).toContain('INSERT INTO soulvai2.vibe_message');
    expect(query.mock.calls[4]?.[0]).toContain('INSERT INTO soulvai2.vibe_message');
  });

  it('persists proactive turns without inserting a fake user message', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValueOnce({ rows: [{
        id: 'session-existing',
        last_message_at: '2026-03-09T10:05:00.000Z',
        updated_at: '2026-03-09T10:05:00.000Z',
      }] })
      .mockResolvedValue({ rows: [] });

    const resolved = await persistClawtiProactiveTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'user-a',
      sessionId: 'session-new',
      sessionTimeoutHours: 12,
      proactiveMessage: 'I wanted to show you this view.',
      proactiveTimestamp: '2026-03-09T10:06:00.000Z',
      proactiveModel: 'proactive',
      proactiveDisplaySegments: [{ type: 'dialogue', content: 'I wanted to show you this view.' }],
      traceId: 'trace-proactive-1',
      metadata: {
        source: 'proactive',
        trigger_type: 'idle',
      },
    });

    expect(resolved).toBe('session-existing');
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls[0]?.[0]).toContain('FROM clawti.vibe_agent');
    expect(query.mock.calls[1]?.[0]).toContain('FROM clawti.vibe_conversation');
    expect(query.mock.calls[2]?.[0]).toContain('INSERT INTO clawti.vibe_conversation');
    expect(query.mock.calls[3]?.[0]).toContain('INSERT INTO clawti.vibe_message');
    expect(query.mock.calls[3]?.[1]?.[2]).toBe('assistant');
    expect(query.mock.calls[3]?.[1]?.[3]).toBe('I wanted to show you this view.');
    expect(query.mock.calls[3]?.[1]?.[4]).toEqual(JSON.stringify([{ type: 'dialogue', content: 'I wanted to show you this view.' }]));
  });

  it('ensures guest users exist before persisting proactive conversations', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'agent-1' }] })
      .mockResolvedValue({ rows: [] });

    await persistClawtiProactiveTurn({ query } as any, {
      workspaceKey: 'ws-1',
      userId: 'guest_user_a',
      sessionId: 'session-new',
      sessionTimeoutHours: 12,
      proactiveMessage: 'You crossed my mind.',
      proactiveTimestamp: '2026-03-09T10:06:00.000Z',
      proactiveDisplaySegments: [{ type: 'dialogue', content: 'You crossed my mind.' }],
    });

    expect(query.mock.calls[1]?.[0]).toContain('INSERT INTO clawti."user"');
    expect(query.mock.calls[1]?.[1]).toEqual([
      'guest_user_a',
      'Guest User',
      'guest_user_a@guest.soulvai.local',
      'guest_user_a@guest.soulvai.local',
      false,
      null,
      '2026-03-09T10:06:00.000Z',
      '2026-03-09T10:06:00.000Z',
      'guest',
      false,
      null,
      null,
      null,
      null,
    ]);
    expect(query.mock.calls[2]?.[0]).toContain('FROM clawti.vibe_conversation');
  });
});
