import { afterEach, describe, expect, it } from 'vitest';
import {
  closeClawtiPool,
  getClawtiSchemaName,
  resolveClawtiSchemaName,
  rewriteClawtiSchema,
} from '../clawti-pool.js';

const ORIGINAL_PG_URL = process.env.CLAWTI_PG_URL;
const ORIGINAL_PG_SCHEMA = process.env.CLAWTI_PG_SCHEMA;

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

  await closeClawtiPool();
});

describe('clawti pool schema selection', () => {
  it('defaults to the legacy clawti schema', () => {
    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify',
      ),
    ).toBe('clawti');
  });

  it('reads schema from the connection string when configured', () => {
    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2',
      ),
    ).toBe('soulvai2');
  });

  it('prefers CLAWTI_PG_SCHEMA over the URL query parameter', () => {
    process.env.CLAWTI_PG_SCHEMA = 'workspace_beta';

    expect(
      resolveClawtiSchemaName(
        'postgresql://user:pass@host:5432/db?sslmode=no-verify&schema=soulvai2',
      ),
    ).toBe('workspace_beta');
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
