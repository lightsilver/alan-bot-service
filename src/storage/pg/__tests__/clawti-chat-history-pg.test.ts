import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
}));

import { ClawtiChatHistoryPgStoreAsync } from '../clawti-chat-history-pg.js';

describe('ClawtiChatHistoryPgStoreAsync', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
  });

  it('preloads real session ids and returns recent messages scoped to the active session', async () => {
    clawtiQueryMock.mockResolvedValue([
      {
        id: 'm-2',
        session_id: 'session-b',
        role: 'assistant',
        content: 'reply b',
        created_at: '2026-03-09T10:01:00.000Z',
      },
      {
        id: 'm-1',
        session_id: 'session-b',
        role: 'user',
        content: 'hello b',
        created_at: '2026-03-09T10:00:00.000Z',
      },
      {
        id: 'm-0',
        session_id: 'session-a',
        role: 'assistant',
        content: 'older reply',
        created_at: '2026-03-09T09:00:00.000Z',
      },
    ]);

    const store = new ClawtiChatHistoryPgStoreAsync();
    await store.preload('ws-1', 'user-a', 50);

    const recent = store.getRecent('session-b', 10);
    expect(recent).toHaveLength(2);
    expect(recent[0]?.content).toBe('hello b');
    expect(recent[1]?.content).toBe('reply b');
    expect(store.getOrCreateSession(new Date().toISOString(), 1)).toBe('session-b');
  });

  it('rotates to a new session id when the timeout window has expired', async () => {
    clawtiQueryMock.mockResolvedValue([
      {
        id: 'm-1',
        session_id: 'session-old',
        role: 'assistant',
        content: 'older reply',
        created_at: '2026-03-09T08:00:00.000Z',
      },
    ]);

    const store = new ClawtiChatHistoryPgStoreAsync();
    await store.preload('ws-1', 'user-a', 50);

    const nextSession = store.getOrCreateSession('2026-03-09T08:00:00.000Z', 1);
    expect(nextSession).not.toBe('session-old');
    expect(nextSession).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('rebuilds session summaries from cached messages', () => {
    const store = new ClawtiChatHistoryPgStoreAsync();
    store.setCacheDirectly('ws-1', [
      {
        id: 0,
        session_id: 'session-a',
        role: 'user',
        content: 'hello a',
        timestamp: '2026-03-09T09:00:00.000Z',
      },
      {
        id: 1,
        session_id: 'session-a',
        role: 'assistant',
        content: 'reply a',
        timestamp: '2026-03-09T09:00:05.000Z',
      },
      {
        id: 2,
        session_id: 'session-b',
        role: 'user',
        content: 'hello b',
        timestamp: '2026-03-09T10:00:00.000Z',
      },
    ]);

    expect(store.listSessions(5)).toEqual([
      {
        session_id: 'session-b',
        last_message: '2026-03-09T10:00:00.000Z',
        message_count: 1,
      },
      {
        session_id: 'session-a',
        last_message: '2026-03-09T09:00:05.000Z',
        message_count: 2,
      },
    ]);
  });

  it('scopes product preload to an explicit session id when provided', async () => {
    clawtiQueryMock.mockResolvedValue([
      {
        id: 'm-11',
        session_id: 'session-b',
        role: 'assistant',
        content: 'reply b',
        created_at: '2026-03-09T10:01:00.000Z',
      },
      {
        id: 'm-10',
        session_id: 'session-b',
        role: 'user',
        content: 'hello b',
        created_at: '2026-03-09T10:00:00.000Z',
      },
    ]);

    const store = new ClawtiChatHistoryPgStoreAsync();
    await store.preload('ws-1', 'user-a', 50, {
      sessionId: 'session-b',
      historySource: 'product',
    });

    expect(clawtiQueryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = clawtiQueryMock.mock.calls[0] ?? [];
    expect(sql).toContain('AND c.id = $4');
    expect(params).toEqual(['ws-1', 50, 'user-a', 'session-b']);

    const recent = store.getRecent('session-b', 10);
    expect(recent).toHaveLength(2);
    expect(recent[0]?.content).toBe('hello b');
    expect(recent[1]?.content).toBe('reply b');
    expect(store.getOrCreateSession(new Date().toISOString(), 1)).toBe('session-b');
  });

  it('normalizes visual-share markdown into model-readable history text', async () => {
    clawtiQueryMock.mockResolvedValue([
      {
        id: 'm-2',
        session_id: 'session-b',
        role: 'assistant',
        content:
          'I found this one from a quiet cafe evening, and it still feels a lot like my mood right now.\n\n![photo](https://example.com/cafe.jpg)',
        created_at: '2026-03-09T10:01:00.000Z',
      },
    ]);

    const store = new ClawtiChatHistoryPgStoreAsync();
    await store.preload('ws-1', 'user-a', 50);

    const recent = store.getRecent('session-b', 10);
    expect(recent).toHaveLength(1);
    expect(recent[0]?.content).toBe(
      '[Shared photo] I found this one from a quiet cafe evening, and it still feels a lot like my mood right now.'
    );
  });
});
