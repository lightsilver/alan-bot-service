import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.fn();
const poolCtorMock = vi.fn();

vi.mock('pg', () => ({
  default: {
    Pool: class FakePool {
      constructor(options: unknown) {
        poolCtorMock(options);
      }

      query = queryMock;
      end = vi.fn(async () => undefined);
    },
  },
}));

describe('shared pg query retry', () => {
  beforeEach(() => {
    vi.resetModules();
    poolCtorMock.mockReset();
    queryMock.mockReset();
    delete process.env.ALAN_PG_URL;
    delete process.env.CLAWTI_PG_URL;
    delete process.env.SOULVAI_PG_URL;
  });

  afterEach(() => {
    delete process.env.ALAN_PG_URL;
    delete process.env.CLAWTI_PG_URL;
    delete process.env.SOULVAI_PG_URL;
  });

  it('ops-pg retries once on transient timeout errors', async () => {
    process.env.ALAN_PG_URL = 'postgresql://ops.example/postgres';
    queryMock
      .mockRejectedValueOnce(new Error('Connection terminated due to connection timeout'))
      .mockResolvedValueOnce({ rows: [{ ok: true }] });

    const { opsQuery } = await import('../ops-pg.js');
    const rows = await opsQuery('select 1', []);

    expect(rows).toEqual([{ ok: true }]);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it('shared soulvai pg pool retries once on transient timeout errors', async () => {
    process.env.ALAN_PG_URL = 'postgresql://shared.example/postgres';
    queryMock
      .mockRejectedValueOnce(new Error('Connection terminated unexpectedly'))
      .mockResolvedValueOnce({ rows: [{ ok: true }] });

    const { query } = await import('../pool.js');
    const rows = await query('select 1', []);

    expect(rows).toEqual([{ ok: true }]);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });
});
