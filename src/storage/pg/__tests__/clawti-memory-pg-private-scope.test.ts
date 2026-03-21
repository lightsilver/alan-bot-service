import { beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
}));

import { ClawtiStructuredMemoryPgStore } from '../clawti-memory-pg.js';

describe('clawti-memory-pg private scope', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
  });

  it('writes user-scoped append-only memory rows into the private table', () => {
    const store = new ClawtiStructuredMemoryPgStore('ws-1::user:user-a');
    store.ingest('remember this');

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_memory'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
  });

  it('writes private structured rows into explicit user tables', async () => {
    const store = new ClawtiStructuredMemoryPgStore('ws-1::user:user-a');
    await store.preload();
    clawtiQueryMock.mockClear();

    store.upsertFact('user.name', 'Alice', {
      updatedAt: '2026-03-11T01:00:00.000Z',
      source: 'test',
    });
    store.addEpisode('Met on the train platform.', {
      createdAt: '2026-03-11T01:01:00.000Z',
      source: 'test',
      tags: ['meeting'],
    });
    store.addAffectiveTrace('joy', 'Felt relieved after the call.', {
      createdAt: '2026-03-11T01:02:00.000Z',
      source: 'test',
    });
    store.addCommitment('Remind me about the ticket.', {
      createdAt: '2026-03-11T01:03:00.000Z',
      source: 'test',
    });

    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_memory_facts'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_memory_episodes'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_memory_affective_traces'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_private_memory_commitments'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_facts')
        || String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_episodes')
        || String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_affective_traces')
        || String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_commitments'),
      ),
    ).toBe(false);
  });

  it('loads private structured rows from explicit user tables instead of synthetic scope keys', async () => {
    clawtiQueryMock.mockImplementation(async (text: string, params?: unknown[]) => {
      if (text.includes('FROM clawti.alan_private_memory_facts')) {
        if (params?.[0] === 'ws-1' && params?.[1] === 'user-a') {
          return [{
            id: 1,
            key: 'user.name',
            value: 'Alice',
            confidence: 0.9,
            source: 'persisted',
            updated_at: '2026-03-11T01:00:00.000Z',
            expires_at: null,
          }];
        }
        return [];
      }
      if (text.includes('FROM clawti.alan_private_memory_episodes')) {
        return [];
      }
      if (text.includes('FROM clawti.alan_private_memory_affective_traces')) {
        return [];
      }
      if (text.includes('FROM clawti.alan_private_memory_commitments')) {
        return [];
      }
      if (text.includes('FROM clawti.alan_private_memory')) {
        return [];
      }
      return [];
    });

    const store = new ClawtiStructuredMemoryPgStore('ws-1::user:user-a');
    await store.preload();

    expect(store.listFacts({ limit: 10, includeExpired: true })).toContainEqual(
      expect.objectContaining({
        key: 'user.name',
        value: 'Alice',
      }),
    );
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_private_memory_facts')
        && Array.isArray(call[1])
        && call[1][0] === 'ws-1'
        && call[1][1] === 'user-a',
      ),
    ).toBe(true);
  });

  it('keeps legacy append-only bootstrap for private scope during transition', async () => {
    clawtiQueryMock.mockImplementation(async (text: string, params?: unknown[]) => {
      if (text.includes('FROM clawti.alan_private_memory_facts')) return [];
      if (text.includes('FROM clawti.alan_private_memory_episodes')) return [];
      if (text.includes('FROM clawti.alan_private_memory_affective_traces')) return [];
      if (text.includes('FROM clawti.alan_private_memory_commitments')) return [];
      if (text.includes('SELECT content, created_at FROM clawti.alan_private_memory')) {
        if (params?.[0] === 'ws-1' && params?.[1] === 'user-a') {
          return [{
            content: '用户叫小林。',
            created_at: '2026-03-11T01:10:00.000Z',
          }];
        }
        return [];
      }
      return [];
    });

    const store = new ClawtiStructuredMemoryPgStore('ws-1::user:user-a');
    await store.preload();

    expect(store.listFacts({ limit: 10, includeExpired: true })).toContainEqual(
      expect.objectContaining({
        key: 'user.name',
        value: '小林',
      }),
    );
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('SELECT content, created_at FROM clawti.alan_private_memory'),
      ),
    ).toBe(true);
  });
});
