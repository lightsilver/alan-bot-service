import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { IncrementalSegmentParser } from '../../action/adapters/incremental-display-segment-parser.js';
import type { AlanEngine } from '../engine.js';
import type { TriggerType } from '../../types/actions.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import type { DomainProfile } from '../../behavior/state/types.js';
import { cardRoutes } from './cards.js';
import { presetRoutes } from './presets.js';
import { worldbookRoutes } from './worldbooks.js';
import { modelRoutes } from './models.js';
import { chatRoutes } from './chat.js';
import { debugRoutes } from './debug.js';
import { adminRoutes } from './admin.js';
import { ProactiveMessageStore, proactiveRoutes } from './proactive.js';
import { buildSchema } from '../schema-registry.js';
import type { AlanConfig } from '../../types/actions.js';
import type { ClawtiEngine } from '../../storage/pg/clawti-engine.js';
import { clawtiQueryOne } from '../../storage/pg/clawti-pool.js';
import {
  composeFeedComment,
  composeFeedPost,
  composeFeedReply,
  type FeedTriggerSource,
} from '../feed-compose.js';
import { compareControlPlaneDebugSummaries } from '../../control-plane/debug.js';
import type { FaultInjectionState } from '../../storage/faults.js';
import { gateAttachments, type AttachmentInput } from '../attachments/capability-gate.js';
import {
  applyConfigOverridesToConfig,
  loadModelRegistry,
  loadConfigOverrides,
  opsStoreScopeForEngine,
  saveConfigOverrides,
} from '../ops-state.js';
import {
  buildReplyModePayload,
  FAULT_PRESETS,
  getFaultPreset,
  isReplyTestMode,
  type ReplyTestMode,
} from './shared/fault-injection.js';
import { listDebugTraceLogs } from '../debug-trace-log-buffer.js';
import { queryRawProcessLogs } from '../raw-process-log-buffer.js';

type ErrorPayload = {
  code: string;
  message: string;
  details?: unknown;
};

function normalizeError(payload: unknown, status: number): ErrorPayload {
  let message = `Request failed with status ${status}`;
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.error === 'string') {
      message = obj.error;
    } else if (obj.error && typeof obj.error === 'object') {
      const nested = obj.error as Record<string, unknown>;
      if (typeof nested.message === 'string') message = nested.message;
    } else if (typeof obj.message === 'string') {
      message = obj.message;
    }
  }

  return {
    code: `HTTP_${status}`,
    message,
    details: payload,
  };
}

async function readPayload(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text };
  }
}

async function readJsonBody<T>(req: Request): Promise<T | null> {
  try {
    return await req.clone().json() as T;
  } catch {
    return null;
  }
}

async function wrapForward(c: {
  json: (obj: unknown, status?: number) => Response;
}, res: Response): Promise<Response> {
  const payload = await readPayload(res);
  if (res.ok) {
    return c.json({ ok: true, data: payload }, res.status);
  }
  return c.json({ ok: false, error: normalizeError(payload, res.status) }, res.status);
}

async function wrapForwardFlattenEnvelope(c: {
  json: (obj: unknown, status?: number) => Response;
}, res: Response): Promise<Response> {
  const payload = await readPayload(res);
  if (res.ok) {
    if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      if (obj.ok === true && 'data' in obj) {
        return c.json({ ok: true, data: obj.data }, res.status);
      }
    }
    return c.json({ ok: true, data: payload }, res.status);
  }
  return c.json({ ok: false, error: normalizeError(payload, res.status) }, res.status);
}

async function forward(
  app: Hono,
  targetPath: string,
  c: { req: { raw: Request } },
  method: string,
): Promise<Response> {
  const headers = new Headers(c.req.raw.headers);
  headers.delete('host');
  headers.delete('content-length');

  let body: ArrayBuffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    body = await c.req.raw.arrayBuffer();
  }

  const req = new Request(`http://internal${targetPath}`, {
    method,
    headers,
    body,
  });
  return app.request(req);
}

type ChatMessageBody = {
  message?: string;
  trigger?: TriggerType;
  timestamp?: string;
  metadata?: Record<string, unknown>;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  domain_profile?: DomainProfile;
  response_locale?: string;
  locale_policy?: string;
  explicit_language_override?: string;
  preferred_output_locale?: string;
  attachments?: AttachmentInput[];
};

type ApiV1PgEngines = {
  clawti?: ClawtiEngine;
};

type GoalMissionBody = {
  user_id?: string;
  primary_goal_id?: string;
  secondary_goal_id?: string;
};

type GoalUserBody = {
  user_id?: string;
};

type ProactiveMessageBody = {
  characterId?: string;
  content?: string;
  triggerReason?: string;
  triggerType?: string;
  triggerConfidence?: number;
  triggerRank?: number;
  triggerMetadata?: Record<string, unknown>;
  richPayload?: {
    kind: 'proactive_share';
    triggerType?: string;
    shareLabel?: string;
    narrative?: string;
    replyHint?: string;
    image?: {
      url: string;
      alt?: string;
    };
  };
  goalContext?: {
    userId: string;
    source: 'baseline' | 'mission';
    primaryGoalId: string;
    secondaryGoalId?: string;
    primaryPromptHint?: string;
    secondaryPromptHint?: string;
  };
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type ProactivePolicyBody = {
  cooldown_hours_by_type?: Partial<Record<
    'emotion' | 'idle' | 'night_checkin' | 'commitment_due',
    number
  >>;
  quiet_hours?: {
    enabled?: boolean;
    start_hour?: number;
    end_hour?: number;
    urgent_confidence?: number;
    allow_types?: Array<'emotion' | 'idle' | 'night_checkin' | 'commitment_due'>;
  };
  actor?: string;
  reason?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type ProactiveTemplateApplyBody = {
  actor?: string;
  reason?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type ProactiveEvaluateBody = {
  now_iso?: string;
  local_hour?: number;
  hours_since_last_interaction?: number;
  turn_count?: number;
  bootstrap_mode?: 'guest_light';
  goal_user_id?: string;
  response_locale?: 'zh' | 'en' | 'ja';
  locale_policy?: 'follow_user_locale' | 'flexible';
  explicit_language_override?: string;
  preferred_output_locale?: string;
  due_commitments?: Array<{
    id: number;
    content: string;
    due_at: string | null;
  }>;
  emotion_override?: Partial<Record<
    'joy' | 'sadness' | 'anger' | 'anxiety' | 'longing' | 'trust',
    number
  >>;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type ReplyModeBody = {
  mode?: ReplyTestMode;
  canned_text?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type FaultInjectionBody = {
  reset?: boolean;
  enabled?: boolean;
  force_s1_degraded?: boolean;
  force_s2_degraded?: boolean;
  disable_wi?: boolean;
  extra_latency_ms?: number;
  force_decision?: 'reply' | 'hesitate' | 'suppress' | null;
  force_reply_text?: string | null;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
};

type CommitmentStatusBody = {
  status?: 'open' | 'done' | 'cancelled';
  completed_at?: string;
};

type BehaviorPublicLifeSimulateBody = {
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  session_id?: string;
  domain_profile?: DomainProfile;
  content?: string;
  timestamp?: string;
  s1_output?: EventInterpretationOutput;
  attachments?: AttachmentInput[];
};

type DebugSimulateBody = {
  trigger?: TriggerType;
  content?: string;
  timestamp?: string;
  metadata?: Record<string, unknown>;
  product?: 'alan' | 'clawti' | 'soulvai2';
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  domain_profile?: DomainProfile;
  response_locale?: string;
  locale_policy?: string;
  explicit_language_override?: string;
  preferred_output_locale?: string;
  attachments?: AttachmentInput[];
};

type FeedComposePostBody = {
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  trigger_source?: FeedTriggerSource;
  extra_context?: string;
  response_locale?: string;
};

type FeedComposeReplyBody = {
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  post_content?: string;
  comment_content?: string;
  response_locale?: string;
};

type FeedComposeCommentBody = {
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  post_content?: string;
  response_locale?: string;
};

type FeedWorldResponseBody = {
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
  product?: 'alan' | 'clawti' | 'soulvai2';
  post_id?: string;
  post_content?: string;
  response_locale?: string;
  support_energy_budget?: number;
  action_hint?: 'pass_by';
};

function buildTraceLogEntries(trace: Record<string, unknown>): Array<{
  timestamp: string;
  level: string;
  trace_id: string;
  stage: string;
  message: string;
  data?: Record<string, unknown>;
}> {
  const traceId =
    typeof trace.trace_id === 'string' ? trace.trace_id : 'unknown-trace';
  const timestamp =
    typeof trace.timestamp === 'string'
      ? trace.timestamp
      : new Date().toISOString();
  const entries: Array<{
    timestamp: string;
    level: string;
    trace_id: string;
    stage: string;
    message: string;
    data?: Record<string, unknown>;
  }> = [
    {
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 'trace_loaded',
      message: 'Loaded trace detail for debug inspection',
      data: {
        run_kind:
          typeof trace.run_kind === 'string' ? trace.run_kind : undefined,
        trace_version:
          typeof trace.trace_version === 'number'
            ? trace.trace_version
            : undefined,
      },
    },
  ];

  const kernelEntry =
    trace.kernel_entry && typeof trace.kernel_entry === 'object'
      ? (trace.kernel_entry as Record<string, unknown>)
      : null;
  if (kernelEntry) {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 'kernel_entry',
      message: 'Behavior kernel entry audit',
      data: {
        accepted: kernelEntry.accepted,
        entry_mode: kernelEntry.entry_mode,
        reject_reasons: kernelEntry.reject_reasons,
      },
    });
  }

  const wi =
    trace.wi && typeof trace.wi === 'object'
      ? (trace.wi as Record<string, unknown>)
      : null;
  if (wi) {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 'wi',
      message: 'World info selection summary',
      data: {
        total_entries: wi.total_entries,
        candidate_ids: wi.candidate_ids,
        activated_ids: wi.activated_ids,
      },
    });
  }

  const metrics =
    trace.metrics && typeof trace.metrics === 'object'
      ? (trace.metrics as Record<string, unknown>)
      : null;
  if (metrics) {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 'metrics',
      message: 'Coordinator metrics summary',
      data: metrics,
    });
  }

  const stageEnvelope =
    trace.stage_envelope && typeof trace.stage_envelope === 'object'
      ? (trace.stage_envelope as Record<string, unknown>)
      : null;
  if (stageEnvelope?.full_path_evidence && typeof stageEnvelope.full_path_evidence === 'object') {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 'full_path_evidence',
      message: 'Full-path evidence available',
      data: stageEnvelope.full_path_evidence as Record<string, unknown>,
    });
  }

  if (typeof trace.s1_input === 'object' && trace.s1_input) {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 's1_input',
      message: 'System 1 prompt captured',
    });
  }

  if (typeof trace.s2_input === 'object' && trace.s2_input) {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 's2_input',
      message: 'System 2 prompt captured',
    });
  }

  if (typeof trace.s2_output === 'string') {
    entries.push({
      timestamp,
      level: 'info',
      trace_id: traceId,
      stage: 's2_output',
      message: 'System 2 output captured',
      data: {
        chars: trace.s2_output.length,
      },
    });
  }

  return entries;
}

function attachClientIdMetadata(
  req: Request,
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const clientId = req.headers.get('x-alan-client-id')?.trim();
  if (!clientId) return metadata;
  return {
    ...(metadata ?? {}),
    client_id: clientId,
  };
}

function resolveClientUserId(
  req: Request,
  explicitUserId?: string,
): string | undefined {
  const explicit = explicitUserId?.trim();
  if (explicit) return explicit;
  const clientId = req.headers.get('x-alan-client-id')?.trim();
  return clientId || undefined;
}

function normalizeResponseLocale(
  value: unknown,
): 'zh' | 'en' | 'ja' | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja';
  return undefined;
}

function normalizeResponseLocalePolicy(
  value: unknown,
): 'follow_user_locale' | 'flexible' | undefined {
  if (value === 'follow_user_locale' || value === 'flexible') {
    return value;
  }
  return undefined;
}

function normalizePreferredOutputLocale(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseLimit(
  value: string | undefined,
  fallback: number,
  max = 200,
): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function parseBooleanFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1'
    || normalized === 'true'
    || normalized === 'yes'
    || normalized === 'on';
}

function maskSecret(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.length <= 8) return '***';
  return `${value.slice(0, 4)}***${value.slice(-4)}`;
}

function isGoalAuditReason(value: string | undefined): boolean {
  return value === 'mission_set'
    || value === 'mission_cleared'
    || value === 'mission_swapped'
    || value === 'mission_invalid_reset_to_baseline'
    || value === 'primary_completed_switch_to_baseline'
    || value === 'secondary_completed_disabled';
}

function toFaultPatch(body: FaultInjectionBody | null | undefined): Partial<FaultInjectionState> {
  if (!body) return {};
  return {
    enabled: body.enabled,
    force_s1_degraded: body.force_s1_degraded,
    force_s2_degraded: body.force_s2_degraded,
    disable_wi: body.disable_wi,
    extra_latency_ms: body.extra_latency_ms,
    force_decision: body.force_decision,
    force_reply_text: body.force_reply_text,
  };
}

async function resolveClawtiScope(input: {
  body: {
    workspace_key?: string;
    user_id?: string;
    character_id?: string;
    product?: string;
  };
  clawtiEngine?: ClawtiEngine;
}): Promise<
  | { kind: 'none' }
  | { kind: 'error'; status: number; code: string; message: string }
  | {
      kind: 'clawti';
      workspaceKey: string;
      userId: string;
      characterId: string;
    }
> {
  const product = typeof input.body.product === 'string'
    ? input.body.product.trim().toLowerCase()
    : undefined;
  const workspaceKey = input.body.workspace_key?.trim();
  const userId = input.body.user_id?.trim();
  const characterId = input.body.character_id?.trim();
  const wantsClawti = product === 'clawti' || product === 'soulvai2';
  const hasClawtiScope =
    Boolean(workspaceKey)
    || Boolean(characterId)
    || wantsClawti;

  if (!hasClawtiScope) {
    return { kind: 'none' };
  }

  if (!input.clawtiEngine) {
    return {
      kind: 'error',
      status: 503,
      code: 'PG_ENGINE_UNAVAILABLE',
      message: 'Clawti PG engine is not configured',
    };
  }

  if (!userId || !characterId) {
    return {
      kind: 'error',
      status: 400,
      code: 'BAD_REQUEST',
      message: 'character_id and user_id are required for clawti-backed api-v1 requests',
    };
  }

  const row = await clawtiQueryOne<{ workspace_key: string }>(
    `SELECT workspace_key
     FROM clawti.vibe_agent
     WHERE id = $1
       AND (
         owner_user_id = $2
         OR (is_public = true AND status = 'active')
       )`,
    [characterId, userId],
  );
  if (!row?.workspace_key) {
    return {
      kind: 'error',
      status: 404,
      code: 'NOT_FOUND',
      message: 'Agent not found or owner mismatch',
    };
  }
  if (workspaceKey && workspaceKey !== row.workspace_key) {
    return {
      kind: 'error',
      status: 400,
      code: 'BAD_REQUEST',
      message: `workspace_key mismatch: body=${workspaceKey}, canonical=${row.workspace_key}`,
    };
  }

  return {
    kind: 'clawti',
    workspaceKey: row.workspace_key,
    userId,
    characterId,
  };
}

export function apiV1Routes(
  engine: AlanEngine,
  proactiveStore: ProactiveMessageStore = new ProactiveMessageStore(),
  pgEngines: ApiV1PgEngines = {},
) {
  const app = new Hono();

  // Reuse existing route implementations and normalize output shape.
  const cardsApp = cardRoutes(engine);
  const presetsApp = presetRoutes(engine);
  const worldbooksApp = worldbookRoutes(engine);
  const modelsApp = modelRoutes(engine);
  const chatApp = chatRoutes(engine);
  const debugApp = debugRoutes(engine);
  const adminApp = adminRoutes(engine);
  const proactiveApp = proactiveRoutes(proactiveStore);

  // ---- Health / State / Metrics ----
  app.get('/api/v1/health', (c) => {
    return c.json({
      ok: true,
      data: {
        status: 'ok',
        agent_id: engine.config.agent_id,
        uptime_s: Math.floor(process.uptime()),
      },
    });
  });

  app.get('/api/v1/state', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const snapshot = await pgEngines.clawti!.getDebugStateSnapshot({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
        });
        const modelRegistry = await loadModelRegistry(opsScope);
        return c.json({
          ok: true,
          data: {
            emotion: snapshot.emotion,
            impulse: snapshot.impulse,
            wi: { total: snapshot.wi_total },
            card: snapshot.card,
            preset: snapshot.preset,
            session: snapshot.session,
            models: {
              s1: {
                base_url: engine.config.system1_base_url,
                model: engine.config.system1_model,
              },
              s2: {
                base_url: engine.config.system2_base_url,
                model: engine.config.system2_model,
              },
              registry: modelRegistry,
            },
            agent_id: clawtiScope.workspaceKey,
            uptime_s: Math.floor(process.uptime()),
          },
        });
      } catch (err) {
        console.error('[api-v1] /state failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const res = await forward(debugApp, '/debug/state', c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/schema', (c) => {
    return c.json({ ok: true, data: buildSchema(engine.config) });
  });

  // ---- Config persistence ----
  const OVERRIDABLE_KEYS: ReadonlySet<keyof AlanConfig> = new Set([
    'fire_threshold', 'user_message_increment', 'session_timeout_hours',
    'wi_weights', 'wi_activation_threshold',
    's1_timeout_ms', 's2_timeout_ms',
    's2_degrade_style', 's2_max_tokens',
    'character_language', 'output_style', 'companion_mode',
    'disabled_guards', 'sampling_preset',
    'debug_mode', 'merge_window_ms',
    'embedding_url', 'embedding_api_key', 'embedding_model',
    'proactive_base_minutes', 'proactive_timezone_offset_hours',
    'proactive_min_minutes', 'proactive_max_minutes',
    'proactive_cooldown_emotion_hours', 'proactive_cooldown_idle_hours',
    'proactive_cooldown_night_checkin_hours', 'proactive_cooldown_commitment_due_hours',
    'proactive_trigger_emotion_min_longing', 'proactive_trigger_emotion_min_gap_hours',
    'proactive_trigger_emotion_message_min_longing',
    'proactive_trigger_idle_min_gap_hours', 'proactive_trigger_idle_message_min_gap_hours',
    'proactive_quiet_hours_start', 'proactive_quiet_hours_end',
    'proactive_quiet_hours_urgent_confidence',
  ] as const);
  const opsScope = opsStoreScopeForEngine(engine);

  app.get('/api/v1/config', async (c) => {
    return c.json({ ok: true, data: await loadConfigOverrides(opsScope) });
  });

  app.post('/api/v1/config', async (c) => {
    const body = await readJsonBody<Record<string, unknown>>(c.req.raw);
    if (!body || typeof body !== 'object') {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'Request body must be a JSON object' },
      }, 400);
    }

    // Filter to only overridable keys
    const filtered: Record<string, unknown> = {};
    const rejected: string[] = [];
    for (const [key, value] of Object.entries(body)) {
      if (OVERRIDABLE_KEYS.has(key as keyof AlanConfig)) {
        filtered[key] = value;
      } else {
        rejected.push(key);
      }
    }

    // Merge with existing overrides
    const existing = await loadConfigOverrides(opsScope);
    const merged = { ...existing, ...filtered };
    await saveConfigOverrides(opsScope, merged);

    // Apply to the live engine config
    applyConfigOverridesToConfig(engine.config, merged);

    return c.json({
      ok: true,
      data: {
        saved: Object.keys(filtered),
        rejected,
        overrides: merged,
      },
    });
  });

  app.get('/api/v1/metrics', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const last = parseLimit(c.req.query('last') ?? undefined, 10, 500);
        const metrics = await pgEngines.clawti!.listMetrics({
          workspace_key: clawtiScope.workspaceKey,
          limit: last,
        });
        return c.json({ ok: true, data: { metrics, count: metrics.length } });
      } catch (err) {
        console.error('[api-v1] /metrics failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/metrics${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Cards ----
  app.get('/api/v1/cards', async (c) => {
    const res = await forward(cardsApp, '/admin/cards', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/upload', async (c) => {
    const res = await forward(cardsApp, '/admin/cards/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/cards/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(cardsApp, `/admin/cards/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(cardsApp, `/admin/cards/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/cards/:id/export-alan', async (c) => {
    const id = c.req.param('id');
    const search = new URL(c.req.raw.url).search;
    const res = await forward(cardsApp, `/admin/cards/${id}/export-alan${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/create', async (c) => {
    const res = await forward(cardsApp, '/admin/cards/create', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/cards/generate', async (c) => {
    const res = await forward(cardsApp, '/admin/cards/generate', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Presets ----
  app.get('/api/v1/presets', async (c) => {
    const res = await forward(presetsApp, '/admin/presets', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/upload', async (c) => {
    const res = await forward(presetsApp, '/admin/presets/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/presets/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/enable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/enable`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/presets/:id/disable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(presetsApp, `/admin/presets/${id}/disable`, c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Worldbooks ----
  app.get('/api/v1/worldbooks', async (c) => {
    const res = await forward(worldbooksApp, '/admin/worldbooks', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/upload', async (c) => {
    const res = await forward(worldbooksApp, '/admin/worldbooks/upload', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/worldbooks/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/activate', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/activate`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/enable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/enable`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/worldbooks/:id/disable', async (c) => {
    const id = c.req.param('id');
    const res = await forward(worldbooksApp, `/admin/worldbooks/${id}/disable`, c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Models ----
  app.get('/api/v1/models', async (c) => {
    const res = await forward(modelsApp, '/admin/models', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models/parse', async (c) => {
    const res = await forward(modelsApp, '/admin/models/parse', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models/probe', async (c) => {
    const res = await forward(modelsApp, '/admin/models/probe', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/models', async (c) => {
    const res = await forward(modelsApp, '/admin/models', c, 'POST');
    return wrapForward(c, res);
  });

  app.put('/api/v1/models/active', async (c) => {
    const res = await forward(modelsApp, '/admin/models/active', c, 'PUT');
    return wrapForward(c, res);
  });

  app.delete('/api/v1/models/:id', async (c) => {
    const id = c.req.param('id');
    const res = await forward(modelsApp, `/admin/models/${id}`, c, 'DELETE');
    return wrapForward(c, res);
  });

  // ---- Chat ----
  app.get('/api/v1/chat/sessions', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const limit = parseLimit(c.req.query('limit') ?? undefined, 20);
        const sessions = await pgEngines.clawti!.listChatSessions({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
          limit,
        });
        return c.json({ ok: true, data: { sessions, count: sessions.length } });
      } catch (err) {
        console.error('[api-v1] /chat/sessions failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(chatApp, `/chat/sessions${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/chat/history', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const limit = parseLimit(c.req.query('limit') ?? undefined, 50);
        const messages = await pgEngines.clawti!.getChatHistory({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
          session_id: c.req.query('session_id') ?? undefined,
          limit,
        });
        return c.json({ ok: true, data: { messages, count: messages.length } });
      } catch (err) {
        console.error('[api-v1] /chat/history failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(chatApp, `/chat/history${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/chat/messages', async (c) => {
    const body = await readJsonBody<ChatMessageBody>(c.req.raw);
    const attachmentGate = gateAttachments({
      attachments: body?.attachments,
      supportedModalities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({
        ok: false,
        error: {
          code: attachmentGate.error?.code ?? 'ATTACHMENT_MODALITY_UNSUPPORTED',
          message: attachmentGate.error?.message ?? 'attachments are not supported',
        },
      }, (attachmentGate.status ?? 400) as any);
    }

    if (!body?.message || body.message.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'message is required' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }

      const metadata = attachClientIdMetadata(c.req.raw, body.metadata);
      const responseLocale = normalizeResponseLocale(body.response_locale);
      const eventMetadata = {
        ...(metadata ?? {}),
        ...(responseLocale ? { response_locale: responseLocale } : {}),
        ...(normalizeResponseLocalePolicy(body.locale_policy)
          ? { response_locale_policy: normalizeResponseLocalePolicy(body.locale_policy) }
          : {}),
        ...(normalizePreferredOutputLocale(body.explicit_language_override)
          ? {
              explicit_language_override: normalizePreferredOutputLocale(
                body.explicit_language_override,
              ),
            }
          : {}),
        ...(normalizePreferredOutputLocale(body.preferred_output_locale)
          ? {
              preferred_output_locale: normalizePreferredOutputLocale(
                body.preferred_output_locale,
              ),
            }
          : {}),
      };

      const result = clawtiScope.kind === 'clawti'
        ? await pgEngines.clawti!.run(
            clawtiScope.workspaceKey,
            {
              trigger: body.trigger ?? 'user_message',
              content: body.message,
              timestamp: body.timestamp ?? new Date().toISOString(),
              metadata: eventMetadata,
            },
            {
              userId: clawtiScope.userId,
              characterId: clawtiScope.characterId,
              domainProfile: body.domain_profile ?? 'companion_safe',
            },
          )
        : await engine.inbox.submit({
            trigger: body.trigger ?? 'user_message',
            content: body.message,
            timestamp: body.timestamp ?? new Date().toISOString(),
            metadata: metadata,
          });

      const derivedDisplaySegments = result.display_segments ?? null;

      return c.json({
        ok: true,
        data: {
          trace_id: result.trace_id,
          decision: result.decision,
          reply: result.reply ?? '',
          segments: result.segments,
          display_segments: derivedDisplaySegments,
          delivery_mode: result.delivery_mode,
          merged_messages: result.merged_messages,
          artifact_bundle: result.artifact_bundle,
          actions: result.actions,
          impulse: result.impulse,
          emotion: result.emotion,
          goal_runtime: result.goal_runtime,
          kernel_entry: result.kernel_entry,
          metrics: result.metrics,
        },
      });
    } catch (err) {
      console.error('[api-v1] /chat/messages failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.get('/api/v1/public-profile', async (c) => {
    try {
      const clawtiScope = await resolveClawtiScope({
        body: {
          workspace_key: c.req.query('workspace_key') ?? undefined,
          character_id: c.req.query('character_id') ?? undefined,
          user_id: c.req.query('user_id') ?? undefined,
        },
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }

      const userId = c.req.query('user_id')?.trim() || undefined;
      const result = clawtiScope.kind === 'clawti'
        ? await pgEngines.clawti!.getPublicProfile({
            workspace_key: clawtiScope.workspaceKey,
            character_id: clawtiScope.characterId,
            user_id: clawtiScope.userId,
          })
        : await engine.getPublicProfile({ user_id: userId });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /public-profile failed:', err);
      return c.json({
        ok: false,
        error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) },
      }, 500);
    }
  });

  app.get('/api/v1/plaza/read', async (c) => {
    const userId = c.req.query('user_id');
    if (!userId || userId.trim().length === 0) {
      return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'user_id is required' } }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body: {
          workspace_key: c.req.query('workspace_key') ?? undefined,
          character_id: c.req.query('character_id') ?? undefined,
          user_id: userId,
        },
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }

      const result = clawtiScope.kind === 'clawti'
        ? await pgEngines.clawti!.getPlazaReadModel({
            workspace_key: clawtiScope.workspaceKey,
            character_id: clawtiScope.characterId,
            user_id: clawtiScope.userId,
          })
        : await engine.getPlazaReadModel({ user_id: userId });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /plaza/read failed:', err);
      return c.json({
        ok: false,
        error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) },
      }, 500);
    }
  });

  app.post('/api/v1/feed/posts/compose', async (c) => {
    const body = await readJsonBody<FeedComposePostBody>(c.req.raw);
    if (!body?.trigger_source) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'trigger_source is required' },
      }, 400);
    }

    const allowedTriggers = new Set<FeedTriggerSource>([
      'chat_event',
      'milestone_event',
      'inactivity_event',
      'fallback_cron',
      'user_command',
    ]);
    if (!allowedTriggers.has(body.trigger_source)) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'trigger_source is invalid' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }
      if (clawtiScope.kind !== 'clawti') {
        return c.json({
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'feed compose requires clawti-backed workspace scope',
          },
        }, 400);
      }

      const result = await composeFeedPost(engine.config, {
        workspaceKey: clawtiScope.workspaceKey,
        triggerSource: body.trigger_source,
        extraContext: body.extra_context?.trim() || undefined,
        responseLocale: normalizeResponseLocale(body.response_locale),
      });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /feed/posts/compose failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.post('/api/v1/feed/replies/compose', async (c) => {
    const body = await readJsonBody<FeedComposeReplyBody>(c.req.raw);
    if (!body?.post_content || body.post_content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'post_content is required' },
      }, 400);
    }
    if (!body?.comment_content || body.comment_content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'comment_content is required' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }
      if (clawtiScope.kind !== 'clawti') {
        return c.json({
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'feed reply compose requires clawti-backed workspace scope',
          },
        }, 400);
      }

      const result = await composeFeedReply(engine.config, {
        workspaceKey: clawtiScope.workspaceKey,
        postContent: body.post_content.trim(),
        commentContent: body.comment_content.trim(),
        responseLocale: normalizeResponseLocale(body.response_locale),
      });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /feed/replies/compose failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.post('/api/v1/feed/comments/compose', async (c) => {
    const body = await readJsonBody<FeedComposeCommentBody>(c.req.raw);
    if (!body?.post_content || body.post_content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'post_content is required' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }
      if (clawtiScope.kind !== 'clawti') {
        return c.json({
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'feed comment compose requires clawti-backed workspace scope',
          },
        }, 400);
      }

      const result = await composeFeedComment(engine.config, {
        workspaceKey: clawtiScope.workspaceKey,
        postContent: body.post_content.trim(),
        responseLocale: normalizeResponseLocale(body.response_locale),
      });
      return c.json({ ok: true, data: result });
    } catch (err) {
      console.error('[api-v1] /feed/comments/compose failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.post('/api/v1/feed/world-response', async (c) => {
    const body = await readJsonBody<FeedWorldResponseBody>(c.req.raw);
    if (!body?.post_content || body.post_content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'post_content is required' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }
      if (clawtiScope.kind !== 'clawti') {
        return c.json({
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'feed world response requires clawti-backed workspace scope',
          },
        }, 400);
      }

      if (body.action_hint === 'pass_by') {
        return c.json({
          ok: true,
          data: {
            action_type: 'pass_by',
            content: null,
            source: 'alan-bot-service',
          },
        });
      }

      try {
        const result = await composeFeedComment(engine.config, {
          workspaceKey: clawtiScope.workspaceKey,
          postContent: body.post_content.trim(),
          responseLocale: normalizeResponseLocale(body.response_locale),
        });

        return c.json({
          ok: true,
          data: {
            action_type: 'comment',
            content: result.content,
            source: result.source,
          },
        });
      } catch (commentError) {
        console.error('[api-v1] /feed/world-response comment fallback:', commentError);
        return c.json({
          ok: true,
          data: {
            action_type: 'pass_by',
            content: null,
            source: 'alan-bot-service',
          },
        });
      }
    } catch (err) {
      console.error('[api-v1] /feed/world-response failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  app.post('/api/v1/chat/messages/stream', async (c) => {
    const body = await readJsonBody<ChatMessageBody>(c.req.raw);
    const attachmentGate = gateAttachments({
      attachments: body?.attachments,
      supportedModalities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({
        ok: false,
        error: {
          code: attachmentGate.error?.code ?? 'ATTACHMENT_MODALITY_UNSUPPORTED',
          message: attachmentGate.error?.message ?? 'attachments are not supported',
        },
      }, (attachmentGate.status ?? 400) as any);
    }

    if (!body?.message || body.message.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'message is required' },
      }, 400);
    }

    try {
      const clawtiScope = await resolveClawtiScope({
        body,
        clawtiEngine: pgEngines.clawti,
      });
      if (clawtiScope.kind === 'error') {
        return c.json({
          ok: false,
          error: { code: clawtiScope.code, message: clawtiScope.message },
        }, clawtiScope.status as any);
      }

      const metadata = attachClientIdMetadata(c.req.raw, body.metadata);
      const responseLocale = normalizeResponseLocale(body.response_locale);
      const eventMetadata = {
        ...(metadata ?? {}),
        ...(responseLocale ? { response_locale: responseLocale } : {}),
        ...(normalizeResponseLocalePolicy(body.locale_policy)
          ? { response_locale_policy: normalizeResponseLocalePolicy(body.locale_policy) }
          : {}),
        ...(normalizePreferredOutputLocale(body.explicit_language_override)
          ? {
              explicit_language_override: normalizePreferredOutputLocale(
                body.explicit_language_override,
              ),
            }
          : {}),
        ...(normalizePreferredOutputLocale(body.preferred_output_locale)
          ? {
              preferred_output_locale: normalizePreferredOutputLocale(
                body.preferred_output_locale,
              ),
            }
          : {}),
      };

      const result = clawtiScope.kind === 'clawti'
        ? await pgEngines.clawti!.run(
            clawtiScope.workspaceKey,
            {
              trigger: body.trigger ?? 'user_message',
              content: body.message,
              timestamp: body.timestamp ?? new Date().toISOString(),
              metadata: eventMetadata,
            },
            {
              userId: clawtiScope.userId,
              characterId: clawtiScope.characterId,
              domainProfile: body.domain_profile ?? 'companion_safe',
            },
          )
        : await engine.inbox.submit({
            trigger: body.trigger ?? 'user_message',
            content: body.message,
            timestamp: body.timestamp ?? new Date().toISOString(),
            metadata: metadata,
          });

      return streamSSE(c, async (sse) => {
        await sse.writeSSE({
          event: 'start',
          data: JSON.stringify({
            type: 'start',
            trace_id: result.trace_id,
            decision: result.decision,
          }),
        });

        let reply = '';
        let usage: { input_tokens: number; output_tokens: number } | null = null;
        const segmentParser = new IncrementalSegmentParser();

        if (result.stream) {
          for await (const chunk of result.stream) {
            if (chunk.type === 'text_delta' && chunk.text) {
              reply += chunk.text;
              await sse.writeSSE({
                event: 'delta',
                data: JSON.stringify({
                  type: 'delta',
                  text: chunk.text,
                }),
              });
              // Emit incremental segment boundary events
              const boundaryEvents = segmentParser.feed(chunk.text);
              for (const evt of boundaryEvents) {
                await sse.writeSSE({
                  event: evt.kind,
                  data: JSON.stringify({
                    type: evt.kind,
                    segment_index: evt.segmentIndex,
                    segment_type: evt.segmentType,
                  }),
                });
              }
            } else if (chunk.type === 'stop' && chunk.usage) {
              usage = chunk.usage;
            }
          }
        } else if (result.reply) {
          reply = result.reply;
          await sse.writeSSE({
            event: 'delta',
            data: JSON.stringify({
              type: 'delta',
              text: result.reply,
            }),
          });
          // Feed buffered reply to parser
          const boundaryEvents = segmentParser.feed(result.reply);
          for (const evt of boundaryEvents) {
            await sse.writeSSE({
              event: evt.kind,
              data: JSON.stringify({
                type: evt.kind,
                segment_index: evt.segmentIndex,
                segment_type: evt.segmentType,
              }),
            });
          }
        }

        // Finalize segment parser
        const finishEvents = segmentParser.finish();
        for (const evt of finishEvents) {
          await sse.writeSSE({
            event: evt.kind,
            data: JSON.stringify({
              type: evt.kind,
              segment_index: evt.segmentIndex,
              segment_type: evt.segmentType,
            }),
          });
        }

        const finalReply = reply || result.reply || '';
        const derivedDisplaySegments = result.display_segments ?? null;
        // Emit segments_complete whenever display_segments is non-empty
        if (derivedDisplaySegments && derivedDisplaySegments.length > 0) {
          await sse.writeSSE({
            event: 'segments_complete',
            data: JSON.stringify({
              type: 'segments_complete',
              segment_source: result.display_segment_source ?? null,
              display_segments: derivedDisplaySegments,
            }),
          });
        }
        await sse.writeSSE({
          event: 'done',
          data: JSON.stringify({
            type: 'done',
            trace_id: result.trace_id,
            decision: result.decision,
            reply: finalReply,
            segments: result.segments,
            display_segments: derivedDisplaySegments,
            delivery_mode: result.delivery_mode,
            merged_messages: result.merged_messages,
            artifact_bundle: result.artifact_bundle,
            usage,
            actions: result.actions,
            impulse: result.impulse,
            emotion: result.emotion,
            goal_runtime: result.goal_runtime,
            kernel_entry: result.kernel_entry,
            metrics: result.metrics,
          }),
        });
      });
    } catch (err) {
      console.error('[api-v1] /chat/messages/stream failed:', err);
      return c.json({
        ok: false,
        error: {
          code: 'ENGINE_ERROR',
          message: err instanceof Error ? err.message : String(err),
        },
      }, 500);
    }
  });

  // ---- Proactive ----
  app.get('/api/v1/proactive/messages', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const unreadOnly = c.req.query('unread') === 'true';
        const limit = parseLimit(c.req.query('limit') ?? undefined, 50, 100);
        const messages = await pgEngines.clawti!.listProactiveMessages({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          unread_only: unreadOnly,
          limit,
        });
        return c.json({ ok: true, data: { messages, total: messages.length } });
      } catch (err) {
        console.error('[api-v1] /proactive/messages failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const search = new URL(c.req.raw.url).search;
    const res = await forward(proactiveApp, `/proactive/messages${search}`, c, 'GET');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.get('/api/v1/proactive/status', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const status = await pgEngines.clawti!.getProactiveStatus({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
        });
        return c.json({ ok: true, data: status });
      } catch (err) {
        console.error('[api-v1] /proactive/status failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(proactiveApp, '/proactive/status', c, 'GET');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/check', async (c) => {
    const body = (await readJsonBody<ProactiveEvaluateBody>(c.req.raw)) ?? {} as ProactiveEvaluateBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: resolvedUserId,
        product: body.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const request: ProactiveEvaluateBody = {
          now_iso: body.now_iso,
          local_hour: body.local_hour,
          hours_since_last_interaction: body.hours_since_last_interaction,
          turn_count: body.turn_count,
          bootstrap_mode: body.bootstrap_mode,
          goal_user_id: body.goal_user_id,
          due_commitments: body.due_commitments,
          emotion_override: body.emotion_override,
          response_locale: normalizeResponseLocale(body.response_locale),
          locale_policy: normalizeResponseLocalePolicy(body.locale_policy),
          explicit_language_override: normalizePreferredOutputLocale(
            body.explicit_language_override,
          ),
          preferred_output_locale: normalizePreferredOutputLocale(
            body.preferred_output_locale,
          ),
        };
        const result = await pgEngines.clawti!.runProactiveCheck({
          workspace_key: clawtiScope.workspaceKey,
          user_id: body.goal_user_id?.trim() || clawtiScope.userId,
          character_id: clawtiScope.characterId,
          request,
        });
        return c.json({ ok: true, data: result });
      } catch (err) {
        console.error('[api-v1] /proactive/check failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    return c.json(
      {
        ok: false,
        error: {
          code: 'NOT_SUPPORTED',
          message: 'proactive check is only supported for clawti/soulvai2 PG engines',
        },
      },
      501,
    );
  });
  app.post('/api/v1/proactive/messages/:id/read', async (c) => {
    const body = (await readJsonBody<GoalUserBody>(c.req.raw)) ?? {} as GoalUserBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: (body as any).workspace_key,
        character_id: (body as any).character_id,
        user_id: resolvedUserId,
        product: (body as any).product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const ok = await pgEngines.clawti!.markProactiveMessageRead({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          id: c.req.param('id'),
        });
        if (!ok) {
          return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found' } }, 404);
        }
        return c.json({ ok: true });
      } catch (err) {
        console.error('[api-v1] /proactive/messages/:id/read failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const id = c.req.param('id');
    const res = await forward(proactiveApp, `/proactive/messages/${id}/read`, c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/messages/:id/mute', async (c) => {
    const body = (await readJsonBody<GoalUserBody>(c.req.raw)) ?? {} as GoalUserBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: (body as any).workspace_key,
        character_id: (body as any).character_id,
        user_id: resolvedUserId,
        product: (body as any).product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const ok = await pgEngines.clawti!.muteProactiveMessage({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          id: c.req.param('id'),
        });
        if (!ok) {
          return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found' } }, 404);
        }
        return c.json({ ok: true });
      } catch (err) {
        console.error('[api-v1] /proactive/messages/:id/mute failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const id = c.req.param('id');
    const res = await forward(proactiveApp, `/proactive/messages/${id}/mute`, c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.post('/api/v1/proactive/messages', async (c) => {
    const body = await readJsonBody<ProactiveMessageBody>(c.req.raw);
    const resolvedUserId = resolveClientUserId(c.req.raw, body?.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: resolvedUserId,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!body?.content) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'content is required' } }, 400);
      }
      try {
        const msg = await pgEngines.clawti!.enqueueProactiveMessage({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          message: {
            characterId: body.characterId ?? clawtiScope.characterId,
            content: body.content,
            triggerReason: body.triggerReason,
            triggerType: body.triggerType,
            triggerConfidence: body.triggerConfidence,
            triggerRank: body.triggerRank,
            triggerMetadata: body.triggerMetadata,
            richPayload: body.richPayload,
            goalContext: body.goalContext,
          },
        });
        return c.json({ ok: true, data: msg }, 201);
      } catch (err) {
        console.error('[api-v1] /proactive/messages create failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(proactiveApp, '/proactive/messages', c, 'POST');
    return wrapForwardFlattenEnvelope(c, res);
  });

  app.get('/api/v1/proactive/policy', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const info = await pgEngines.clawti!.getProactivePolicyInfo({
          workspace_key: clawtiScope.workspaceKey,
        });
        return c.json({ ok: true, data: { status: 'ok', ...info } });
      } catch (err) {
        console.error('[api-v1] /proactive/policy failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/proactive/policy', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy', async (c) => {
    const body = await readJsonBody<ProactivePolicyBody>(c.req.raw);
    const resolvedUserId = resolveClientUserId(c.req.raw, body?.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: resolvedUserId,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!body || (!body.cooldown_hours_by_type && !body.quiet_hours)) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'cooldown_hours_by_type or quiet_hours is required' } }, 400);
      }
      try {
        const policy = await pgEngines.clawti!.updateProactivePolicy({
          workspace_key: clawtiScope.workspaceKey,
          patch: {
            cooldown_hours_by_type: body.cooldown_hours_by_type,
            quiet_hours: body.quiet_hours,
          },
          actor: body.actor,
          reason: body.reason,
        });
        return c.json({ ok: true, data: { status: 'ok', policy } });
      } catch (err) {
        console.error('[api-v1] /proactive/policy update failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/proactive/policy', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy/reset', async (c) => {
    const body = (await readJsonBody<ProactiveTemplateApplyBody>(c.req.raw)) ?? {} as ProactiveTemplateApplyBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: resolvedUserId,
        product: body.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const policy = await pgEngines.clawti!.resetProactivePolicy({
          workspace_key: clawtiScope.workspaceKey,
          actor: body.actor,
          reason: body.reason,
        });
        return c.json({ ok: true, data: { status: 'ok', policy } });
      } catch (err) {
        console.error('[api-v1] /proactive/policy/reset failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/proactive/policy/reset', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/policy/templates', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      return c.json({ ok: true, data: { status: 'ok', templates: pgEngines.clawti!.listProactivePolicyTemplates() } });
    }
    const res = await forward(adminApp, '/admin/proactive/policy/templates', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/policy/templates/:id/apply', async (c) => {
    const body = (await readJsonBody<ProactiveTemplateApplyBody>(c.req.raw)) ?? {} as ProactiveTemplateApplyBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: resolvedUserId,
        product: body.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const templateId = c.req.param('id');
        const policy = await pgEngines.clawti!.applyProactivePolicyTemplate({
          workspace_key: clawtiScope.workspaceKey,
          template_id: templateId,
          actor: body.actor,
          reason: body.reason,
        });
        if (!policy) {
          return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'template not found' } }, 404);
        }
        return c.json({ ok: true, data: { status: 'ok', template_id: templateId, policy } });
      } catch (err) {
        console.error('[api-v1] /proactive/policy/templates/:id/apply failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const id = c.req.param('id');
    const res = await forward(adminApp, `/admin/proactive/policy/templates/${id}/apply`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/policy/audit', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const limit = parseLimit(c.req.query('limit') ?? undefined, 20, 200);
        const entries = await pgEngines.clawti!.getProactivePolicyAudit({
          workspace_key: clawtiScope.workspaceKey,
          limit,
        });
        return c.json({ ok: true, data: { status: 'ok', entries, total: entries.length } });
      } catch (err) {
        console.error('[api-v1] /proactive/policy/audit failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/proactive/policy/audit${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/proactive/evaluate', async (c) => {
    const body = (await readJsonBody<ProactiveEvaluateBody>(c.req.raw)) ?? {} as ProactiveEvaluateBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: resolvedUserId,
        product: body.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const responseLocale = normalizeResponseLocale(body.response_locale);
        const result = await pgEngines.clawti!.evaluateProactiveNow({
          workspace_key: clawtiScope.workspaceKey,
          user_id: body.goal_user_id?.trim() || clawtiScope.userId,
          request: {
            ...body,
            response_locale: responseLocale,
            locale_policy: normalizeResponseLocalePolicy(body.locale_policy),
            explicit_language_override: normalizePreferredOutputLocale(
              body.explicit_language_override,
            ),
            preferred_output_locale: normalizePreferredOutputLocale(
              body.preferred_output_locale,
            ),
          },
        });
        return c.json({ ok: true, data: { status: 'ok', ...result } });
      } catch (err) {
        console.error('[api-v1] /proactive/evaluate failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/proactive/evaluate', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/proactive/evaluate', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const request: ProactiveEvaluateBody = {
          now_iso: c.req.query('now_iso') ?? undefined,
          local_hour: c.req.query('local_hour') ? Number(c.req.query('local_hour')) : undefined,
          hours_since_last_interaction: c.req.query('hours_since_last_interaction')
            ? Number(c.req.query('hours_since_last_interaction'))
            : undefined,
          goal_user_id: c.req.query('goal_user_id') ?? undefined,
          emotion_override: {
            joy: c.req.query('emotion_joy') ? Number(c.req.query('emotion_joy')) : undefined,
            sadness: c.req.query('emotion_sadness') ? Number(c.req.query('emotion_sadness')) : undefined,
            anger: c.req.query('emotion_anger') ? Number(c.req.query('emotion_anger')) : undefined,
            anxiety: c.req.query('emotion_anxiety') ? Number(c.req.query('emotion_anxiety')) : undefined,
            longing: c.req.query('emotion_longing') ? Number(c.req.query('emotion_longing')) : undefined,
            trust: c.req.query('emotion_trust') ? Number(c.req.query('emotion_trust')) : undefined,
          },
          response_locale: normalizeResponseLocale(
            c.req.query('response_locale') ?? undefined,
          ),
        };
        const result = await pgEngines.clawti!.evaluateProactiveNow({
          workspace_key: clawtiScope.workspaceKey,
          user_id: request.goal_user_id?.trim() || clawtiScope.userId,
          request,
        });
        return c.json({ ok: true, data: { status: 'ok', ...result } });
      } catch (err) {
        console.error('[api-v1] /proactive/evaluate GET failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/proactive/evaluate${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Goals ----
  app.get('/api/v1/goals/state', async (c) => {
    const reqUrl = new URL(c.req.raw.url);
    const queryUserId = reqUrl.searchParams.get('user_id') ?? undefined;
    const resolvedUserId = resolveClientUserId(c.req.raw, queryUserId);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: reqUrl.searchParams.get('workspace_key') ?? undefined,
        character_id: reqUrl.searchParams.get('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: reqUrl.searchParams.get('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const state = await pgEngines.clawti!.getGoalState({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
        });
        return c.json({ ok: true, data: { status: 'ok', user_id: resolvedUserId ?? clawtiScope.userId, ...state } });
      } catch (err) {
        console.error('[api-v1] /goals/state failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const search = resolvedUserId
      ? `?user_id=${encodeURIComponent(resolvedUserId)}`
      : reqUrl.search;
    const res = await forward(adminApp, `/admin/goals/state${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/goals/audit', async (c) => {
    const reqUrl = new URL(c.req.raw.url);
    const queryUserId = reqUrl.searchParams.get('user_id') ?? undefined;
    const resolvedUserId = resolveClientUserId(c.req.raw, queryUserId);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: reqUrl.searchParams.get('workspace_key') ?? undefined,
        character_id: reqUrl.searchParams.get('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: reqUrl.searchParams.get('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      const reasonRaw = reqUrl.searchParams.get('reason')?.trim() ?? undefined;
      if (reasonRaw && !isGoalAuditReason(reasonRaw)) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'reason is invalid' } }, 400);
      }
      try {
        const limit = parseLimit(reqUrl.searchParams.get('limit') ?? undefined, 20, 200);
        const audit = await pgEngines.clawti!.getGoalAudit({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          query: {
            limit,
            reason: reasonRaw as any,
          },
        });
        return c.json({ ok: true, data: { status: 'ok', user_id: resolvedUserId ?? clawtiScope.userId, count: audit.length, audit } });
      } catch (err) {
        console.error('[api-v1] /goals/audit failed:', err);
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    if (resolvedUserId) {
      reqUrl.searchParams.set('user_id', resolvedUserId);
    }
    const search = reqUrl.searchParams.toString();
    const res = await forward(
      adminApp,
      `/admin/goals/audit${search ? `?${search}` : ''}`,
      c,
      'GET',
    );
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission', async (c) => {
    const body = (await readJsonBody<GoalMissionBody>(c.req.raw)) ?? {} as GoalMissionBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: (body as any).workspace_key,
        character_id: (body as any).character_id,
        user_id: resolvedUserId,
        product: (body as any).product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!body.primary_goal_id?.trim()) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'primary_goal_id is required' } }, 400);
      }
      if (body.secondary_goal_id?.trim() && body.secondary_goal_id.trim() === body.primary_goal_id.trim()) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'secondary_goal_id must differ from primary_goal_id' } }, 400);
      }
      try {
        const state = await pgEngines.clawti!.setMissionGoals({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
          mission: {
            primary_goal_id: body.primary_goal_id.trim(),
            secondary_goal_id: body.secondary_goal_id?.trim() || undefined,
          },
        });
        return c.json({ ok: true, data: { status: 'ok', user_id: resolvedUserId ?? clawtiScope.userId, ...state } });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isValidationError = message.includes('goal_id')
          || message.includes('primary_goal_id')
          || message.includes('secondary_goal_id');
        return c.json({ ok: false, error: { code: isValidationError ? 'BAD_REQUEST' : 'ENGINE_ERROR', message } }, isValidationError ? 400 : 500);
      }
    }
    const requestBody: GoalMissionBody = {
      ...body,
      user_id: resolvedUserId,
    };
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    }));
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission/clear', async (c) => {
    const body = (await readJsonBody<GoalUserBody>(c.req.raw)) ?? {} as GoalUserBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: (body as any).workspace_key,
        character_id: (body as any).character_id,
        user_id: resolvedUserId,
        product: (body as any).product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const state = await pgEngines.clawti!.clearMissionGoals({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
        });
        return c.json({ ok: true, data: { status: 'ok', user_id: resolvedUserId ?? clawtiScope.userId, ...state } });
      } catch (err) {
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: resolvedUserId }),
    }));
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/mission/swap', async (c) => {
    const body = (await readJsonBody<GoalUserBody>(c.req.raw)) ?? {} as GoalUserBody;
    const resolvedUserId = resolveClientUserId(c.req.raw, body.user_id);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: (body as any).workspace_key,
        character_id: (body as any).character_id,
        user_id: resolvedUserId,
        product: (body as any).product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const result = await pgEngines.clawti!.swapMissionGoals({
          workspace_key: clawtiScope.workspaceKey,
          user_id: resolvedUserId ?? clawtiScope.userId,
        });
        if (!result.swapped) {
          return c.json({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'active mission with secondary_goal_id is required to swap' },
          }, 400);
        }
        return c.json({
          ok: true,
          data: { status: 'ok', user_id: resolvedUserId ?? clawtiScope.userId, swapped: true, transition: result.transition, ...result.state },
        });
      } catch (err) {
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await adminApp.request(new Request('http://internal/admin/goals/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: resolvedUserId }),
    }));
    return wrapForward(c, res);
  });

  app.get('/api/v1/goals/config', async (c) => {
    const resolvedUserId = resolveClientUserId(c.req.raw, c.req.query('user_id') ?? undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: resolvedUserId,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const result = await pgEngines.clawti!.getGoalConfig({
          workspace_key: clawtiScope.workspaceKey,
        });
        return c.json({ ok: true, data: { status: 'ok', ...result } });
      } catch (err) {
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/goals/config', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/config', async (c) => {
    const body = await readJsonBody<Record<string, unknown>>(c.req.raw);
    const resolvedUserId = resolveClientUserId(c.req.raw, typeof body?.user_id === 'string' ? body.user_id : undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: typeof body?.workspace_key === 'string' ? body.workspace_key : undefined,
        character_id: typeof body?.character_id === 'string' ? body.character_id : undefined,
        user_id: resolvedUserId,
        product: typeof body?.product === 'string' ? body.product : undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!body) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'invalid JSON body' } }, 400);
      }
      try {
        const rawConfig = typeof body.config !== 'undefined' ? body.config : body;
        const result = await pgEngines.clawti!.saveGoalConfig({
          workspace_key: clawtiScope.workspaceKey,
          raw: rawConfig,
        });
        return c.json({ ok: true, data: { status: 'ok', ...result } });
      } catch (err) {
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/goals/config', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/goals/config/validate', async (c) => {
    const body = await readJsonBody<Record<string, unknown>>(c.req.raw);
    const resolvedUserId = resolveClientUserId(c.req.raw, typeof body?.user_id === 'string' ? body.user_id : undefined);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: typeof body?.workspace_key === 'string' ? body.workspace_key : undefined,
        character_id: typeof body?.character_id === 'string' ? body.character_id : undefined,
        user_id: resolvedUserId,
        product: typeof body?.product === 'string' ? body.product : undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({ ok: false, error: { code: clawtiScope.code, message: clawtiScope.message } }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!body) {
        return c.json({ ok: false, error: { code: 'BAD_REQUEST', message: 'invalid JSON body' } }, 400);
      }
      try {
        const rawConfig = typeof body.config !== 'undefined' ? body.config : body;
        const result = await pgEngines.clawti!.validateGoalConfig({
          raw: rawConfig,
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            path: `pg://clawti.alan_goal_config/${clawtiScope.workspaceKey}`,
            config: result.config,
            warnings: result.warnings,
          },
        });
      } catch (err) {
        return c.json({ ok: false, error: { code: 'ENGINE_ERROR', message: err instanceof Error ? err.message : String(err) } }, 500);
      }
    }
    const res = await forward(adminApp, '/admin/goals/config/validate', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Testing ----
  app.get('/api/v1/testing/reply-mode', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const payload = await pgEngines.clawti!.getReplyTestMode({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
        });
        return c.json({ ok: true, data: payload });
      } catch (err) {
        console.error('[api-v1] /testing/reply-mode failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const res = await forward(adminApp, '/admin/testing/reply-mode', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/testing/reply-mode', async (c) => {
    const body = await readJsonBody<ReplyModeBody>(c.req.raw);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: body?.user_id,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      if (!isReplyTestMode(body?.mode)) {
        return c.json({
          ok: false,
          error: {
            code: 'BAD_REQUEST',
            message: 'mode must be one of normal, force_reply, force_canned',
          },
        }, 400);
      }
      try {
        const payload = body.mode === 'normal'
          ? buildReplyModePayload(
              await pgEngines.clawti!.setFaultInjectionState({
                workspace_key: clawtiScope.workspaceKey,
                reset: true,
              }),
            )
          : await pgEngines.clawti!.setReplyTestMode({
              workspace_key: clawtiScope.workspaceKey,
              user_id: clawtiScope.userId,
              mode: body.mode,
              canned_text: body.canned_text,
            });
        return c.json({ ok: true, data: payload });
      } catch (err) {
        console.error('[api-v1] /testing/reply-mode failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const req = new Request('http://internal/admin/testing/reply-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const res = await adminApp.request(req);
    return wrapForward(c, res);
  });

  // ---- Companion Memory / Admin ----
  app.get('/api/v1/memory/commitments', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const rawStatus = c.req.query('status');
        const status =
          rawStatus === 'open' || rawStatus === 'done' || rawStatus === 'cancelled'
            ? rawStatus
            : 'all';
        const limit = parseLimit(c.req.query('limit') ?? undefined, 50);
        const commitments = await pgEngines.clawti!.listCommitments({
          workspace_key: clawtiScope.workspaceKey,
          status,
          limit,
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            commitments,
            total: commitments.length,
          },
        });
      } catch (err) {
        console.error('[api-v1] /memory/commitments failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/commitments${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/memory/snapshot', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const snapshot = await pgEngines.clawti!.getStructuredMemorySnapshot({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
          fact_limit: parseLimit(c.req.query('fact_limit') ?? undefined, 6),
          episode_limit: parseLimit(c.req.query('episode_limit') ?? undefined, 4),
          affective_limit: parseLimit(c.req.query('affective_limit') ?? undefined, 3),
          commitment_limit: parseLimit(c.req.query('commitment_limit') ?? undefined, 3),
          include_expired_facts: parseBooleanFlag(c.req.query('include_expired_facts') ?? undefined),
          mark_episode_recalled: parseBooleanFlag(c.req.query('mark_episode_recalled') ?? undefined),
          now_iso: c.req.query('now_iso') ?? undefined,
        });
        const includePersistStats = parseBooleanFlag(c.req.query('include_persist_stats') ?? undefined);
        const persistStats = includePersistStats
          ? await pgEngines.clawti!.getStructuredMemoryPersistStats({
              workspace_key: clawtiScope.workspaceKey,
              user_id: clawtiScope.userId,
            })
          : undefined;
        return c.json({
          ok: true,
          data: includePersistStats
            ? { status: 'ok', ...snapshot, persist_stats: persistStats }
            : { status: 'ok', ...snapshot },
        });
      } catch (err) {
        console.error('[api-v1] /memory/snapshot failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(adminApp, `/admin/memory/snapshot${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/memory/persist-stats', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const persistStats = await pgEngines.clawti!.getStructuredMemoryPersistStats({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            persist_stats: persistStats,
          },
        });
      } catch (err) {
        console.error('[api-v1] /memory/persist-stats failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const res = await forward(adminApp, '/admin/memory/persist-stats', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/memory/persist-stats/reset', async (c) => {
    const body = await readJsonBody<{
      workspace_key?: string;
      character_id?: string;
      user_id?: string;
      product?: string;
    }>(c.req.raw);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: body?.user_id,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const persistStats = await pgEngines.clawti!.resetStructuredMemoryPersistStats({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            reset: true,
            persist_stats: persistStats,
          },
        });
      } catch (err) {
        console.error('[api-v1] /memory/persist-stats/reset failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const req = new Request('http://internal/admin/memory/persist-stats/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const res = await adminApp.request(req);
    return wrapForward(c, res);
  });

  app.post('/api/v1/memory/commitments/:id/status', async (c) => {
    const body = await readJsonBody<CommitmentStatusBody & {
      workspace_key?: string;
      character_id?: string;
      user_id?: string;
      product?: string;
    }>(c.req.raw);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: body?.user_id,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      const id = Number(c.req.param('id'));
      if (!Number.isInteger(id) || id <= 0) {
        return c.json({
          ok: false,
          error: { code: 'BAD_REQUEST', message: 'invalid commitment id' },
        }, 400);
      }
      const status = body?.status;
      if (status !== 'open' && status !== 'done' && status !== 'cancelled') {
        return c.json({
          ok: false,
          error: { code: 'BAD_REQUEST', message: 'status must be open, done, or cancelled' },
        }, 400);
      }
      try {
        const commitment = await pgEngines.clawti!.setCommitmentStatus({
          workspace_key: clawtiScope.workspaceKey,
          id,
          status,
          completed_at: body?.completed_at,
        });
        if (!commitment) {
          return c.json({
            ok: false,
            error: { code: 'HTTP_404', message: 'commitment not found' },
          }, 404);
        }
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            commitment,
          },
        });
      } catch (err) {
        console.error('[api-v1] /memory/commitments/:id/status failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const id = c.req.param('id');
    const req = new Request(`http://internal/admin/commitments/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const res = await adminApp.request(req);
    return wrapForward(c, res);
  });

  app.get('/api/v1/admin/memory-extraction', async (c) => {
    const res = await forward(adminApp, '/admin/memory-extraction', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/admin/memory-extraction/reload', async (c) => {
    const res = await forward(adminApp, '/admin/memory-extraction/reload', c, 'POST');
    return wrapForward(c, res);
  });

  // ---- Debug ----
  app.post('/api/v1/debug/simulate', async (c) => {
    const body = await readJsonBody<DebugSimulateBody>(c.req.raw);
    const attachmentGate = gateAttachments({
      attachments: body?.attachments,
      modelCapabilities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({
        ok: false,
        error: {
          code: attachmentGate.error?.code ?? 'ATTACHMENT_MODALITY_UNSUPPORTED',
          message: attachmentGate.error?.message ?? 'attachments are not supported',
        },
      }, (attachmentGate.status ?? 400) as any);
    }
    if (!body?.content || body.content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'content is required' },
      }, 400);
    }

    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: body.user_id,
        product: body.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const metadata = attachClientIdMetadata(c.req.raw, body.metadata);
        const responseLocale = normalizeResponseLocale(body.response_locale);
        const eventMetadata = {
          ...(metadata ?? {}),
          ...(responseLocale ? { response_locale: responseLocale } : {}),
          ...(normalizeResponseLocalePolicy(body.locale_policy)
            ? { response_locale_policy: normalizeResponseLocalePolicy(body.locale_policy) }
            : {}),
          ...(normalizePreferredOutputLocale(body.explicit_language_override)
            ? {
                explicit_language_override: normalizePreferredOutputLocale(
                  body.explicit_language_override,
                ),
              }
            : {}),
          ...(normalizePreferredOutputLocale(body.preferred_output_locale)
            ? {
                preferred_output_locale: normalizePreferredOutputLocale(
                  body.preferred_output_locale,
                ),
              }
            : {}),
          __debug_run_kind: 'synthetic',
        };
        const result = await pgEngines.clawti!.run(
          clawtiScope.workspaceKey,
          {
            trigger: body.trigger ?? 'user_message',
            content: body.content,
            timestamp: body.timestamp ?? new Date().toISOString(),
            metadata: eventMetadata,
          },
          {
            userId: clawtiScope.userId,
            characterId: clawtiScope.characterId,
            domainProfile: body.domain_profile ?? 'companion_safe',
          },
        );
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            trace_id: result.trace_id,
            decision: result.decision,
            action_types: result.actions.map((action) => action.type),
            actions: result.actions,
            impulse: result.impulse,
            emotion: result.emotion,
            goal_runtime: result.goal_runtime,
            kernel_entry: result.kernel_entry,
            metrics: result.metrics,
            reply: result.reply ?? null,
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/simulate failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const req = new Request('http://internal/admin/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const res = await adminApp.request(req);
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/s1', async (c) => {
    const res = await forward(debugApp, '/debug/s1', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/planner', async (c) => {
    const res = await forward(debugApp, '/debug/planner', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/s2', async (c) => {
    const res = await forward(debugApp, '/debug/s2', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/state-override', async (c) => {
    const res = await forward(debugApp, '/debug/state-override', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/replay', async (c) => {
    const res = await forward(debugApp, '/debug/replay', c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/replay/:stage', async (c) => {
    const stage = c.req.param('stage');
    const res = await forward(debugApp, `/debug/replay/${stage}`, c, 'POST');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/behavior/public-life/simulate', async (c) => {
    const body = await readJsonBody<BehaviorPublicLifeSimulateBody>(c.req.raw);
    const attachmentGate = gateAttachments({
      attachments: body?.attachments,
      modelCapabilities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({
        ok: false,
        error: {
          code: attachmentGate.error?.code ?? 'ATTACHMENT_MODALITY_UNSUPPORTED',
          message: attachmentGate.error?.message ?? 'attachments are not supported',
        },
      }, (attachmentGate.status ?? 400) as any);
    }

    if (!body?.content || body.content.trim().length === 0) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'content is required' },
      }, 400);
    }
    if (!body?.s1_output) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 's1_output is required' },
      }, 400);
    }

    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body.workspace_key,
        character_id: body.character_id,
        user_id: body.user_id,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const result = await pgEngines.clawti!.runBehaviorPublicLifeBridge({
          workspace_key: clawtiScope.workspaceKey,
          tenant_id: clawtiScope.workspaceKey,
          character_id: clawtiScope.characterId,
          user_id: clawtiScope.userId,
          session_id: body.session_id?.trim() || 'session-1',
          domain_profile: body.domain_profile ?? 'companion_safe',
          event: {
            type: 'user_message',
            content: body.content,
            timestamp: body.timestamp ?? new Date().toISOString(),
          },
          s1_output: body.s1_output,
        });
        return c.json({ ok: true, data: result });
      } catch (err) {
        console.error(
          '[api-v1] /debug/behavior/public-life/simulate failed:',
          err,
        );
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const req = new Request('http://internal/admin/behavior/public-life/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const res = await adminApp.request(req);
    return wrapForward(c, res);
  });


  app.get('/api/v1/debug/control-plane/runtime', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const sessionId = c.req.query('session_id')?.trim() || 'session-1';
        const domainProfile = c.req.query('domain_profile')?.trim() || 'companion_safe';
        const bootstrap = await pgEngines.clawti!.getBehaviorRuntimeControlPlaneDebug({
          workspace_key: clawtiScope.workspaceKey,
          character_id: clawtiScope.characterId,
          user_id: clawtiScope.userId,
          session_id: sessionId,
          domain_profile: domainProfile as DomainProfile,
        });
        return c.json({ ok: true, data: bootstrap });
      } catch (err) {
        console.error('[api-v1] /debug/control-plane/runtime failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/control-plane/runtime${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/control-plane/public-profile', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const bootstrap = await pgEngines.clawti!.getPublicProfileControlPlaneDebug({
          workspace_key: clawtiScope.workspaceKey,
          character_id: clawtiScope.characterId,
        });
        return c.json({ ok: true, data: bootstrap });
      } catch (err) {
        console.error(
          '[api-v1] /debug/control-plane/public-profile failed:',
          err,
        );
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const res = await forward(debugApp, '/debug/control-plane/public-profile', c, 'GET');
    return wrapForward(c, res);
  });


  app.get('/api/v1/debug/control-plane/compare', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const sessionId = c.req.query('session_id')?.trim() || 'session-1';
        const domainProfile = c.req.query('domain_profile')?.trim() || 'companion_safe';
        const runtime = await pgEngines.clawti!.getBehaviorRuntimeControlPlaneDebug({
          workspace_key: clawtiScope.workspaceKey,
          character_id: clawtiScope.characterId,
          user_id: clawtiScope.userId,
          session_id: sessionId,
          domain_profile: domainProfile as DomainProfile,
        });
        const publicProfile = await pgEngines.clawti!.getPublicProfileControlPlaneDebug({
          workspace_key: clawtiScope.workspaceKey,
          character_id: clawtiScope.characterId,
        });
        return c.json({
          ok: true,
          data: {
            runtime,
            public_profile: publicProfile,
            comparison: compareControlPlaneDebugSummaries({
              runtime,
              public_profile: publicProfile,
            }),
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/control-plane/compare failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/control-plane/compare${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/traces', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const last = parseLimit(c.req.query('last') ?? undefined, 20);
        const traces = await pgEngines.clawti!.listTraces({
          workspace_key: clawtiScope.workspaceKey,
          limit: last,
        });
        return c.json({ ok: true, data: { traces, count: traces.length } });
      } catch (err) {
        console.error('[api-v1] /debug/traces failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/traces${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/traces/:id', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const trace = await pgEngines.clawti!.getTraceById({
          workspace_key: clawtiScope.workspaceKey,
          trace_id: c.req.param('id'),
        });
        if (!trace) {
          return c.json({
            ok: false,
            error: { code: 'HTTP_404', message: 'trace not found' },
          }, 404);
        }
        return c.json({ ok: true, data: trace });
      } catch (err) {
        console.error('[api-v1] /debug/traces/:id failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const id = c.req.param('id');
    const res = await forward(debugApp, `/debug/traces/${id}`, c, 'GET');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/traces/:id/logs', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const trace = await pgEngines.clawti!.getTraceById({
          workspace_key: clawtiScope.workspaceKey,
          trace_id: c.req.param('id'),
        });
        if (!trace) {
          return c.json({ ok: true, data: { logs: [] } });
        }
        const bufferedLogs = listDebugTraceLogs(c.req.param('id'));
        return c.json({
          ok: true,
          data: {
            logs:
              bufferedLogs.length > 0
                ? bufferedLogs
                : buildTraceLogEntries(trace as unknown as Record<string, unknown>),
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/traces/:id/logs failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    return c.json({ ok: true, data: { logs: [] } });
  });

  app.get('/api/v1/debug/traces/:id/raw-logs', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }

    const limit = parseLimit(c.req.query('limit') ?? undefined, 100, 100);
    const windowMinutes = parseLimit(
      c.req.query('window_minutes') ?? undefined,
      30,
      30,
    );
    const scope = c.req.query('scope') === 'global' ? 'global' : 'matched';
    const cursor = c.req.query('cursor') ?? undefined;

    if (clawtiScope.kind === 'clawti') {
      try {
        const trace = await pgEngines.clawti!.getTraceById({
          workspace_key: clawtiScope.workspaceKey,
          trace_id: c.req.param('id'),
        });
        if (!trace) {
          return c.json({
            ok: true,
            data: {
              items: [],
              next_cursor: null,
              has_more: false,
              scope,
            },
          });
        }
        const rawLogs = queryRawProcessLogs({
          traceId: c.req.param('id'),
          workspaceKey: clawtiScope.workspaceKey,
          userId: clawtiScope.userId,
          characterId: clawtiScope.characterId,
          traceTimestamp:
            typeof trace.timestamp === 'string' ? trace.timestamp : undefined,
          windowMinutes,
          limit,
          cursor,
          scope,
        });
        return c.json({
          ok: true,
          data: {
            items: rawLogs.items,
            next_cursor: rawLogs.nextCursor,
            has_more: rawLogs.hasMore,
            scope,
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/traces/:id/raw-logs failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    return c.json({
      ok: true,
      data: {
        items: [],
        next_cursor: null,
        has_more: false,
        scope,
      },
    });
  });

  app.post('/api/v1/debug/wi/explain', async (c) => {
    const res = await forward(debugApp, '/debug/wi/explain', c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/faults', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const faults = await pgEngines.clawti!.getFaultInjectionState({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
        });
        return c.json({ ok: true, data: faults });
      } catch (err) {
        console.error('[api-v1] /debug/faults failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const res = await forward(debugApp, '/debug/faults', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/faults', async (c) => {
    const body = await readJsonBody<FaultInjectionBody>(c.req.raw);
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: body?.workspace_key,
        character_id: body?.character_id,
        user_id: body?.user_id,
        product: body?.product,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      try {
        const faults = await pgEngines.clawti!.setFaultInjectionState({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
          reset: body?.reset === true,
          patch: toFaultPatch(body),
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            debug_mode: engine.config.debug_mode === true,
            faults,
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/faults failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const req = new Request('http://internal/debug/faults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const res = await debugApp.request(req);
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/faults/presets', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      return c.json({
        ok: true,
        data: {
          presets: FAULT_PRESETS.map((preset) => ({
            id: preset.id,
            name: preset.name,
            description: preset.description,
            expected: preset.expected,
            checks: preset.checks,
            patch: preset.patch,
          })),
        },
      });
    }

    const res = await forward(debugApp, '/debug/faults/presets', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/debug/faults/presets/:id', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      const presetId = c.req.param('id');
      const preset = getFaultPreset(presetId);
      if (!preset) {
        return c.json({
          ok: false,
          error: { code: 'HTTP_404', message: `unknown preset: ${presetId}` },
        }, 404);
      }
      try {
        const faults = await pgEngines.clawti!.applyFaultPreset({
          workspace_key: clawtiScope.workspaceKey,
          user_id: clawtiScope.userId,
          preset,
        });
        return c.json({
          ok: true,
          data: {
            status: 'ok',
            debug_mode: engine.config.debug_mode === true,
            preset: {
              id: preset.id,
              name: preset.name,
              description: preset.description,
              expected: preset.expected,
              checks: preset.checks,
            },
            faults,
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/faults/presets/:id failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const id = c.req.param('id');
    const res = await forward(debugApp, `/debug/faults/presets/${id}`, c, 'POST');
    return wrapForward(c, res);
  });

  app.get('/api/v1/debug/export', async (c) => {
    const clawtiScope = await resolveClawtiScope({
      body: {
        workspace_key: c.req.query('workspace_key') ?? undefined,
        character_id: c.req.query('character_id') ?? undefined,
        user_id: c.req.query('user_id') ?? undefined,
        product: c.req.query('product') ?? undefined,
      },
      clawtiEngine: pgEngines.clawti,
    });
    if (clawtiScope.kind === 'error') {
      return c.json({
        ok: false,
        error: { code: clawtiScope.code, message: clawtiScope.message },
      }, clawtiScope.status as any);
    }
    if (clawtiScope.kind === 'clawti') {
      const sessionsLimit = parseLimit(c.req.query('sessions_limit') ?? undefined, 20, 200);
      const messagesLimit = parseLimit(c.req.query('messages_limit') ?? undefined, 200, 2000);
      const requestedGoalUserId = c.req.query('goal_user_id')?.trim() || clawtiScope.userId;
      const requestedGoalAuditReason = c.req.query('goal_audit_reason')?.trim() || null;
      if (requestedGoalAuditReason && !isGoalAuditReason(requestedGoalAuditReason)) {
        return c.json({
          ok: false,
          error: { code: 'BAD_REQUEST', message: 'goal_audit_reason is invalid' },
        }, 400);
      }
      const goalAuditLimit = parseLimit(c.req.query('goal_audit_limit') ?? undefined, 20, 200);

      try {
        const [snapshot, sessions, chatMessages, modelRegistry, metrics, traces, faultInjection, goalState, goalAudit] = await Promise.all([
          pgEngines.clawti!.getDebugStateSnapshot({
            workspace_key: clawtiScope.workspaceKey,
            user_id: clawtiScope.userId,
          }),
          pgEngines.clawti!.listChatSessions({
            workspace_key: clawtiScope.workspaceKey,
            user_id: clawtiScope.userId,
            limit: sessionsLimit,
          }),
          pgEngines.clawti!.getChatHistory({
            workspace_key: clawtiScope.workspaceKey,
            user_id: clawtiScope.userId,
            limit: messagesLimit,
          }),
          loadModelRegistry(opsScope),
          pgEngines.clawti!.listMetrics({
            workspace_key: clawtiScope.workspaceKey,
            limit: parseLimit(c.req.query('metrics_last') ?? undefined, 50, 500),
          }),
          pgEngines.clawti!.listTraces({
            workspace_key: clawtiScope.workspaceKey,
            limit: parseLimit(c.req.query('traces_last') ?? undefined, 50),
          }),
          pgEngines.clawti!.getFaultInjectionState({
            workspace_key: clawtiScope.workspaceKey,
          }),
          pgEngines.clawti!.getGoalState({
            workspace_key: clawtiScope.workspaceKey,
            user_id: requestedGoalUserId,
          }),
          pgEngines.clawti!.getGoalAudit({
            workspace_key: clawtiScope.workspaceKey,
            user_id: requestedGoalUserId,
            query: {
              limit: goalAuditLimit,
              reason: requestedGoalAuditReason as any,
            },
          }),
        ]);

        return c.json({
          ok: true,
          data: {
            generated_at: new Date().toISOString(),
            agent_id: clawtiScope.workspaceKey,
            debug_mode: engine.config.debug_mode === true,
            fault_injection: faultInjection,
            config: {
              workspace_path: clawtiScope.workspaceKey,
              system1_base_url: engine.config.system1_base_url,
              system2_base_url: engine.config.system2_base_url,
              system1_model: engine.config.system1_model,
              system2_model: engine.config.system2_model,
              embedding_url: engine.config.embedding_url,
              embedding_model: engine.config.embedding_model,
              event_bus_url: engine.config.event_bus_url,
              fire_threshold: engine.config.fire_threshold,
              user_message_increment: engine.config.user_message_increment,
              session_timeout_hours: engine.config.session_timeout_hours,
              wi_weights: engine.config.wi_weights,
              wi_activation_threshold: engine.config.wi_activation_threshold,
              output_style: engine.config.output_style,
              sampling_preset: engine.config.sampling_preset,
              character_language: engine.config.character_language,
              system1_api_format: engine.config.system1_api_format,
              system2_api_format: engine.config.system2_api_format,
              api_keys_masked: {
                s1: maskSecret(engine.config.s1_api_key),
                s2: maskSecret(engine.config.s2_api_key),
                embedding: maskSecret(engine.config.embedding_api_key),
                parse_llm: maskSecret(engine.config.parse_llm_api_key),
              },
            },
            runtime: {
              uptime_s: Math.floor(process.uptime()),
              now: new Date().toISOString(),
            },
            goals: {
              requested_user_id: requestedGoalUserId,
              requested_audit_reason: requestedGoalAuditReason,
              availability: 'pg_scope',
              source: 'clawti_goal_runtime',
              user_id: requestedGoalUserId,
              active: goalState.active,
              mission: goalState.mission,
              progress: goalState.progress,
              last_audit: goalState.last_audit ?? null,
              audit: goalAudit,
              audit_count: goalAudit.length,
            },
            state: {
              emotion: snapshot.emotion,
              impulse: snapshot.impulse,
              wi_total: snapshot.wi_total,
            },
            manifests: {
              cards: snapshot.card,
              worldbooks: null,
              presets: snapshot.preset,
              models: modelRegistry,
            },
            sessions,
            chat_messages: chatMessages,
            metrics,
            traces,
          },
        });
      } catch (err) {
        console.error('[api-v1] /debug/export failed:', err);
        return c.json({
          ok: false,
          error: {
            code: 'ENGINE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        }, 500);
      }
    }

    const search = new URL(c.req.raw.url).search;
    const res = await forward(debugApp, `/debug/export${search}`, c, 'GET');
    return wrapForward(c, res);
  });

  // ---- Custom Emotions ----
  app.get('/api/v1/custom-emotions', async (c) => {
    const res = await forward(adminApp, '/admin/custom-emotions', c, 'GET');
    return wrapForward(c, res);
  });

  app.post('/api/v1/custom-emotions', async (c) => {
    const res = await forward(adminApp, '/admin/custom-emotions', c, 'POST');
    return wrapForward(c, res);
  });

  return app;
}
