import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.fn();
const endMock = vi.fn(async () => undefined);
const onMock = vi.fn();
const poolCtorMock = vi.fn();

vi.mock('pg', () => ({
  default: {
    Pool: class FakePool {
      constructor(options: unknown) {
        poolCtorMock(options);
      }

      query = queryMock;
      end = endMock;
      on = onMock;
    },
  },
}));

describe('clawti-pool retry', () => {
  beforeEach(() => {
    vi.resetModules();
    poolCtorMock.mockReset();
    queryMock.mockReset();
    endMock.mockClear();
    onMock.mockClear();
    process.env.CLAWTI_PG_URL = 'postgresql://retry.example/postgres';
  });

  afterEach(() => {
    delete process.env.CLAWTI_PG_URL;
  });

  it('retries once on transient connection termination errors', async () => {
    queryMock
      .mockRejectedValueOnce(new Error('Connection terminated due to connection timeout'))
      .mockResolvedValueOnce({ rows: [{ ok: true }] });

    const { clawtiQuery } = await import('../clawti-pool.js');
    const rows = await clawtiQuery('select 1', []);

    expect(rows).toEqual([{ ok: true }]);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });
});
