import { randomUUID } from 'node:crypto';
import type { AlanConfig } from '../../types/actions.js';
import type { EmotionSnapshot } from '../../types/index.js';
import { evaluateTriggers } from '../../proactive/triggers.js';
import type {
  TriggerEvaluation,
  TriggerType,
  MemoryCommitmentSignal,
} from '../../proactive/triggers.js';
import type {
  ProactiveEvaluateInput,
  ProactiveEvaluateResult,
  ProactivePolicyAuditEntry,
  ProactivePolicyTemplate,
  ProactiveRuntimePolicy,
} from '../../server/engine.js';
import type {
  ActiveGoalProactiveInfluence,
} from '../../goals/runtime.js';
import type {
  ProactiveMessage,
  ProactiveStatus,
} from '../../server/routes/proactive.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

type ActiveProactiveTriggerType = Exclude<TriggerType, 'none'>;

type ProactivePolicyPatch = {
  template_id?: string;
  cooldown_hours_by_type?: Partial<Record<ActiveProactiveTriggerType, number>>;
  quiet_hours?: Partial<ProactiveRuntimePolicy['quiet_hours']>;
};

export type ProactiveRuntimeState = {
  is_typing?: boolean;
  last_trigger_at?: Partial<Record<ActiveProactiveTriggerType, string>>;
  last_user_reply_at?: string;
  unanswered_proactive_count?: number;
  last_proactive_sent_at?: string;
  unanswered_window_start_at?: string;
};

export interface UnansweredBudgetSuppressionResult {
  allowed: boolean;
  reason?: string;
  updatedState: Partial<ProactiveRuntimeState>;
  consumesBudget: boolean;
}

const DEFAULT_PROACTIVE_COOLDOWN_HOURS: Record<ActiveProactiveTriggerType, number> = {
  emotion: 4,
  idle: 8,
  night_checkin: 12,
  commitment_due: 2,
};

const DEFAULT_PROACTIVE_QUIET_ALLOW_TYPES: ActiveProactiveTriggerType[] = [
  'commitment_due',
];

const PROACTIVE_POLICY_TEMPLATES: Array<{
  id: string;
  label: string;
  description: string;
  patch: ProactivePolicyPatch;
}> = [
  {
    id: 'companion_default',
    label: 'Companion Default',
    description: 'Balanced companion pacing with low night disturbance.',
    patch: {
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
    },
  },
  {
    id: 'quiet_mode',
    label: 'Quiet Mode',
    description: 'Prioritize non-interruption and conservative outreach windows.',
    patch: {
      template_id: 'quiet_mode',
      cooldown_hours_by_type: {
        emotion: 6,
        idle: 12,
        night_checkin: 18,
        commitment_due: 4,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 22,
        end_hour: 8,
        urgent_confidence: 0.97,
        allow_types: ['commitment_due'],
      },
    },
  },
  {
    id: 'reengage_mode',
    label: 'Reengage Mode',
    description: 'Increase re-engagement pace while keeping safety guardrails.',
    patch: {
      template_id: 'reengage_mode',
      cooldown_hours_by_type: {
        emotion: 2,
        idle: 4,
        night_checkin: 8,
        commitment_due: 1.5,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.85,
        allow_types: ['commitment_due', 'emotion'],
      },
    },
  },
];

let ensureProactiveTablesPromise: Promise<void> | null = null;

function normalizeOptionalUserId(userId?: string): string | null {
  const normalized = userId?.trim();
  return normalized ? normalized : null;
}

function clamp01(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

function normalizeHour(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return ((Math.trunc(parsed) % 24) + 24) % 24;
}

function normalizePositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function normalizeAllowTypes(raw: unknown): ActiveProactiveTriggerType[] {
  const allowed = new Set<ActiveProactiveTriggerType>([
    'emotion',
    'idle',
    'night_checkin',
    'commitment_due',
  ]);
  if (!Array.isArray(raw)) return [];
  const sanitized: ActiveProactiveTriggerType[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (allowed.has(item as ActiveProactiveTriggerType)) {
      sanitized.push(item as ActiveProactiveTriggerType);
    }
  }
  return Array.from(new Set(sanitized));
}

function defaultProactivePolicy(config: AlanConfig): ProactiveRuntimePolicy {
  const configuredCooldowns: Partial<Record<ActiveProactiveTriggerType, number>> = {
    emotion: config.proactive_cooldown_emotion_hours,
    idle: config.proactive_cooldown_idle_hours,
    night_checkin: config.proactive_cooldown_night_checkin_hours,
    commitment_due: config.proactive_cooldown_commitment_due_hours,
  };
  return {
    template_id: 'companion_default',
    cooldown_hours_by_type: {
      emotion: normalizePositiveNumber(
        configuredCooldowns.emotion,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.emotion,
      ),
      idle: normalizePositiveNumber(
        configuredCooldowns.idle,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.idle,
      ),
      night_checkin: normalizePositiveNumber(
        configuredCooldowns.night_checkin,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.night_checkin,
      ),
      commitment_due: normalizePositiveNumber(
        configuredCooldowns.commitment_due,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.commitment_due,
      ),
    },
    quiet_hours: {
      enabled: true,
      start_hour: normalizeHour(config.proactive_quiet_hours_start, 23),
      end_hour: normalizeHour(config.proactive_quiet_hours_end, 7),
      urgent_confidence: clamp01(
        config.proactive_quiet_hours_urgent_confidence,
        0.92,
      ),
      allow_types: [...DEFAULT_PROACTIVE_QUIET_ALLOW_TYPES],
    },
  };
}

function mergeProactivePolicy(
  base: ProactiveRuntimePolicy,
  patch: ProactivePolicyPatch,
): ProactiveRuntimePolicy {
  const cooldownPatch = patch.cooldown_hours_by_type ?? {};
  const quietPatch = patch.quiet_hours ?? {};
  const allowedTypes = normalizeAllowTypes(quietPatch.allow_types);
  return {
    template_id: typeof patch.template_id === 'string'
      ? patch.template_id
      : base.template_id,
    cooldown_hours_by_type: {
      emotion: normalizePositiveNumber(
        cooldownPatch.emotion,
        base.cooldown_hours_by_type.emotion ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.emotion,
      ),
      idle: normalizePositiveNumber(
        cooldownPatch.idle,
        base.cooldown_hours_by_type.idle ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.idle,
      ),
      night_checkin: normalizePositiveNumber(
        cooldownPatch.night_checkin,
        base.cooldown_hours_by_type.night_checkin ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.night_checkin,
      ),
      commitment_due: normalizePositiveNumber(
        cooldownPatch.commitment_due,
        base.cooldown_hours_by_type.commitment_due ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.commitment_due,
      ),
    },
    quiet_hours: {
      enabled: typeof quietPatch.enabled === 'boolean'
        ? quietPatch.enabled
        : base.quiet_hours.enabled,
      start_hour: normalizeHour(quietPatch.start_hour, base.quiet_hours.start_hour),
      end_hour: normalizeHour(quietPatch.end_hour, base.quiet_hours.end_hour),
      urgent_confidence: clamp01(
        quietPatch.urgent_confidence,
        base.quiet_hours.urgent_confidence,
      ),
      allow_types: allowedTypes.length > 0 ? allowedTypes : base.quiet_hours.allow_types,
    },
    updated_at: new Date().toISOString(),
  };
}

function normalizePolicy(raw: unknown, config: AlanConfig): ProactiveRuntimePolicy {
  const base = defaultProactivePolicy(config);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  return mergeProactivePolicy(base, raw as ProactivePolicyPatch & { updated_at?: string });
}

function normalizeRuntimeState(raw: unknown): ProactiveRuntimeState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  return {
    is_typing: typeof obj.is_typing === 'boolean' ? obj.is_typing : false,
    last_trigger_at: obj.last_trigger_at && typeof obj.last_trigger_at === 'object'
      ? obj.last_trigger_at as Partial<Record<ActiveProactiveTriggerType, string>>
      : {},
    last_user_reply_at: typeof obj.last_user_reply_at === 'string'
      ? obj.last_user_reply_at
      : undefined,
    unanswered_proactive_count: typeof obj.unanswered_proactive_count === 'number'
      ? obj.unanswered_proactive_count
      : (typeof obj.unanswered_proactive_count === 'string'
          ? Number(obj.unanswered_proactive_count)
          : undefined),
    last_proactive_sent_at: typeof obj.last_proactive_sent_at === 'string'
      ? obj.last_proactive_sent_at
      : undefined,
    unanswered_window_start_at: typeof obj.unanswered_window_start_at === 'string'
      ? obj.unanswered_window_start_at
      : undefined,
  };
}

export function applyUnansweredBudgetSuppression(input: {
  runtimeState: ProactiveRuntimeState;
  nowIso: string;
  bootstrapMode?: string;
  regularBudget?: number;
  backoffHours?: number[];
  absoluteMax?: number;
}): UnansweredBudgetSuppressionResult {
  if (input.bootstrapMode === 'guest_light') {
    return {
      allowed: true,
      updatedState: {},
      consumesBudget: false,
    };
  }

  const regularBudget = Math.max(0, input.regularBudget ?? 2);
  const absoluteMax = Math.max(regularBudget, input.absoluteMax ?? 4);
  const backoffHours = (input.backoffHours ?? [24, 72]).filter((value) => value > 0);
  const unansweredCount = Math.max(0, input.runtimeState.unanswered_proactive_count ?? 0);
  const windowStart = input.runtimeState.unanswered_window_start_at ?? input.nowIso;

  if (unansweredCount < regularBudget) {
    return {
      allowed: true,
      updatedState: {
        unanswered_proactive_count: unansweredCount + 1,
        last_proactive_sent_at: input.nowIso,
        unanswered_window_start_at: windowStart,
      },
      consumesBudget: true,
    };
  }

  if (unansweredCount >= absoluteMax) {
    return {
      allowed: false,
      reason: `unanswered_budget_exhausted (${unansweredCount}/${absoluteMax})`,
      updatedState: {},
      consumesBudget: false,
    };
  }

  const lastUserReplyAt = input.runtimeState.last_user_reply_at;
  if (!lastUserReplyAt) {
    return {
      allowed: false,
      reason: 'no_user_reply_history',
      updatedState: {},
      consumesBudget: false,
    };
  }

  const nowMs = new Date(input.nowIso).getTime();
  const lastReplyMs = new Date(lastUserReplyAt).getTime();
  const hoursSinceReply = (nowMs - lastReplyMs) / 3_600_000;
  const backoffIndex = unansweredCount - regularBudget;
  const requiredHours = backoffHours[Math.min(backoffIndex, backoffHours.length - 1)] ?? 72;

  if (hoursSinceReply >= requiredHours) {
    return {
      allowed: true,
      updatedState: {
        unanswered_proactive_count: unansweredCount + 1,
        last_proactive_sent_at: input.nowIso,
        unanswered_window_start_at: windowStart,
      },
      consumesBudget: true,
    };
  }

  return {
    allowed: false,
    reason: `backoff_pending (${hoursSinceReply.toFixed(1)}h / ${requiredHours}h)`,
    updatedState: {},
    consumesBudget: false,
  };
}

function normalizeMessage(row: Record<string, unknown>): ProactiveMessage {
  const triggerMetadata = normalizeTriggerMetadataValue(row.trigger_metadata);
  const richPayloadValue = triggerMetadata ? normalizeGoalContextValue(triggerMetadata.rich_payload) : null;
  const richPayload = richPayloadValue as ProactiveMessage['richPayload'] | null;
  const goalContextValue = normalizeGoalContextValue(row.goal_context);
  const goalContext = goalContextValue as ProactiveMessage['goalContext'] | null;
  const displaySegmentsValue = normalizeDisplaySegmentsValue(row.display_segments);
  return {
    id: String(row.id),
    characterId: String(row.character_id),
    content: String(row.content),
    display_segments: displaySegmentsValue ?? undefined,
    createdAt: String(row.created_at),
    isRead: Boolean(row.is_read),
    isMuted: Boolean(row.is_muted),
    triggerReason: typeof row.trigger_reason === 'string' ? row.trigger_reason : undefined,
    triggerType: typeof row.trigger_type === 'string' ? row.trigger_type : undefined,
    triggerConfidence: typeof row.trigger_confidence === 'number'
      ? row.trigger_confidence
      : (typeof row.trigger_confidence === 'string' ? Number(row.trigger_confidence) : undefined),
    triggerRank: typeof row.trigger_rank === 'number'
      ? row.trigger_rank
      : (typeof row.trigger_rank === 'string' ? Number(row.trigger_rank) : undefined),
    triggerMetadata: triggerMetadata ?? undefined,
    goalContext: goalContext ?? undefined,
    richPayload: richPayload ?? undefined,
  };
}

function stringifyJsonb(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function asJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeTriggerMetadataValue(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return asJsonObject(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return asJsonObject(value);
}

function normalizeGoalContextValue(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return asJsonObject(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return asJsonObject(value);
}

function normalizeDisplaySegmentsValue(
  value: unknown,
): ProactiveMessage['display_segments'] | null {
  const parsed = typeof value === 'string'
    ? (() => {
        try {
          return JSON.parse(value) as unknown;
        } catch {
          return null;
        }
      })()
    : value;

  if (!Array.isArray(parsed)) return null;

  const normalized = parsed
    .map((segment) => {
      if (!segment || typeof segment !== 'object') return null;
      const record = segment as { type?: unknown; content?: unknown };
      if (
        (record.type !== 'narration' && record.type !== 'dialogue')
        || typeof record.content !== 'string'
      ) {
        return null;
      }
      return {
        type: record.type,
        content: record.content,
      };
    })
    .filter(
      (
        segment,
      ): segment is NonNullable<ProactiveMessage['display_segments']>[number] =>
        segment !== null,
    );

  return normalized.length > 0 ? normalized : null;
}

function resolveNow(nowIso?: string): Date {
  if (!nowIso) return new Date();
  const parsed = new Date(nowIso);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}
function buildEvaluationEmotion(
  nowIso: string,
  base: EmotionSnapshot,
  override?: Partial<EmotionSnapshot['current']>,
): EmotionSnapshot {
  if (!override || Object.keys(override).length === 0) return base;
  return {
    ...base,
    current: {
      ...base.current,
      joy: clamp01(override.joy, base.current.joy),
      sadness: clamp01(override.sadness, base.current.sadness),
      anger: clamp01(override.anger, base.current.anger),
      anxiety: clamp01(override.anxiety, base.current.anxiety),
      longing: clamp01(override.longing, base.current.longing),
      trust: clamp01(override.trust, base.current.trust),
    },
    last_interaction: base.last_interaction || nowIso,
  };
}

function resolveHoursSinceLastInteraction(
  now: Date,
  emotion: EmotionSnapshot,
  overrideHours?: number,
): number {
  if (typeof overrideHours === 'number' && Number.isFinite(overrideHours)) {
    return Math.max(0, overrideHours);
  }
  const lastInteraction = new Date(emotion.last_interaction);
  return Math.max(0, (now.getTime() - lastInteraction.getTime()) / 3_600_000);
}

function buildSuppressionSummary(
  candidates: TriggerEvaluation['candidates'],
): ProactiveEvaluateResult['suppression_summary'] {
  const byReason: Record<string, number> = {};
  let totalSuppressed = 0;
  for (const candidate of candidates) {
    if (candidate.fired) continue;
    const suppressionReason = candidate.metadata?.suppression_reason;
    if (typeof suppressionReason !== 'string' || suppressionReason.length === 0) {
      continue;
    }
    totalSuppressed += 1;
    byReason[suppressionReason] = (byReason[suppressionReason] ?? 0) + 1;
  }

  let topReason: string | null = null;
  let topCount = 0;
  for (const [reason, count] of Object.entries(byReason)) {
    if (count > topCount) {
      topReason = reason;
      topCount = count;
    }
  }
  return {
    total_suppressed: totalSuppressed,
    by_reason: byReason,
    top_reason: topReason,
  };
}

function requireScopedUserId(input: {
  workspace_key: string;
  user_id?: string;
}): string {
  const userId = normalizeOptionalUserId(input.user_id);
  if (!userId) {
    throw new Error(`user_id is required for proactive user-scoped storage in workspace ${input.workspace_key}`);
  }
  return userId;
}

async function upsertClawtiProactiveRuntimeState(input: {
  workspace_key: string;
  user_id: string;
  state: ProactiveRuntimeState;
}): Promise<void> {
  await clawtiQuery(
    `INSERT INTO clawti.alan_proactive_user_runtime (workspace_key, user_id, state, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (workspace_key, user_id)
     DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
    [input.workspace_key, input.user_id, stringifyJsonb(input.state)],
  );
}

export async function ensureClawtiProactiveTables(): Promise<void> {
  if (!ensureProactiveTablesPromise) {
    ensureProactiveTablesPromise = (async () => {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_proactive_policy (
          workspace_key TEXT PRIMARY KEY,
          policy JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.alan_proactive_policy_audit (
          id TEXT PRIMARY KEY,
          workspace_key TEXT NOT NULL,
          entry JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_alan_proactive_policy_audit_workspace_created
        ON clawti.alan_proactive_policy_audit(workspace_key, created_at DESC)
      `);
    })().catch((err) => {
      ensureProactiveTablesPromise = null;
      throw err;
    });
  }
  await ensureProactiveTablesPromise;
}

export async function listClawtiProactiveMessages(input: {
  workspace_key: string;
  user_id?: string;
  unread_only?: boolean;
  limit?: number;
}): Promise<ProactiveMessage[]> {
  const userId = requireScopedUserId(input);
  await ensureClawtiProactiveTables();
  const limit = Number.isFinite(input.limit) && (input.limit ?? 0) > 0
    ? Math.min(Math.trunc(input.limit!), 100)
    : 50;
  const unreadClause = input.unread_only ? 'AND is_read = FALSE' : '';
  const rows = await clawtiQuery<Record<string, unknown>>(
    `SELECT *
     FROM clawti.alan_proactive_user_messages
     WHERE workspace_key = $1
       AND user_id = $2
       AND is_muted = FALSE
       ${unreadClause}
     ORDER BY created_at DESC
     LIMIT $3`,
    [input.workspace_key, userId, limit],
  );
  return rows.map(normalizeMessage);
}

export async function enqueueClawtiProactiveMessage(input: {
  workspace_key: string;
  user_id?: string;
  message: Omit<ProactiveMessage, 'id' | 'createdAt' | 'isRead' | 'isMuted'>;
}): Promise<ProactiveMessage> {
  const userId = requireScopedUserId(input);
  await ensureClawtiProactiveTables();
  const entry: ProactiveMessage = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    isRead: false,
    isMuted: false,
    ...input.message,
  };
  const triggerMetadata = entry.richPayload
    ? {
        ...(entry.triggerMetadata ?? {}),
        rich_payload: entry.richPayload,
      }
    : (entry.triggerMetadata ?? null);
  await clawtiQuery(
    `INSERT INTO clawti.alan_proactive_user_messages (
       id, workspace_key, user_id, character_id, content, created_at, is_read, is_muted,
       trigger_reason, trigger_type, trigger_confidence, trigger_rank,
       trigger_metadata, goal_context, display_segments, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, FALSE, FALSE,
       $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, NOW()
     )`,
    [
      entry.id,
      input.workspace_key,
      userId,
      entry.characterId,
      entry.content,
      entry.createdAt,
      entry.triggerReason ?? null,
      entry.triggerType ?? null,
      entry.triggerConfidence ?? null,
      entry.triggerRank ?? null,
      stringifyJsonb(triggerMetadata),
      stringifyJsonb(entry.goalContext),
      stringifyJsonb(entry.display_segments ?? null),
    ],
  );
  return entry;
}

export async function markClawtiProactiveRead(input: {
  workspace_key: string;
  user_id?: string;
  id: string;
}): Promise<boolean> {
  const userId = requireScopedUserId(input);
  await ensureClawtiProactiveTables();
  const rows = await clawtiQuery<{ id: string }>(
    `UPDATE clawti.alan_proactive_user_messages
     SET is_read = TRUE, updated_at = NOW()
     WHERE workspace_key = $1 AND user_id = $2 AND id = $3
     RETURNING id`,
    [input.workspace_key, userId, input.id],
  );
  return rows.length > 0;
}

export async function muteClawtiProactiveMessage(input: {
  workspace_key: string;
  user_id?: string;
  id: string;
}): Promise<boolean> {
  const userId = requireScopedUserId(input);
  await ensureClawtiProactiveTables();
  const rows = await clawtiQuery<{ id: string }>(
    `UPDATE clawti.alan_proactive_user_messages
     SET is_muted = TRUE, updated_at = NOW()
     WHERE workspace_key = $1 AND user_id = $2 AND id = $3
     RETURNING id`,
    [input.workspace_key, userId, input.id],
  );
  return rows.length > 0;
}

export async function setClawtiProactiveTyping(input: {
  workspace_key: string;
  user_id?: string;
  typing: boolean;
}): Promise<void> {
  const userId = requireScopedUserId(input);
  const state = await getClawtiProactiveRuntimeState(input.workspace_key, userId);
  state.is_typing = input.typing;
  await upsertClawtiProactiveRuntimeState({
    workspace_key: input.workspace_key,
    user_id: userId,
    state,
  });
}

export async function getClawtiProactiveRuntimeState(
  workspaceKey: string,
  userId?: string,
): Promise<ProactiveRuntimeState> {
  const scopedUserId = requireScopedUserId({
    workspace_key: workspaceKey,
    user_id: userId,
  });
  await ensureClawtiProactiveTables();
  const row = await clawtiQueryOne<{ state: unknown }>(
    'SELECT state FROM clawti.alan_proactive_user_runtime WHERE workspace_key = $1 AND user_id = $2',
    [workspaceKey, scopedUserId],
  );
  return normalizeRuntimeState(row?.state);
}

export async function setClawtiProactiveLastTriggerAt(input: {
  workspace_key: string;
  user_id?: string;
  trigger_type: ActiveProactiveTriggerType;
  timestamp: string;
}): Promise<void> {
  const userId = requireScopedUserId(input);
  const state = await getClawtiProactiveRuntimeState(input.workspace_key, userId);
  state.last_trigger_at = {
    ...(state.last_trigger_at ?? {}),
    [input.trigger_type]: input.timestamp,
  };
  await upsertClawtiProactiveRuntimeState({
    workspace_key: input.workspace_key,
    user_id: userId,
    state,
  });
}

export async function recordClawtiProactiveSendState(input: {
  workspace_key: string;
  user_id?: string;
  timestamp: string;
  bootstrap_mode?: string;
}): Promise<void> {
  const userId = requireScopedUserId(input);
  const state = await getClawtiProactiveRuntimeState(input.workspace_key, userId);
  const budget = applyUnansweredBudgetSuppression({
    runtimeState: state,
    nowIso: input.timestamp,
    bootstrapMode: input.bootstrap_mode,
  });
  if (!budget.consumesBudget) return;
  await upsertClawtiProactiveRuntimeState({
    workspace_key: input.workspace_key,
    user_id: userId,
    state: {
      ...state,
      ...budget.updatedState,
    },
  });
}

export async function resetClawtiUnansweredProactiveBudget(input: {
  workspace_key: string;
  user_id?: string;
  timestamp: string;
}): Promise<void> {
  const userId = requireScopedUserId(input);
  const state = await getClawtiProactiveRuntimeState(input.workspace_key, userId);
  await upsertClawtiProactiveRuntimeState({
    workspace_key: input.workspace_key,
    user_id: userId,
    state: {
      ...state,
      last_user_reply_at: input.timestamp,
      unanswered_proactive_count: 0,
      last_proactive_sent_at: state.last_proactive_sent_at,
      unanswered_window_start_at: undefined,
    },
  });
}

export async function getClawtiProactiveStatus(input: {
  workspace_key: string;
  user_id?: string;
}): Promise<ProactiveStatus> {
  const userId = requireScopedUserId(input);
  await ensureClawtiProactiveTables();
  const [state, row] = await Promise.all([
    getClawtiProactiveRuntimeState(input.workspace_key, userId),
    clawtiQueryOne<{
      last_message_time: string | null;
      unread_count: string | number;
    }>(
      `SELECT MAX(created_at) AS last_message_time,
              COUNT(*) FILTER (WHERE is_read = FALSE AND is_muted = FALSE)::int AS unread_count
         FROM clawti.alan_proactive_user_messages
         WHERE workspace_key = $1 AND user_id = $2`,
      [input.workspace_key, userId],
    ),
  ]);
  return {
    isTyping: state.is_typing ?? false,
    lastMessageTime: row?.last_message_time ?? undefined,
    unreadCount: Number(row?.unread_count ?? 0) || 0,
  };
}

export function listClawtiProactivePolicyTemplates(): ProactivePolicyTemplate[] {
  return PROACTIVE_POLICY_TEMPLATES.map((template) => ({
    id: template.id,
    label: template.label,
    description: template.description,
  }));
}

export async function getClawtiProactivePolicyInfo(input: {
  workspace_key: string;
  config: AlanConfig;
}): Promise<{
  path: string;
  file_exists: boolean;
  policy: ProactiveRuntimePolicy;
}> {
  const policy = await getClawtiProactivePolicy({
    workspace_key: input.workspace_key,
    config: input.config,
  });
  return {
    path: `pg://clawti.alan_proactive_policy/${input.workspace_key}`,
    file_exists: true,
    policy,
  };
}

export async function getClawtiProactivePolicy(input: {
  workspace_key: string;
  config: AlanConfig;
}): Promise<ProactiveRuntimePolicy> {
  await ensureClawtiProactiveTables();
  const row = await clawtiQueryOne<{ policy: unknown }>(
    'SELECT policy FROM clawti.alan_proactive_policy WHERE workspace_key = $1',
    [input.workspace_key],
  );
  if (row?.policy) {
    return normalizePolicy(row.policy, input.config);
  }
  const policy = defaultProactivePolicy(input.config);
  await clawtiQuery(
    `INSERT INTO clawti.alan_proactive_policy (workspace_key, policy, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (workspace_key)
     DO NOTHING`,
    [input.workspace_key, stringifyJsonb(policy)],
  );
  return policy;
}

async function writeClawtiProactivePolicy(input: {
  workspace_key: string;
  policy: ProactiveRuntimePolicy;
}): Promise<void> {
  await ensureClawtiProactiveTables();
  await clawtiQuery(
    `INSERT INTO clawti.alan_proactive_policy (workspace_key, policy, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (workspace_key)
     DO UPDATE SET policy = EXCLUDED.policy, updated_at = NOW()`,
    [input.workspace_key, JSON.stringify(input.policy)],
  );
}

async function appendClawtiProactivePolicyAudit(input: {
  workspace_key: string;
  entry: Omit<ProactivePolicyAuditEntry, 'id' | 'timestamp'>;
}): Promise<void> {
  await ensureClawtiProactiveTables();
  const record: ProactivePolicyAuditEntry = {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    ...input.entry,
  };
  await clawtiQuery(
    `INSERT INTO clawti.alan_proactive_policy_audit (id, workspace_key, entry, created_at)
     VALUES ($1, $2, $3::jsonb, NOW())`,
    [record.id, input.workspace_key, stringifyJsonb(record)],
  );
}

export async function updateClawtiProactivePolicy(input: {
  workspace_key: string;
  config: AlanConfig;
  patch: ProactivePolicyPatch;
  actor?: string;
  reason?: string;
}): Promise<ProactiveRuntimePolicy> {
  const current = await getClawtiProactivePolicy(input);
  const policy = mergeProactivePolicy(current, input.patch);
  await writeClawtiProactivePolicy({
    workspace_key: input.workspace_key,
    policy,
  });
  await appendClawtiProactivePolicyAudit({
    workspace_key: input.workspace_key,
    entry: {
      action: 'update',
      template_id: policy.template_id,
      actor: input.actor,
      reason: input.reason,
      patch: input.patch,
      policy,
    },
  });
  return policy;
}

export async function resetClawtiProactivePolicy(input: {
  workspace_key: string;
  config: AlanConfig;
  actor?: string;
  reason?: string;
}): Promise<ProactiveRuntimePolicy> {
  const policy = defaultProactivePolicy(input.config);
  await writeClawtiProactivePolicy({
    workspace_key: input.workspace_key,
    policy,
  });
  await appendClawtiProactivePolicyAudit({
    workspace_key: input.workspace_key,
    entry: {
      action: 'reset',
      template_id: policy.template_id,
      actor: input.actor,
      reason: input.reason,
      policy,
    },
  });
  return policy;
}

export async function applyClawtiProactivePolicyTemplate(input: {
  workspace_key: string;
  config: AlanConfig;
  template_id: string;
  actor?: string;
  reason?: string;
}): Promise<ProactiveRuntimePolicy | null> {
  const template = PROACTIVE_POLICY_TEMPLATES.find((item) => item.id === input.template_id);
  if (!template) return null;
  const policy = mergeProactivePolicy(defaultProactivePolicy(input.config), template.patch);
  await writeClawtiProactivePolicy({
    workspace_key: input.workspace_key,
    policy,
  });
  await appendClawtiProactivePolicyAudit({
    workspace_key: input.workspace_key,
    entry: {
      action: 'apply_template',
      template_id: template.id,
      actor: input.actor,
      reason: input.reason,
      patch: template.patch,
      policy,
    },
  });
  return policy;
}

export async function getClawtiProactivePolicyAudit(input: {
  workspace_key: string;
  limit?: number;
}): Promise<ProactivePolicyAuditEntry[]> {
  await ensureClawtiProactiveTables();
  const limit = Number.isFinite(input.limit) && (input.limit ?? 0) > 0
    ? Math.min(Math.trunc(input.limit!), 200)
    : 20;
  const rows = await clawtiQuery<{ entry: unknown }>(
    `SELECT entry
     FROM clawti.alan_proactive_policy_audit
     WHERE workspace_key = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [input.workspace_key, limit],
  );
  return rows
    .map((row) => row.entry)
    .filter((entry): entry is ProactivePolicyAuditEntry => Boolean(entry && typeof entry === 'object'))
    .map((entry) => entry as ProactivePolicyAuditEntry);
}

export function evaluateClawtiProactiveNow(input: {
  config: AlanConfig;
  now?: Date;
  emotion: EmotionSnapshot;
  goalInfluence: ActiveGoalProactiveInfluence;
  policy: ProactiveRuntimePolicy;
  runtimeState: ProactiveRuntimeState;
  request?: ProactiveEvaluateInput;
  dueCommitments?: MemoryCommitmentSignal[];
}): ProactiveEvaluateResult {
  const request = input.request ?? {};
  const now = input.now ?? resolveNow(request.now_iso);
  const nowIso = now.toISOString();
  const emotion = buildEvaluationEmotion(nowIso, input.emotion, request.emotion_override);
  const hoursSinceLastInteraction = resolveHoursSinceLastInteraction(
    now,
    emotion,
    request.hours_since_last_interaction,
  );
  const timezoneOffset = input.config.proactive_timezone_offset_hours
    ?? -(now.getTimezoneOffset() / 60);
  const localHour = typeof request.local_hour === 'number' && Number.isFinite(request.local_hour)
    ? normalizeHour(request.local_hour, 12)
    : normalizeHour(now.getUTCHours() + timezoneOffset, now.getUTCHours());
  const dueCommitments = input.dueCommitments ?? [];
  const triggerEval = evaluateTriggers({
    emotion,
    hoursSinceLastInteraction,
    localHour,
    dueCommitments,
    nowIso,
    lastTriggerAtByType: input.runtimeState.last_trigger_at,
    cooldownHoursByType: input.policy.cooldown_hours_by_type,
    quietHours: {
      enabled: input.policy.quiet_hours.enabled,
      startHour: input.policy.quiet_hours.start_hour,
      endHour: input.policy.quiet_hours.end_hour,
      urgentConfidence: input.policy.quiet_hours.urgent_confidence,
      allowTypes: input.policy.quiet_hours.allow_types,
    },
    priorityBiasByType: input.goalInfluence.priority_bias_by_type,
    suppressedTypes: input.goalInfluence.suppress_types,
    thresholds: {
      emotionMinLonging: input.config.proactive_trigger_emotion_min_longing,
      emotionMinGapHours: input.config.proactive_trigger_emotion_min_gap_hours,
      emotionMessageMinLonging: input.config.proactive_trigger_emotion_message_min_longing,
      idleMinGapHours: input.config.proactive_trigger_idle_min_gap_hours,
      idleMessageMinGapHours: input.config.proactive_trigger_idle_message_min_gap_hours,
    },
  });
  return {
    now_iso: nowIso,
    local_hour: localHour,
    hours_since_last_interaction: hoursSinceLastInteraction,
    due_commitments_count: dueCommitments.length,
    winner: triggerEval.winner,
    candidates: triggerEval.candidates,
    suppression_summary: buildSuppressionSummary(triggerEval.candidates),
    goal_context: {
      user_id: input.goalInfluence.user_id,
      source: input.goalInfluence.source,
      primary_goal_id: input.goalInfluence.primary_goal_id,
      secondary_goal_id: input.goalInfluence.secondary_goal_id,
      primary_prompt_hint: input.goalInfluence.primary_prompt_hint,
      secondary_prompt_hint: input.goalInfluence.secondary_prompt_hint,
      priority_bias_by_type: input.goalInfluence.priority_bias_by_type,
      suppress_types: input.goalInfluence.suppress_types,
    },
    policy: input.policy,
  };
}
