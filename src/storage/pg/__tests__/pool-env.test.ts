import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const poolCtorMock = vi.fn();
const onMock = vi.fn();

vi.mock('pg', () => ({
  default: {
    Pool: class FakePool {
      constructor(options: unknown) {
        poolCtorMock(options);
      }

      query = vi.fn(async () => ({ rows: [] }));
      end = vi.fn(async () => undefined);
      on = onMock;
    },
  },
}));

describe('pg pool env fallback', () => {
  beforeEach(() => {
    poolCtorMock.mockReset();
    onMock.mockClear();
    delete process.env.ALAN_PG_URL;
    delete process.env.CLAWTI_PG_URL;
    delete process.env.SOULVAI_PG_URL;
    vi.resetModules();
  });

  afterEach(() => {
    delete process.env.ALAN_PG_URL;
    delete process.env.CLAWTI_PG_URL;
    delete process.env.SOULVAI_PG_URL;
  });

  it('clawti pool falls back to ALAN_PG_URL', async () => {
    process.env.ALAN_PG_URL = 'postgresql://example.supabase.com/postgres?sslmode=no-verify';

    const { getClawtiPool } = await import('../clawti-pool.js');
    getClawtiPool();

    expect(poolCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgresql://example.supabase.com/postgres?sslmode=no-verify',
      }),
    );
  });

  it('shared pool falls back to CLAWTI_PG_URL when soulvai url is absent', async () => {
    process.env.CLAWTI_PG_URL = 'postgresql://fallback.example/postgres';

    const { getPgPool } = await import('../pool.js');
    getPgPool();

    expect(poolCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgresql://fallback.example/postgres',
      }),
    );
  });
});
