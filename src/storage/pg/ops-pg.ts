import pg from 'pg';

const { Pool } = pg;

let pool: pg.Pool | null = null;
const QUERY_RETRY_ATTEMPTS = 2;

function resolveConnectionString(): string | null {
  const candidates = [
    process.env.ALAN_PG_URL,
    process.env.CLAWTI_PG_URL,
    process.env.SOULVAI_PG_URL,
  ];
  for (const value of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

export function hasOpsPg(): boolean {
  return resolveConnectionString() !== null;
}

export function getOpsPool(): pg.Pool {
  if (!pool) {
    const connectionString = resolveConnectionString();
    if (!connectionString) {
      throw new Error('ALAN_PG_URL or CLAWTI_PG_URL or SOULVAI_PG_URL is required for ops PG store');
    }
    const needsSsl = connectionString.includes('supabase.com') || connectionString.includes('sslmode=');
    pool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    pool.on('error', (err) => {
      console.warn(
        `[alan-ops-pg] pool client error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
  return pool;
}

export async function opsQuery<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= QUERY_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const result = await getOpsPool().query(text, params);
      return result.rows as T[];
    } catch (err) {
      lastError = err;
      if (attempt >= QUERY_RETRY_ATTEMPTS || !isRetryablePgError(err)) {
        throw err;
      }
      console.warn(
        `[alan-ops-pg] retrying query after transient error (attempt ${attempt}/${QUERY_RETRY_ATTEMPTS}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
  throw lastError;
}

export async function opsQueryOne<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T | null> {
  const rows = await opsQuery<T>(text, params);
  return rows[0] ?? null;
}

export async function closeOpsPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

function isRetryablePgError(err: unknown): boolean {
  if (!err) return false;
  const message = err instanceof Error ? err.message : String(err);
  const cause = typeof err === 'object' && err && 'cause' in err
    ? String((err as { cause?: unknown }).cause ?? '')
    : '';
  return /connection terminated/i.test(message)
    || /connection terminated/i.test(cause)
    || /timeout/i.test(message)
    || /timeout/i.test(cause)
    || /econnreset/i.test(message)
    || /econnreset/i.test(cause)
    || /ssl routines/i.test(message)
    || /ssl routines/i.test(cause)
    || /bad record mac/i.test(message)
    || /bad record mac/i.test(cause);
}
