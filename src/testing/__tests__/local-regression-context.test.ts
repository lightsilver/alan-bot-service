import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyLocalRegressionPgEnv,
  buildLocalRegressionContextReport,
  loadLocalRegressionContext,
  parseLocalRegressionContextSection,
  resolveRestartDrillDefaults,
  resolveSoulvai2PgUrl,
} from '../local-regression-context';

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'local-regression-context-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('local regression context', () => {
  it('parses the marked JSON section from a local markdown file', () => {
    const context = parseLocalRegressionContextSection(`
before
<!-- alan-bot-service:local-regression-context:start -->
\`\`\`json
{
  "pg": {
    "url": "postgresql://example.test/postgres?schema=soulvai2"
  },
  "users": {
    "classicSimple": {
      "userId": "user-1"
    }
  }
}
\`\`\`
<!-- alan-bot-service:local-regression-context:end -->
after
`);

    expect(context).toEqual({
      pg: {
        url: 'postgresql://example.test/postgres?schema=soulvai2',
      },
      users: {
        classicSimple: {
          userId: 'user-1',
        },
      },
    });
  });

  it('resolves pg url from the local context before .env.local fallback', () => {
    const repoRoot = makeTempDir();
    const envFile = path.join(repoRoot, '.env.local');
    fs.writeFileSync(envFile, 'CLAWTI_PG_URL="postgresql://env-file.example/postgres?schema=soulvai2"\n');

    const contextFile = path.join(repoRoot, 'AGENTS.local.md');
    fs.writeFileSync(
      contextFile,
      `<!-- alan-bot-service:local-regression-context:start -->
\`\`\`json
{
  "pg": {
    "url": "postgresql://local-context.example/postgres?schema=soulvai2"
  }
}
\`\`\`
<!-- alan-bot-service:local-regression-context:end -->
`,
    );

    expect(resolveSoulvai2PgUrl({
      repoRoot,
      contextFilePaths: [contextFile],
      env: {},
    })).toBe('postgresql://local-context.example/postgres?schema=soulvai2');
  });

  it('falls back to .env.local when no local markdown context is present', () => {
    const repoRoot = makeTempDir();
    fs.writeFileSync(
      path.join(repoRoot, '.env.local'),
      'CLAWTI_PG_URL="postgresql://env-file.example/postgres?schema=soulvai2"\n',
    );

    expect(resolveSoulvai2PgUrl({
      repoRoot,
      contextFilePaths: [],
      env: {},
    })).toBe('postgresql://env-file.example/postgres?schema=soulvai2');
  });

  it('uses local restart drill defaults when explicit env vars are absent', () => {
    const repoRoot = makeTempDir();
    fs.writeFileSync(path.join(repoRoot, '.env.local'), '');

    const contextFile = path.join(repoRoot, 'AGENTS.local.md');
    fs.writeFileSync(
      contextFile,
      `<!-- alan-bot-service:local-regression-context:start -->
\`\`\`json
{
  "users": {
    "restartDrill": {
      "userId": "restart-user",
      "characterId": "restart-agent",
      "sessionIdPrefix": "restart-session"
    }
  }
}
\`\`\`
<!-- alan-bot-service:local-regression-context:end -->
`,
    );

    expect(resolveRestartDrillDefaults({
      repoRoot,
      contextFilePaths: [contextFile],
      env: {},
    })).toEqual({
      userId: 'restart-user',
      characterId: 'restart-agent',
      sessionIdPrefix: 'restart-session',
    });
  });

  it('hydrates missing pg env vars from the local context without overwriting explicit values', () => {
    const repoRoot = makeTempDir();
    const contextFile = path.join(repoRoot, 'AGENTS.local.md');
    fs.writeFileSync(
      contextFile,
      `<!-- alan-bot-service:local-regression-context:start -->
\`\`\`json
{
  "pg": {
    "url": "postgresql://local-context.example/postgres?schema=soulvai2"
  }
}
\`\`\`
<!-- alan-bot-service:local-regression-context:end -->
`,
    );

    const env: NodeJS.ProcessEnv = {
      SOULVAI_PG_URL: 'postgresql://already-set.example/postgres?schema=soulvai2',
    };
    const resolved = applyLocalRegressionPgEnv({
      repoRoot,
      contextFilePaths: [contextFile],
      env,
    });

    expect(resolved).toBe('postgresql://already-set.example/postgres?schema=soulvai2');
    expect(env.SOULVAI_PG_URL).toBe('postgresql://already-set.example/postgres?schema=soulvai2');
    expect(env.ALAN_PG_URL).toBe('postgresql://already-set.example/postgres?schema=soulvai2');
    expect(env.CLAWTI_PG_URL).toBe('postgresql://already-set.example/postgres?schema=soulvai2');
  });

  it('builds a redacted summary without leaking secrets', () => {
    const repoRoot = makeTempDir();
    const contextFile = path.join(repoRoot, 'AGENTS.local.md');
    fs.writeFileSync(
      contextFile,
      `<!-- alan-bot-service:local-regression-context:start -->
\`\`\`json
{
  "pg": {
    "url": "postgresql://postgres:secret@example.supabase.com:6543/postgres?schema=soulvai2"
  },
  "auth": {
    "dashboardCookieName": "alan_session",
    "dashboardCookieValue": "secret-cookie"
  }
}
\`\`\`
<!-- alan-bot-service:local-regression-context:end -->
`,
    );

    const report = buildLocalRegressionContextReport({
      repoRoot,
      contextFilePaths: [contextFile],
      env: {},
    });

    expect(report.resolvedPgUrl).toBe('postgresql://postgres:***@example.supabase.com:6543/postgres?schema=soulvai2');
    expect(report.auth.dashboardCookieConfigured).toBe(true);
    expect(JSON.stringify(report)).not.toContain('secret-cookie');
    expect(JSON.stringify(report)).not.toContain('postgresql://postgres:secret@');
  });

  it('returns empty context metadata when no markdown section is configured', () => {
    const repoRoot = makeTempDir();
    fs.writeFileSync(path.join(repoRoot, '.env.local'), '');

    expect(loadLocalRegressionContext({
      repoRoot,
      contextFilePaths: [],
      env: {},
    })).toEqual({
      repoRoot,
      envFilePath: path.join(repoRoot, '.env.local'),
      envFileValues: {},
      contextFilePath: null,
      context: {},
    });
  });
});
