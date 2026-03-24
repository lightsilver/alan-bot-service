import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeClawtiPool,
  getClawtiSchemaName,
  resolveClawtiSchemaName,
  rewriteClawtiSchema,
} from '../clawti-pool.js';

const ORIGINAL_PG_URL = process.env.CLAWTI_PG_URL;
const ORIGINAL_PG_SCHEMA = process.env.CLAWTI_PG_SCHEMA;

beforeEach(() => {
  delete process.env.CLAWTI_PG_URL;
  delete process.env.CLAWTI_PG_SCHEMA;
});

afterEach(async () => {
  if (ORIGINAL_PG_URL === undefined) {
    delete process.env.CLAWTI_PG_URL;
  } else {
    process.env.CLAWTI_PG_URL = ORIGINAL_PG_URL;
  }

  if (ORIGINAL_PG_SCHEMA === undefined) {
    delete process.env.CLAWTI_PG_SCHEMA;
  } else {
    process.env.CLAWTI_PG_SCHEMA = ORIGINAL_PG_SCHEMA;
  }

  vi.restoreAllMocks();
  await closeClawtiPool();
});

describe('clawti pool schema selection', () => {
  it('defaults to the canonical soulvai2 schema', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify',
      ),
    ).toBe('soulvai2');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[clawti-pg] schema not configured; defaulting to canonical soulvai2 schema',
    );
  });

  it('reads schema from the connection string when configured', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2',
      ),
    ).toBe('soulvai2');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('prefers CLAWTI_PG_SCHEMA over the URL query parameter', () => {
    process.env.CLAWTI_PG_SCHEMA = 'workspace_beta';

    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2',
      ),
    ).toBe('workspace_beta');
  });

  it('rewrites hardcoded clawti-qualified SQL to soulvai2 when schema is implicit', () => {
    process.env.CLAWTI_PG_URL =
      'postgresql://user:pass@host:5432/db?sslmode=no-verify';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(getClawtiSchemaName()).toBe('soulvai2');
    expect(
      rewriteClawtiSchema(
        'SELECT * FROM clawti.vibe_agent JOIN clawti.vibe_conversation ON true',
      ),
    ).toBe(
      'SELECT * FROM soulvai2.vibe_agent JOIN soulvai2.vibe_conversation ON true',
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[clawti-pg] schema not configured; defaulting to canonical soulvai2 schema',
    );
  });

  it('preserves explicit legacy clawti schema overrides', () => {
    process.env.CLAWTI_PG_SCHEMA = 'clawti';
    process.env.CLAWTI_PG_URL =
      'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(getClawtiSchemaName()).toBe('clawti');
    expect(
      rewriteClawtiSchema(
        'SELECT * FROM clawti.vibe_agent JOIN clawti.vibe_conversation ON true',
      ),
    ).toBe(
      'SELECT * FROM clawti.vibe_agent JOIN clawti.vibe_conversation ON true',
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[clawti-pg] non-canonical schema configured: clawti',
    );
  });

  it('re-resolves schema when CLAWTI_PG_SCHEMA changes with the same URL', () => {
    process.env.CLAWTI_PG_URL =
      'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(getClawtiSchemaName()).toBe('soulvai2');

    process.env.CLAWTI_PG_SCHEMA = 'clawti';

    expect(getClawtiSchemaName()).toBe('clawti');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[clawti-pg] non-canonical schema configured: clawti',
    );
  });

  it('rewrites hardcoded clawti-qualified SQL to the configured schema', () => {
    process.env.CLAWTI_PG_URL =
      'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2';

    expect(getClawtiSchemaName()).toBe('soulvai2');
    expect(
      rewriteClawtiSchema(
        'SELECT * FROM clawti.vibe_agent JOIN clawti.vibe_conversation ON true',
      ),
    ).toBe(
      'SELECT * FROM soulvai2.vibe_agent JOIN soulvai2.vibe_conversation ON true',
    );
  });
});
