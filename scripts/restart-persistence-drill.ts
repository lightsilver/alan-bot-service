import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/server/config.js';
import { ClawtiEngine } from '../src/storage/pg/clawti-engine.js';
import { closeClawtiPool, clawtiQueryOne } from '../src/storage/pg/clawti-pool.js';
import type { DomainProfile, RuntimeState } from '../src/behavior/state/types.js';
import {
  loadSimpleEnvFile,
  resolveRestartDrillDefaults,
} from '../src/testing/local-regression-context.js';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

type Snapshot = {
  historyCount: number;
  containsDrillMessage: boolean;
  containsAssistantReply: boolean;
  latestSessionId: string | null;
  latestMessageCount: number | null;
  emotionPresent: boolean;
  wiTotal: number | null;
  plazaIds: string[];
  publicPresence: {
    status: string | null;
    latestPlazaId: string | null;
    latestOutcomeLevel: string | null;
    activityCount: number | null;
  };
  traceCount: number | null;
  metricCount: number | null;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const envFile = path.join(repoRoot, '.env.local');
const drillWorkspaceRoot = path.join(repoRoot, '.tmp-restart-persistence-drill');
const drillPort = Number(process.env.ALAN_DRILL_PORT ?? 7190);
const domainProfile: DomainProfile = 'creator_adult';
const restartDrillDefaults = resolveRestartDrillDefaults({ repoRoot });
const regressionUserId =
  process.env.DRILL_USER_ID
  ?? restartDrillDefaults.userId;
const regressionCharacterId =
  process.env.DRILL_CHARACTER_ID
  ?? restartDrillDefaults.characterId;
const regressionSessionId =
  process.env.DRILL_SESSION_ID
  ?? `${restartDrillDefaults.sessionIdPrefix}-${Date.now().toString(36)}`;
const drillRunId = `drill-${Date.now().toString(36)}`;
const drillMessage = `[restart-drill] ${drillRunId} 你还记得这条消息吗？`;
const cannedReply = `[restart-drill] canned ${drillRunId}`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deleteDirIfExists(target: string): void {
  fs.rmSync(target, { recursive: true, force: true });
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function waitForHealth(baseUrl: string, timeoutMs = 45_000): Promise<void> {
  const startedAt = Date.now();
  let lastError = 'health check not attempted';
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        return;
      }
      lastError = `health returned ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await sleep(500);
  }
  throw new Error(`server did not become healthy within ${timeoutMs}ms: ${lastError}`);
}

async function stopServer(child: ChildProcessWithoutNullStreams | null): Promise<void> {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
  const exited = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 10_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  if (!exited) {
    child.kill('SIGKILL');
    await new Promise((resolve) => child.once('exit', resolve));
  }
}

function startServer(env: Record<string, string>): {
  child: ChildProcessWithoutNullStreams;
  getLogs: () => string;
} {
  const child = spawn('npx', ['tsx', 'src/server/index.ts'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const chunks: string[] = [];
  const append = (prefix: string, chunk: Buffer) => {
    const text = `${prefix}${chunk.toString('utf-8')}`;
    chunks.push(text);
    if (chunks.length > 200) chunks.shift();
  };
  child.stdout.on('data', (chunk) => append('', chunk));
  child.stderr.on('data', (chunk) => append('[stderr] ', chunk));
  return {
    child,
    getLogs: () => chunks.join(''),
  };
}

async function apiRequest<T extends JsonValue>(input: {
  baseUrl: string;
  serviceKey: string;
  path: string;
  method?: 'GET' | 'POST';
  query?: Record<string, string | undefined>;
  body?: JsonValue;
}): Promise<T> {
  const url = new URL(input.path, input.baseUrl);
  for (const [key, value] of Object.entries(input.query ?? {})) {
    if (value != null && value !== '') {
      url.searchParams.set(key, value);
    }
  }
  const headers = new Headers({
    'x-service-key': input.serviceKey,
  });
  let body: string | undefined;
  if (input.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(input.body);
  }
  const res = await fetch(url, {
    method: input.method ?? 'GET',
    headers,
    body,
  });
  const text = await res.text();
  let payload: JsonValue = null;
  if (text) {
    try {
      payload = JSON.parse(text) as JsonValue;
    } catch {
      throw new Error(`non-json response from ${url.pathname}: ${text}`);
    }
  }
  if (!res.ok) {
    throw new Error(`${url.pathname} failed (${res.status}): ${JSON.stringify(payload)}`);
  }
  return payload as T;
}

async function captureSnapshotForReply(
  baseUrl: string,
  serviceKey: string,
  expectedAssistantReply: string,
): Promise<Snapshot> {
  const query = {
    product: 'soulvai2',
    character_id: regressionCharacterId,
    user_id: regressionUserId,
  };

  const history = await apiRequest<{ ok: boolean; data: { messages: Array<{ content: string }> } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/chat/history',
    query: {
      ...query,
      limit: '12',
    },
  });
  const state = await apiRequest<{ ok: boolean; data: {
    emotion: { current?: Record<string, number> } | null;
    wi?: { total?: number };
    wi_total?: number;
    session?: { session_id?: string; message_count?: number } | null;
  } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/state',
    query,
  });
  const profile = await apiRequest<{ ok: boolean; data: {
    public_presence_summary?: {
      status?: string;
      latest_plaza_id?: string | null;
      latest_outcome_level?: string | null;
      recent_public_activity?: { activity_count?: number | null };
    };
  } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/public-profile',
    query,
  });
  const plaza = await apiRequest<{ ok: boolean; data: { plazas?: Array<{ plaza_id: string }> } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/plaza/read',
    query,
  });
  const traces = await apiRequest<{ ok: boolean; data: { traces?: unknown[]; count?: number } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/debug/traces',
    query: {
      ...query,
      last: '5',
    },
  });
  const metrics = await apiRequest<{ ok: boolean; data: { metrics?: unknown[]; count?: number } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/metrics',
    query: {
      ...query,
      last: '5',
    },
  });

  const messages = history.data.messages ?? [];
  const presence = profile.data.public_presence_summary ?? {};
  const plazas = plaza.data.plazas ?? [];
  const session = state.data.session ?? null;
  const wiTotal = state.data.wi_total ?? state.data.wi?.total ?? null;

  return {
    historyCount: messages.length,
    containsDrillMessage: messages.some((item) => item.content === drillMessage),
    containsAssistantReply: messages.some((item) => item.content === expectedAssistantReply),
    latestSessionId: session?.session_id ?? null,
    latestMessageCount: session?.message_count ?? null,
    emotionPresent: !!state.data.emotion?.current,
    wiTotal,
    plazaIds: plazas.map((item) => item.plaza_id),
    publicPresence: {
      status: presence.status ?? null,
      latestPlazaId: presence.latest_plaza_id ?? null,
      latestOutcomeLevel: presence.latest_outcome_level ?? null,
      activityCount: presence.recent_public_activity?.activity_count ?? null,
    },
    traceCount: traces.data.count ?? traces.data.traces?.length ?? null,
    metricCount: metrics.data.count ?? metrics.data.metrics?.length ?? null,
  };
}

function compareSnapshots(before: Snapshot, after: Snapshot): void {
  assert(after.containsDrillMessage, 'chat history lost drill user message after restart');
  assert(after.containsAssistantReply, 'chat history lost assistant reply after restart');
  assert(after.historyCount >= before.historyCount, 'chat history count regressed after restart');
  assert(after.emotionPresent, 'emotion snapshot missing after restart');
  assert(after.latestSessionId === before.latestSessionId, 'latest session id changed after restart');
  assert(
    (after.latestMessageCount ?? 0) >= (before.latestMessageCount ?? 0),
    'session message count regressed after restart',
  );
  assert(
    after.publicPresence.latestPlazaId === before.publicPresence.latestPlazaId,
    'public profile latest plaza changed after restart',
  );
  assert(
    after.publicPresence.latestOutcomeLevel === before.publicPresence.latestOutcomeLevel,
    'public profile latest outcome changed after restart',
  );
  assert(
    JSON.stringify(after.plazaIds) === JSON.stringify(before.plazaIds),
    'plaza placement list changed after restart',
  );
  assert(
    (after.traceCount ?? 0) >= (before.traceCount ?? 0),
    'trace count regressed after restart',
  );
  assert(
    (after.metricCount ?? 0) >= (before.metricCount ?? 0),
    'metric count regressed after restart',
  );
}

async function resolveWorkspaceKey(characterId: string, userId: string): Promise<string> {
  const row = await clawtiQueryOne<{ workspace_key: string }>(
    `SELECT workspace_key
     FROM clawti.vibe_agent
     WHERE id = $1 AND owner_user_id = $2`,
    [characterId, userId],
  );
  if (!row?.workspace_key) {
    throw new Error(`failed to resolve workspace_key for character=${characterId} user=${userId}`);
  }
  return row.workspace_key;
}

async function backupRuntimeState(workspaceKey: string): Promise<RuntimeState> {
  const engine = new ClawtiEngine(loadConfig());
  try {
    return await engine.getBehaviorRuntimeState({
      workspace_key: workspaceKey,
      character_id: regressionCharacterId,
      user_id: regressionUserId,
      session_id: regressionSessionId,
      domain_profile: domainProfile,
    });
  } finally {
    await closeClawtiPool().catch(() => undefined);
  }
}

async function saveRuntimeState(workspaceKey: string, state: RuntimeState): Promise<void> {
  const engine = new ClawtiEngine(loadConfig());
  try {
    await engine.saveBehaviorRuntimeState({
      workspace_key: workspaceKey,
      character_id: regressionCharacterId,
      state,
    });
  } finally {
    await closeClawtiPool().catch(() => undefined);
  }
}

async function seedRuntimeState(workspaceKey: string): Promise<RuntimeState> {
  const engine = new ClawtiEngine(loadConfig());
  try {
    const state = await engine.getBehaviorRuntimeState({
      workspace_key: workspaceKey,
      character_id: regressionCharacterId,
      user_id: regressionUserId,
      session_id: regressionSessionId,
      domain_profile: domainProfile,
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    state.temporal_context.last_state_settled_at = new Date().toISOString();
    await engine.saveBehaviorRuntimeState({
      workspace_key: workspaceKey,
      character_id: regressionCharacterId,
      state,
    });
    return state;
  } finally {
    await closeClawtiPool().catch(() => undefined);
  }
}

async function readReplyMode(baseUrl: string, serviceKey: string) {
  return apiRequest<{ ok: boolean; data: { mode: string; canned_text?: string | null } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/testing/reply-mode',
    query: {
      product: 'soulvai2',
      character_id: regressionCharacterId,
      user_id: regressionUserId,
    },
  });
}

async function writeReplyMode(
  baseUrl: string,
  serviceKey: string,
  payload: { mode: 'normal' | 'force_reply' | 'force_canned'; canned_text?: string },
) {
  return apiRequest<{ ok: boolean; data: { mode: string } }>({
    baseUrl,
    serviceKey,
    path: '/api/v1/testing/reply-mode',
    method: 'POST',
    body: {
      product: 'soulvai2',
      character_id: regressionCharacterId,
      user_id: regressionUserId,
      ...payload,
    },
  });
}

async function runDrill(): Promise<void> {
  assert(fs.existsSync(envFile), `.env.local not found at ${envFile}`);
  const fileEnv = loadSimpleEnvFile(envFile);
  const serviceKey =
    fileEnv.ALAN_SERVICE_KEY
    || fileEnv.CLAWTI_SERVICE_KEY
    || fileEnv.SOULVAI_SERVICE_KEY;
  assert(serviceKey, 'ALAN_SERVICE_KEY / CLAWTI_SERVICE_KEY / SOULVAI_SERVICE_KEY is required');

  for (const [key, value] of Object.entries(fileEnv)) {
    process.env[key] = value;
  }
  process.env.ALAN_PORT = String(drillPort);
  process.env.ALAN_WORKSPACE_ROOT = drillWorkspaceRoot;
  process.env.ALAN_WORKSPACE = drillWorkspaceRoot;
  process.env.ALAN_SERVICE_KEY = serviceKey;

  const workspaceKey = await resolveWorkspaceKey(regressionCharacterId, regressionUserId);
  const baseUrl = `http://127.0.0.1:${drillPort}`;
  const drillEnv: Record<string, string> = {
    ...fileEnv,
    ALAN_PORT: String(drillPort),
    ALAN_WORKSPACE_ROOT: drillWorkspaceRoot,
    ALAN_WORKSPACE: drillWorkspaceRoot,
    ALAN_SERVICE_KEY: serviceKey,
  };

  const originalState = await backupRuntimeState(workspaceKey);
  let originalReplyMode: { mode: string; canned_text?: string | null } | null = null;
  let serverA: ReturnType<typeof startServer> | null = null;
  let serverB: ReturnType<typeof startServer> | null = null;

  try {
    deleteDirIfExists(drillWorkspaceRoot);
    await seedRuntimeState(workspaceKey);

    serverA = startServer(drillEnv);
    await waitForHealth(baseUrl);

    originalReplyMode = (await readReplyMode(baseUrl, serviceKey)).data;
    await writeReplyMode(baseUrl, serviceKey, {
      mode: 'force_canned',
      canned_text: cannedReply,
    });

    const chatResponse = await apiRequest<{ reply: string }>({
      baseUrl,
      serviceKey,
      path: '/soulvai2/chat',
      method: 'POST',
      body: {
        message: drillMessage,
        character_id: regressionCharacterId,
        user_id: regressionUserId,
      },
    });
    const expectedAssistantReply = chatResponse.reply;
    assert(
      typeof expectedAssistantReply === 'string' && expectedAssistantReply.trim().length > 0,
      'chat response did not return a persisted assistant reply',
    );

    const simulate = await apiRequest<{
      ok: boolean;
      data: {
        public_life: {
          created_offer: boolean;
          created_dispatch: boolean;
          created_retelling_hook: boolean;
        };
      };
    }>({
      baseUrl,
      serviceKey,
      path: '/api/v1/debug/behavior/public-life/simulate',
      method: 'POST',
      body: {
        character_id: regressionCharacterId,
        user_id: regressionUserId,
        session_id: regressionSessionId,
        domain_profile: domainProfile,
        content: `[restart-drill] public-life ${drillRunId}`,
        timestamp: new Date().toISOString(),
        s1_output: {
          event_interpretation: {
            timing_read: 'steady',
            interaction_read: 'open',
            primary_meaning: 'gentle reconnection',
            significance: 72,
          },
          signals: {
            warmth: 76,
            engagement: 68,
            repair: 12,
            boundary: 10,
          },
          affect_delta_hint: {
            valence: 8,
            arousal: 4,
            tags: { curious: 12 },
          },
          relationship_delta_hint: {
            trust: 4,
            safety: 3,
            rupture_load: -2,
            interaction_momentum: 8,
            initiative_habit: 1,
          },
          behavior_hint: {
            stance: 'soft_approach',
            urgency: 24,
            reply_pressure: 'low',
            delivery_bias: 'short_split',
            await_reply_from_user: true,
          },
        },
      },
    });
    assert(simulate.data.public_life.created_offer, 'public-life simulate did not create offer');
    assert(simulate.data.public_life.created_dispatch, 'public-life simulate did not create dispatch');

    const runtimeBeforeRestart = await backupRuntimeState(workspaceKey);
    assert(
      runtimeBeforeRestart.goal_stack.turn_goals.includes('propose_public_dispatch'),
      'seeded runtime state did not persist before restart',
    );

    const before = await captureSnapshotForReply(baseUrl, serviceKey, expectedAssistantReply);

    await stopServer(serverA.child);
    deleteDirIfExists(drillWorkspaceRoot);

    serverB = startServer(drillEnv);
    await waitForHealth(baseUrl);

    const after = await captureSnapshotForReply(baseUrl, serviceKey, expectedAssistantReply);
    compareSnapshots(before, after);

    const runtimeAfterRestart = await backupRuntimeState(workspaceKey);
    assert(
      runtimeAfterRestart.goal_stack.turn_goals.includes('propose_public_dispatch'),
      'runtime state turn goals were lost after restart',
    );
    assert(
      runtimeAfterRestart.relationship_profile.safety_score
        === runtimeBeforeRestart.relationship_profile.safety_score,
      'runtime state safety score was lost after restart',
    );
    assert(
      runtimeAfterRestart.relationship_profile.rupture_load
        === runtimeBeforeRestart.relationship_profile.rupture_load,
      'runtime state rupture_load was lost after restart',
    );

    console.log(JSON.stringify({
      status: 'ok',
      base_url: baseUrl,
      workspace_key: workspaceKey,
      drill_run_id: drillRunId,
      before,
      after,
    }, null, 2));
  } catch (err) {
    const logs = [
      serverA?.getLogs?.(),
      serverB?.getLogs?.(),
    ].filter(Boolean).join('\n===== SERVER LOGS =====\n');
    console.error('[restart-drill] failed:', err instanceof Error ? err.stack ?? err.message : String(err));
    if (logs) {
      console.error('===== SERVER LOGS =====');
      console.error(logs);
    }
    process.exitCode = 1;
  } finally {
    try {
      if (originalReplyMode) {
        const activeServer = serverB ?? serverA;
        if (activeServer) {
          await writeReplyMode(baseUrl, serviceKey, originalReplyMode.mode === 'force_canned'
            ? {
                mode: 'force_canned',
                canned_text: originalReplyMode.canned_text ?? cannedReply,
              }
            : { mode: 'normal' });
        }
      }
    } catch {
      // best effort
    }

    try {
      await saveRuntimeState(workspaceKey, originalState);
    } catch {
      // best effort
    }
    await stopServer(serverA?.child ?? null);
    await stopServer(serverB?.child ?? null);
    deleteDirIfExists(drillWorkspaceRoot);
    await closeClawtiPool().catch(() => undefined);
  }
}

runDrill().catch((err) => {
  console.error(err);
  process.exit(1);
});
