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
});
