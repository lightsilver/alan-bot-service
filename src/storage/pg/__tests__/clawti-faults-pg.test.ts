import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import { ClawtiFaultInjectionPgStore } from '../clawti-faults-pg.js';

describe('clawti-faults-pg', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('defaults to the empty fault state when no private row exists', async () => {
    const store = new ClawtiFaultInjectionPgStore('ws-1::user:user-a');
    const state = await store.preload();

    expect(state).toEqual({
      enabled: false,
      force_s1_degraded: false,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 0,
      force_decision: null,
      force_reply_text: null,
    });
    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_private_fault_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_fault_state'),
      ),
    ).toBe(false);
  });

  it('normalizes stored private rows and persists patched state back to the private table', async () => {
    clawtiQueryOneMock.mockResolvedValueOnce({
      state: {
        enabled: true,
        force_s1_degraded: true,
        extra_latency_ms: 20_000,
        force_reply_text: '  canned  ',
      },
    });

    const store = new ClawtiFaultInjectionPgStore('ws-1::user:user-a');
    await store.preload();
    const next = await store.set({
      force_s2_degraded: true,
      force_decision: 'reply',
    });

    expect(next).toEqual({
      enabled: true,
      force_s1_degraded: true,
      force_s2_degraded: true,
      disable_wi: false,
      extra_latency_ms: 15000,
      force_decision: 'reply',
      force_reply_text: 'canned',
    });
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_fault_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_fault_state'),
      ),
    ).toBe(false);
  });

  it('keeps workspace-scoped fallback callers on the legacy table', async () => {
    clawtiQueryOneMock.mockResolvedValueOnce({
      state: JSON.stringify({
        enabled: true,
        disable_wi: true,
      }),
    });

    const store = new ClawtiFaultInjectionPgStore('ws-1');
    await store.preload();
    const next = await store.reset();

    expect(next.enabled).toBe(false);
    expect(next.disable_wi).toBe(false);
    expect(next.force_reply_text).toBeNull();
    expect(
      clawtiQueryOneMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_fault_injection_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_fault_injection_state'),
      ),
    ).toBe(true);
  });

  it('loads separate private fault rows for different users on the same workspace', async () => {
    clawtiQueryOneMock.mockImplementation(async (text: string, params?: unknown[]) => {
      if (!text.includes('clawti.alan_private_fault_state')) {
        return null;
      }
      const workspaceKey = String(params?.[0] ?? '');
      const userId = String(params?.[1] ?? '');
      if (workspaceKey !== 'ws-1') {
        return null;
      }
      if (userId === 'user-a') {
        return {
          state: {
            enabled: true,
            force_reply_text: 'reply-a',
          },
        };
      }
      if (userId === 'user-b') {
        return {
          state: {
            disable_wi: true,
            force_reply_text: 'reply-b',
          },
        };
      }
      return null;
    });

    const storeA = new ClawtiFaultInjectionPgStore('ws-1::user:user-a');
    const storeB = new ClawtiFaultInjectionPgStore('ws-1::user:user-b');

    const stateA = await storeA.preload();
    const stateB = await storeB.preload();

    expect(stateA.enabled).toBe(true);
    expect(stateA.force_reply_text).toBe('reply-a');
    expect(stateB.disable_wi).toBe(true);
    expect(stateB.force_reply_text).toBe('reply-b');
    expect(
      clawtiQueryOneMock.mock.calls.filter((call) =>
        String(call[0]).includes('clawti.alan_private_fault_state'),
      ),
    ).toHaveLength(2);
  });
});
