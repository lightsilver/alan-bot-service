/**
 * Clawti PostgreSQL connection pool.
 * Separate from soulvai's pool — activated by CLAWTI_PG_URL env var.
 * Same API shape as pool.ts for consistency.
 */

import pg from 'pg';

const { Pool } = pg;

let pool: pg.Pool | null = null;

export function getClawtiPool(): pg.Pool {
  if (!pool) {
    const connectionString = process.env.CLAWTI_PG_URL;
    if (!connectionString) {
      throw new Error('CLAWTI_PG_URL env var is required for clawti storage adapter');
    }
    // Detect SSL from connection string (Supabase pooler requires SSL)
    const needsSsl = connectionString.includes('supabase.com') || connectionString.includes('sslmode=');
    pool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30_000,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
  }
  return pool;
}

export async function clawtiQuery<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const result = await getClawtiPool().query(text, params);
  return result.rows as T[];
}

export async function clawtiQueryOne<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T | null> {
  const rows = await clawtiQuery<T>(text, params);
  return rows[0] ?? null;
}

export async function closeClawtiPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
