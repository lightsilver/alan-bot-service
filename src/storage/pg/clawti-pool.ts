/**
 * Clawti PostgreSQL connection pool.
 * Separate from soulvai's pool — activated by CLAWTI_PG_URL env var.
 * Same API shape as pool.ts for consistency.
 */

import pg from 'pg';

const { Pool } = pg;

let pool: pg.Pool | null = null;
let cachedConnectionString: string | null = null;
let cachedSchemaName: string | null = null;
let cachedEnvSchemaName: string | null = null;
const QUERY_RETRY_ATTEMPTS = 3;
let consecutivePoolErrors = 0;
const POOL_RESET_THRESHOLD = 3;

function resolveConnectionString(): string | null {
  const candidates = [
    process.env.SS_PG_URL,
    process.env.CLAWTI_PG_URL,
    process.env.ALAN_PG_URL,
  ];
  for (const value of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function validateSchemaName(schemaName: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error(`Invalid CLAWTI schema name: ${schemaName}`);
  }
  return schemaName;
}

export function resolveClawtiSchemaName(connectionString: string): string {
  const ssEnvSchema = process.env.SS_PG_SCHEMA?.trim();
  if (ssEnvSchema) {
    return validateSchemaName(ssEnvSchema);
  }

  const envSchema = process.env.CLAWTI_PG_SCHEMA?.trim();
  if (envSchema) {
    return validateSchemaName(envSchema);
  }

  try {
    const url = new URL(connectionString);
    const schemaFromUrl = url.searchParams.get('schema')?.trim();
    if (schemaFromUrl) {
      return validateSchemaName(schemaFromUrl);
    }
  } catch {
    // Fall back to the canonical default when the URL cannot be parsed.
  }

  console.warn('[clawti-pg] schema not configured; defaulting to canonical ss schema');
  return 'ss';
}

export function getClawtiSchemaName(): string {
  const connectionString = resolveConnectionString();
  if (!connectionString) {
    throw new Error('CLAWTI_PG_URL or ALAN_PG_URL env var is required for clawti storage adapter');
  }

  const envSchema =
    process.env.SS_PG_SCHEMA?.trim()
    ?? process.env.CLAWTI_PG_SCHEMA?.trim()
    ?? null;
  if (
    !cachedSchemaName
    || cachedConnectionString !== connectionString
    || cachedEnvSchemaName !== envSchema
  ) {
    cachedSchemaName = resolveClawtiSchemaName(connectionString);
    cachedConnectionString = connectionString;
    cachedEnvSchemaName = envSchema;
    if (cachedSchemaName !== 'ss') {
      console.warn(`[clawti-pg] non-canonical schema configured: ${cachedSchemaName}`);
    }
  }
  return cachedSchemaName;
}

export function rewriteClawtiSchema(
  text: string,
  schemaName = getClawtiSchemaName(),
): string {
  if (!text.includes('clawti.')) {
    return text;
  }
  return text.replace(/\bclawti\./g, `${schemaName}.`);
}

function createPool(): pg.Pool {
  const connectionString = resolveConnectionString();
  if (!connectionString) {
    throw new Error('CLAWTI_PG_URL or ALAN_PG_URL env var is required for clawti storage adapter');
  }
  // Strip sslmode= from URL to avoid conflicts with the explicit ssl option
  const cleanedConnectionString = connectionString.replace(/[?&]sslmode=[^&]*/g, (match) =>
    match.startsWith('?') ? '?' : '',
  ).replace(/\?$/, '').replace(/\?&/, '?');
  const needsSsl = connectionString.includes('supabase.com') || connectionString.includes('sslmode=');
  const newPool = new Pool({
    connectionString: cleanedConnectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  // CRITICAL: attach error handler immediately to prevent unhandled 'error' events
  // from crashing the process when idle pool connections encounter SSL/network errors
  newPool.on('error', (err) => {
    consecutivePoolErrors += 1;
    console.warn(
      `[clawti-pg] pool client error (${consecutivePoolErrors}): ${err instanceof Error ? err.message : String(err)}`,
    );
    // When errors cascade, proactively drain the pool so next query gets fresh connections
    if (consecutivePoolErrors >= POOL_RESET_THRESHOLD) {
      console.warn('[clawti-pg] too many consecutive pool errors, resetting pool');
      resetPool();
    }
  });
  return newPool;
}

function resetPool(): void {
  if (pool) {
    const stalePool = pool;
    pool = null;
    consecutivePoolErrors = 0;
    // End stale pool in background — don't block callers
    stalePool.end().catch((err) => {
      console.warn('[clawti-pg] error ending stale pool:', err instanceof Error ? err.message : String(err));
    });
  }
}

export function getClawtiPool(): pg.Pool {
  if (!pool) {
    pool = createPool();
    consecutivePoolErrors = 0;
  }
  return pool;
}

export async function clawtiQuery<T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= QUERY_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const result = await getClawtiPool().query(
        rewriteClawtiSchema(text),
        params,
      );
      consecutivePoolErrors = 0;
      return result.rows as T[];
    } catch (err) {
      lastError = err;
      if (attempt >= QUERY_RETRY_ATTEMPTS || !isRetryablePgError(err)) {
        throw err;
      }
      console.warn(
        `[clawti-pg] retrying query after transient error (attempt ${attempt}/${QUERY_RETRY_ATTEMPTS}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      // Reset pool before retry so we get fresh connections
      resetPool();
    }
  }
  throw lastError;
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
  cachedConnectionString = null;
  cachedSchemaName = null;
  cachedEnvSchemaName = null;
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
