import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findRepoRoot, loadSimpleEnvFile, readRepoLocalEnv } from './local-env.js';

const CONTEXT_START_MARKER = '<!-- alan-bot-service:local-regression-context:start -->';
const CONTEXT_END_MARKER = '<!-- alan-bot-service:local-regression-context:end -->';
const DEFAULT_PG_ENV_NAMES = ['SOULVAI_PG_URL', 'ALAN_PG_URL', 'CLAWTI_PG_URL'] as const;
const DEFAULT_RESTART_DRILL_USER_ID = '2wyWMMxuydR0fUgNdoWu1enQdEGLkK2A';
const DEFAULT_RESTART_DRILL_CHARACTER_ID = 'efbfc837-c3fc-4f6b-b6c3-369882c3a693';
const DEFAULT_RESTART_DRILL_SESSION_PREFIX = 'drill-session';

type PgEnvName = (typeof DEFAULT_PG_ENV_NAMES)[number];

export interface LocalRegressionContext {
  pg?: {
    url?: string;
    envNames?: PgEnvName[];
    serviceKey?: string;
  };
  users?: {
    restartDrill?: {
      userId?: string;
      characterId?: string;
      sessionIdPrefix?: string;
    };
    classicSimple?: {
      email?: string;
      userId?: string;
      agentId?: string;
      workspaceKey?: string;
    };
    enhancedImport?: {
      email?: string;
      userId?: string;
      agentId?: string;
      workspaceKey?: string;
    };
  };
  auth?: {
    dashboardCookieName?: string;
    dashboardCookieValue?: string;
    dashboardForceResetCookieName?: string;
    dashboardCookieRefreshCommand?: string;
  };
}

export interface LocalRegressionContextLoadOptions {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  repoRoot?: string;
  contextFilePaths?: string[];
}

export interface LoadedLocalRegressionContext {
  repoRoot: string;
  envFilePath: string | null;
  envFileValues: Record<string, string>;
  contextFilePath: string | null;
  context: LocalRegressionContext;
}

function trimToUndefined(value: string | undefined | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function stripOptionalCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```')) {
    return trimmed;
  }

  const lines = trimmed.split(/\r?\n/);
  if (lines.length >= 2 && lines.at(-1)?.trim() === '```') {
    return lines.slice(1, -1).join('\n').trim();
  }

  return trimmed;
}

function candidateContextFilePaths(homeDir: string): string[] {
  return [
    path.join(homeDir, '.codex', 'AGENTS.md'),
    path.join(homeDir, '.claude', 'CLAUDE.md'),
  ];
}

function pickFirstDefined(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (value && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

export function parseLocalRegressionContextSection(markdown: string): LocalRegressionContext | null {
  const start = markdown.indexOf(CONTEXT_START_MARKER);
  if (start === -1) {
    return null;
  }
  const end = markdown.indexOf(CONTEXT_END_MARKER, start + CONTEXT_START_MARKER.length);
  if (end === -1) {
    throw new Error(`Missing ${CONTEXT_END_MARKER} in local regression context file`);
  }

  const rawSection = markdown.slice(start + CONTEXT_START_MARKER.length, end);
  const payload = stripOptionalCodeFence(rawSection);
  if (!payload) {
    return null;
  }

  const parsed = JSON.parse(payload) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Local regression context JSON must be an object');
  }
  return parsed as LocalRegressionContext;
}

export function loadLocalRegressionContext(
  options: LocalRegressionContextLoadOptions = {},
): LoadedLocalRegressionContext {
  const envState = readRepoLocalEnv({
    repoRoot: options.repoRoot,
    startDir: process.cwd(),
  });
  const repoRoot = envState.repoRoot;
  const homeDir = options.homeDir ?? os.homedir();
  const paths = options.contextFilePaths ?? candidateContextFilePaths(homeDir);

  for (const filePath of paths) {
    if (!fs.existsSync(filePath)) continue;
    const context = parseLocalRegressionContextSection(fs.readFileSync(filePath, 'utf-8'));
    if (!context) continue;
    return {
      repoRoot,
      envFilePath: envState.envFilePath,
      envFileValues: envState.envFileValues,
      contextFilePath: filePath,
      context,
    };
  }

  return {
    repoRoot,
    envFilePath: envState.envFilePath,
    envFileValues: envState.envFileValues,
    contextFilePath: null,
    context: {},
  };
}

export function resolveSoulvai2PgUrl(
  options: LocalRegressionContextLoadOptions = {},
): string {
  const env = options.env ?? process.env;
  const loaded = loadLocalRegressionContext(options);
  const envNames = loaded.context.pg?.envNames?.length
    ? loaded.context.pg.envNames
    : [...DEFAULT_PG_ENV_NAMES];

  for (const envName of envNames) {
    const value = trimToUndefined(env[envName]);
    if (value) {
      return value;
    }
  }

  const contextUrl = trimToUndefined(loaded.context.pg?.url);
  if (contextUrl) {
    return contextUrl;
  }

  for (const envName of envNames) {
    const value = trimToUndefined(loaded.envFileValues[envName]);
    if (value) {
      return value;
    }
  }

  const checkedPaths = [
    loaded.contextFilePath ?? path.join(options.homeDir ?? os.homedir(), '.codex', 'AGENTS.md'),
    loaded.envFilePath ?? path.join(loaded.repoRoot, '.env.local'),
  ];
  throw new Error(
    `Missing ${envNames.join('/')} and no local regression context was found. Checked ${checkedPaths.join(' and ')}`,
  );
}

export function applyLocalRegressionPgEnv(
  options: LocalRegressionContextLoadOptions = {},
): string {
  const env = options.env ?? process.env;
  const loaded = loadLocalRegressionContext(options);
  const envNames = loaded.context.pg?.envNames?.length
    ? loaded.context.pg.envNames
    : [...DEFAULT_PG_ENV_NAMES];
  const resolvedPgUrl = resolveSoulvai2PgUrl({
    ...options,
    env,
  });

  for (const envName of envNames) {
    if (!trimToUndefined(env[envName])) {
      env[envName] = resolvedPgUrl;
    }
  }

  return resolvedPgUrl;
}

export function resolveRestartDrillDefaults(
  options: LocalRegressionContextLoadOptions = {},
): {
  userId: string;
  characterId: string;
  sessionIdPrefix: string;
} {
  const env = options.env ?? process.env;
  const loaded = loadLocalRegressionContext(options);
  const restartDrill = loaded.context.users?.restartDrill;

  return {
    userId: pickFirstDefined(
      trimToUndefined(env.DRILL_USER_ID),
      trimToUndefined(restartDrill?.userId),
      DEFAULT_RESTART_DRILL_USER_ID,
    )!,
    characterId: pickFirstDefined(
      trimToUndefined(env.DRILL_CHARACTER_ID),
      trimToUndefined(restartDrill?.characterId),
      DEFAULT_RESTART_DRILL_CHARACTER_ID,
    )!,
    sessionIdPrefix: pickFirstDefined(
      trimToUndefined(env.DRILL_SESSION_ID_PREFIX),
      trimToUndefined(restartDrill?.sessionIdPrefix),
      DEFAULT_RESTART_DRILL_SESSION_PREFIX,
    )!,
  };
}

function redactPgUrl(url: string | undefined): string | null {
  const trimmed = trimToUndefined(url);
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const schema = parsed.searchParams.get('schema');
    const user = parsed.username ? `${parsed.username}:***@` : '';
    const schemaSuffix = schema ? `?schema=${schema}` : '';
    return `${parsed.protocol}//${user}${parsed.host}${parsed.pathname}${schemaSuffix}`;
  } catch {
    return '[invalid pg url]';
  }
}

export function buildLocalRegressionContextReport(
  options: LocalRegressionContextLoadOptions = {},
) {
  const loaded = loadLocalRegressionContext(options);
  const env = options.env ?? process.env;
  const restartDrill = resolveRestartDrillDefaults(options);
  const auth = loaded.context.auth ?? {};
  let resolvedPgUrl: string | undefined;
  try {
    resolvedPgUrl = resolveSoulvai2PgUrl(options);
  } catch {
    resolvedPgUrl = undefined;
  }

  return {
    contextFilePath: loaded.contextFilePath,
    envFilePath: loaded.envFilePath,
    resolvedPgUrl: redactPgUrl(resolvedPgUrl),
    pgUrlSource: trimToUndefined(env.SOULVAI_PG_URL)
      ? 'SOULVAI_PG_URL'
      : trimToUndefined(env.ALAN_PG_URL)
        ? 'ALAN_PG_URL'
        : trimToUndefined(env.CLAWTI_PG_URL)
          ? 'CLAWTI_PG_URL'
          : trimToUndefined(loaded.context.pg?.url)
            ? 'local-regression-context'
            : '.env.local',
    users: {
      restartDrill,
      classicSimple: loaded.context.users?.classicSimple ?? null,
      enhancedImport: loaded.context.users?.enhancedImport ?? null,
    },
    auth: {
      dashboardCookieName: auth.dashboardCookieName ?? 'alan_session',
      dashboardForceResetCookieName: auth.dashboardForceResetCookieName ?? 'alan_force_reset',
      dashboardCookieConfigured: Boolean(trimToUndefined(auth.dashboardCookieValue)),
      dashboardCookieRefreshCommandConfigured: Boolean(trimToUndefined(auth.dashboardCookieRefreshCommand)),
    },
  };
}
