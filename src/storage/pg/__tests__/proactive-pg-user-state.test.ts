import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlanConfig } from '../../../types/actions.js';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import {
  applyUnansweredBudgetSuppression,
  enqueueClawtiProactiveMessage,
  getClawtiProactivePolicy,
  getClawtiProactiveStatus,
  getClawtiProactiveRuntimeState,
  listClawtiProactiveMessages,
  markClawtiProactiveRead,
  muteClawtiProactiveMessage,
  setClawtiProactiveTyping,
} from '../proactive-pg.js';

const baseConfig = {
  character_language: 'en',
  proactive_cooldown_emotion_hours: 4,
  proactive_cooldown_idle_hours: 8,
  proactive_cooldown_night_checkin_hours: 12,
  proactive_cooldown_commitment_due_hours: 2,
  proactive_quiet_hours_start: 23,
  proactive_quiet_hours_end: 7,
  proactive_quiet_hours_urgent_confidence: 0.92,
} as AlanConfig;

describe('proactive-pg user state', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('keeps proactive policy workspace-scoped', async () => {
    await getClawtiProactivePolicy({
      workspace_key: 'ws-1',
      config: baseConfig,
    });

    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        String(call[0]).includes('SELECT policy FROM clawti.alan_proactive_policy WHERE workspace_key = $1'),
      ),
    ).toBe(true);
  });

  it('stores proactive runtime by workspace and user', async () => {
    clawtiQueryOneMock.mockImplementation(async (text: string, params?: unknown[]) => {
      if (text.includes('FROM clawti.alan_proactive_user_runtime')) {
        if (params?.[0] === 'ws-1' && params?.[1] === 'user-a') {
          return { state: { is_typing: true } };
        }
        return null;
      }
      return null;
    });

    await (setClawtiProactiveTyping as unknown as (input: {
      workspace_key: string;
      user_id: string;
      typing: boolean;
    }) => Promise<void>)({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      typing: true,
    });

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_proactive_user_runtime'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_proactive_user_runtime'),
      ),
    ).toBe(false);

    const state = await (getClawtiProactiveRuntimeState as unknown as (
      workspaceKey: string,
      userId: string,
    ) => Promise<{ is_typing?: boolean }>)('ws-1', 'user-a');
    expect(state.is_typing).toBe(true);
  });

  it('stores proactive messages by workspace and user', async () => {
    await (enqueueClawtiProactiveMessage as unknown as (input: {
      workspace_key: string;
      user_id: string;
      message: {
        characterId: string;
        content: string;
        display_segments?: Array<{
          type: 'narration' | 'dialogue';
          content: string;
        }>;
      };
    }) => Promise<unknown>)({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      message: {
        characterId: 'char-1',
        content: 'hello there',
        display_segments: [{ type: 'dialogue', content: 'hello there' }],
      },
    });

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_proactive_user_messages'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] !== undefined && call[1][1] === 'ws-1' && call[1][2] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('display_segments')
        && Array.isArray(call[1])
        && call[1][12] === JSON.stringify([{ type: 'dialogue', content: 'hello there' }]),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_proactive_user_messages'),
      ),
    ).toBe(false);
  });

  it('parses stringified proactive message json fields from postgres rows', async () => {
    clawtiQueryMock.mockImplementation(async (text: string) => {
      if (text.includes('FROM clawti.alan_proactive_user_messages')) {
        return [{
          id: 'msg-a',
          character_id: 'char-1',
          content: 'for a',
          created_at: '2026-03-11T03:00:00.000Z',
          is_read: false,
          is_muted: false,
          trigger_metadata: JSON.stringify({ foo: 'bar', rich_payload: { kind: 'proactive_share' } }),
          goal_context: JSON.stringify({ userId: 'user-a' }),
          display_segments: JSON.stringify([
            { type: 'narration', content: '她轻轻笑了笑。' },
            { type: 'dialogue', content: '你来了。' },
          ]),
        }];
      }
      return [];
    });

    const rows = await listClawtiProactiveMessages({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });

    expect(rows[0]?.triggerMetadata).toEqual({ foo: 'bar', rich_payload: { kind: 'proactive_share' } });
    expect(rows[0]?.goalContext).toEqual({ userId: 'user-a' });
    expect(rows[0]?.richPayload).toEqual({ kind: 'proactive_share' });
    expect(rows[0]?.display_segments).toEqual([
      { type: 'narration', content: '她轻轻笑了笑。' },
      { type: 'dialogue', content: '你来了。' },
    ]);
  });

  it('suppresses proactive sends after two unanswered attempts until backoff is met', () => {
    const result = applyUnansweredBudgetSuppression({
      runtimeState: {
        last_user_reply_at: '2026-03-20T00:00:00.000Z',
        unanswered_proactive_count: 2,
        unanswered_window_start_at: '2026-03-20T00:00:00.000Z',
      },
      nowIso: '2026-03-20T12:00:00.000Z',
    });

    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/backoff_pending/i);
  });

  it('does not surface one user queue in another user queue', async () => {
    clawtiQueryMock.mockImplementation(async (text: string, params?: unknown[]) => {
      if (text.includes('FROM clawti.alan_proactive_user_messages')) {
        const workspaceKey = String(params?.[0] ?? '');
        const userId = String(params?.[1] ?? '');
        if (workspaceKey === 'ws-1' && userId === 'user-a') {
          return [{
            id: 'msg-a',
            character_id: 'char-1',
            content: 'for a',
            created_at: '2026-03-11T03:00:00.000Z',
            is_read: false,
            is_muted: false,
          }];
        }
        if (workspaceKey === 'ws-1' && userId === 'user-b') {
          return [{
            id: 'msg-b',
            character_id: 'char-1',
            content: 'for b',
            created_at: '2026-03-11T03:01:00.000Z',
            is_read: false,
            is_muted: false,
          }];
        }
      }
      return [];
    });

    const forUserA = await (listClawtiProactiveMessages as unknown as (input: {
      workspace_key: string;
      user_id: string;
      unread_only?: boolean;
      limit?: number;
    }) => Promise<Array<{ id: string; content: string }>>)({
      workspace_key: 'ws-1',
      user_id: 'user-a',
    });
    const forUserB = await (listClawtiProactiveMessages as unknown as (input: {
      workspace_key: string;
      user_id: string;
      unread_only?: boolean;
      limit?: number;
    }) => Promise<Array<{ id: string; content: string }>>)({
      workspace_key: 'ws-1',
      user_id: 'user-b',
    });

    expect(forUserA.map((row) => row.id)).toEqual(['msg-a']);
    expect(forUserB.map((row) => row.id)).toEqual(['msg-b']);
  });

  it('fails fast when proactive message reads omit user scope', async () => {
    await expect(listClawtiProactiveMessages({
      workspace_key: 'ws-1',
    })).rejects.toThrow(/user_id/i);

    await expect(getClawtiProactiveStatus({
      workspace_key: 'ws-1',
    })).rejects.toThrow(/user_id/i);

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('alan_proactive_messages'),
      ),
    ).toBe(false);
  });

  it('fails fast when proactive message writes omit user scope', async () => {
    await expect(enqueueClawtiProactiveMessage({
      workspace_key: 'ws-1',
      message: {
        characterId: 'char-1',
        content: 'hello there',
      },
    })).rejects.toThrow(/user_id/i);

    await expect(markClawtiProactiveRead({
      workspace_key: 'ws-1',
      id: 'msg-a',
    })).rejects.toThrow(/user_id/i);

    await expect(muteClawtiProactiveMessage({
      workspace_key: 'ws-1',
      id: 'msg-a',
    })).rejects.toThrow(/user_id/i);

    await expect(setClawtiProactiveTyping({
      workspace_key: 'ws-1',
      typing: true,
    })).rejects.toThrow(/user_id/i);

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('alan_proactive_messages')
        || String(call[0]).includes('alan_proactive_runtime'),
      ),
    ).toBe(false);
  });

  it('does not recreate legacy shared proactive tables during scoped operations', async () => {
    clawtiQueryMock.mockClear();

    await listClawtiProactiveMessages({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      limit: 10,
    });

    const executedSql = clawtiQueryMock.mock.calls.map((call) => String(call[0]));
    expect(executedSql.some((sql) =>
      sql.includes('CREATE TABLE IF NOT EXISTS clawti.alan_proactive_messages'),
    )).toBe(false);
  });
});
