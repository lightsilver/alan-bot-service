import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { importCard } from '../../card-import/index.js';
import { callImportLLM } from '../../card-import/import-llm.js';
import { sendMessage as sendSTMessage } from '../../testing/st-client.js';
import { Judge } from '../../testing/judge.js';
import { readCustomEmotionProfile, writeCustomEmotionProfile, ensureEmotionProfileEntry, clampGain } from '../../custom-emotion/profile-store.js';
import type { AlanEngine } from '../engine.js';
import type { TriggerType } from '../../types/actions.js';
import type { CommitmentMemory } from '../../memory/types.js';
import type { EmotionDimension } from '../../types/index.js';
import type { GoalAuditReason, GoalConfig } from '../../goals/runtime.js';
import type { FaultInjectionState } from '../../storage/faults.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import type { DomainProfile } from '../../behavior/state/types.js';

interface QuickEvalRequest {
  prompts?: string[];
  st?: { base_url?: string; api_key?: string; character_name?: string };
  judge?: {
    base_url?: string;
    model?: string;
    api_key?: string;
    character_name?: string;
    character_description?: string;
    expected_language?: string;
    consensus?: number;
  };
}

interface EvalCaseRequest {
  id?: string;
  prompts: string[];
}

interface BatchEvalRequest {
  cases?: EvalCaseRequest[];
  st?: QuickEvalRequest['st'];
  judge?: QuickEvalRequest['judge'];
  save_report?: boolean;
}

type ReplyTestMode = 'normal' | 'force_reply' | 'force_canned';

type PersistStatsProvider = {
  getPersistStats: () => unknown;
};

type PersistStatsResetProvider = PersistStatsProvider & {
  resetPersistStats: () => unknown;
};

function parseBooleanFlag(raw: string | undefined): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1'
    || normalized === 'true'
    || normalized === 'yes'
    || normalized === 'on';
}

function supportsPersistStats(store: unknown): store is PersistStatsProvider {
  if (!store || typeof store !== 'object') return false;
  return typeof (store as PersistStatsProvider).getPersistStats === 'function';
}

function supportsPersistStatsReset(
  store: unknown,
): store is PersistStatsResetProvider {
  if (!supportsPersistStats(store)) return false;
  return typeof (store as PersistStatsResetProvider).resetPersistStats === 'function';
}

function readPersistStatsOrNull(store: unknown): unknown {
  if (!supportsPersistStats(store)) {
    return null;
  }
  return store.getPersistStats();
}

function resetPersistStatsIfSupported(store: unknown): {
  reset: boolean;
  persistStats: unknown;
} {
  if (!supportsPersistStatsReset(store)) {
    return {
      reset: false,
      persistStats: readPersistStatsOrNull(store),
    };
  }
  return {
    reset: true,
    persistStats: store.resetPersistStats(),
  };
}

export function adminRoutes(engine: AlanEngine) {
  const app = new Hono();
  const ws = engine.config.workspace_path;

  type SimulateBody = {
    trigger?: TriggerType;
    content?: string;
    timestamp?: string;
    metadata?: Record<string, unknown>;
  };

  type BehaviorPublicLifeSimulateBody = {
    user_id?: string;
    session_id?: string;
    domain_profile?: DomainProfile;
    content?: string;
    timestamp?: string;
    s1_output?: EventInterpretationOutput;
  };

  type CommitmentStatusBody = {
    status?: CommitmentMemory['status'];
    completed_at?: string;
  };

  type GoalMissionBody = {
    user_id?: string;
    primary_goal_id?: string;
    secondary_goal_id?: string;
  };

  type ReplyModeBody = {
    mode?: ReplyTestMode;
    canned_text?: string;
  };

  type GoalMissionSwapBody = {
    user_id?: string;
  };

  type GoalConfigBody = {
    config?: GoalConfig;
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
  };

  type ProactiveTemplateApplyBody = {
    actor?: string;
    reason?: string;
  };

  type ProactiveEvaluateBody = {
    now_iso?: string;
    local_hour?: number;
    hours_since_last_interaction?: number;
    goal_user_id?: string;
    due_commitments?: Array<{
      id: number;
      content: string;
      due_at: string | null;
    }>;
    emotion_override?: Partial<Record<
      'joy' | 'sadness' | 'anger' | 'anxiety' | 'longing' | 'trust',
      number
    >>;
  };

  function resolveUserId(raw: string | undefined): string {
    if (!raw) return 'default';
    const normalized = raw.trim();
    return normalized.length > 0 ? normalized : 'default';
  }

  function resolveReplyMode(
    faults: FaultInjectionState,
  ): ReplyTestMode {
    if (!faults.enabled || faults.force_decision !== 'reply') {
      return 'normal';
    }
    return faults.force_reply_text ? 'force_canned' : 'force_reply';
  }

  function getReplyModePayload() {
    const faults = engine.faultStore.get();
    return {
      status: 'ok' as const,
      mode: resolveReplyMode(faults),
      canned_text: faults.force_reply_text,
      faults: {
        enabled: faults.enabled,
        force_decision: faults.force_decision,
        force_reply_text: faults.force_reply_text,
      },
    };
  }

  function clampMemoryLimit(raw: string | undefined, fallback: number): number {
    const limitRaw = Number(raw ?? String(fallback));
    return Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.floor(limitRaw), 0), 200)
      : fallback;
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

  function isGoalAuditReason(value: string | undefined): value is GoalAuditReason {
    return value === 'mission_set'
      || value === 'mission_cleared'
      || value === 'mission_swapped'
      || value === 'mission_invalid_reset_to_baseline'
      || value === 'primary_completed_switch_to_baseline'
      || value === 'secondary_completed_disabled';
  }

  function parseOptionalNumber(raw: string | undefined): number | undefined {
    if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  function buildEvaluateInputFromQuery(
    getQuery: (name: string) => string | undefined,
  ): ProactiveEvaluateBody {
    const input: ProactiveEvaluateBody = {};
    const nowIso = getQuery('now_iso');
    if (typeof nowIso === 'string' && nowIso.trim().length > 0) {
      input.now_iso = nowIso.trim();
    }
    const goalUserId = getQuery('goal_user_id');
    if (typeof goalUserId === 'string' && goalUserId.trim().length > 0) {
      input.goal_user_id = goalUserId.trim();
    }

    const localHour = parseOptionalNumber(getQuery('local_hour'));
    if (typeof localHour === 'number') {
      input.local_hour = localHour;
    }

    const hoursSinceLastInteraction = parseOptionalNumber(
      getQuery('hours_since_last_interaction'),
    );
    if (typeof hoursSinceLastInteraction === 'number') {
      input.hours_since_last_interaction = hoursSinceLastInteraction;
    }

    const emotionKeys = [
      'joy',
      'sadness',
      'anger',
      'anxiety',
      'longing',
      'trust',
    ] as const;
    const emotionOverride: NonNullable<ProactiveEvaluateBody['emotion_override']> = {};
    for (const key of emotionKeys) {
      const value = parseOptionalNumber(getQuery(`emotion_${key}`));
      if (typeof value === 'number') {
        emotionOverride[key] = value;
      }
    }
    if (Object.keys(emotionOverride).length > 0) {
      input.emotion_override = emotionOverride;
    }

    return input;
  }

  const goalsConfigPath = path.join(ws, 'internal', 'goals.json');

  function asObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  }

  function normalizeGoalConfigResult(raw: unknown): {
    config: GoalConfig;
    warnings: string[];
  } {
    const warnings: string[] = [];
    const obj = asObject(raw);
    const baselineRaw = asObject(obj.baseline);
    const goalsRaw = asObject(obj.goals);

    const hasBaselinePrimary = typeof baselineRaw.primary_goal_id === 'string'
      && baselineRaw.primary_goal_id.trim().length > 0;
    const baselinePrimary = hasBaselinePrimary
      ? String(baselineRaw.primary_goal_id).trim()
      : 'user_delight';
    if (!hasBaselinePrimary) {
      warnings.push('baseline.primary_goal_id missing; fallback to "user_delight".');
    }

    const baselineSecondary = typeof baselineRaw.secondary_goal_id === 'string'
      && baselineRaw.secondary_goal_id.trim().length > 0
      ? baselineRaw.secondary_goal_id.trim()
      : undefined;

    const normalizedGoals: Record<string, Record<string, unknown>> = {};
    if (Object.keys(goalsRaw).length === 0) {
      warnings.push('goals is empty; runtime will only use baseline defaults.');
    }
    for (const [goalId, value] of Object.entries(goalsRaw)) {
      const def = asObject(value);
      const id = typeof def.id === 'string' && def.id.trim().length > 0
        ? def.id.trim()
        : goalId;

      const next: Record<string, unknown> = {
        ...def,
        id,
      };

      const promptGuidance = def.prompt_guidance;
      if (typeof promptGuidance === 'string') {
        const normalized = promptGuidance.trim();
        next.prompt_guidance = normalized;
        if (normalized.length > 280) {
          warnings.push(
            `goal "${id}" prompt_guidance is long (${normalized.length}); runtime trims to 280 chars.`,
          );
        }
      } else if (promptGuidance && typeof promptGuidance === 'object') {
        const guideObj = asObject(promptGuidance);
        const normalizedGuidance: Record<string, string> = {};
        for (const key of ['default', 'zh', 'en', 'ja'] as const) {
          const val = guideObj[key];
          if (typeof val === 'string' && val.trim().length > 0) {
            const normalized = val.trim();
            normalizedGuidance[key] = normalized;
            if (normalized.length > 280) {
              warnings.push(
                `goal "${id}" prompt_guidance.${key} is long (${normalized.length}); runtime trims to 280 chars.`,
              );
            }
          }
        }
        if (Object.keys(normalizedGuidance).length > 0) {
          next.prompt_guidance = normalizedGuidance;
        } else {
          delete next.prompt_guidance;
          warnings.push(
            `goal "${id}" prompt_guidance object has no valid keys (default/zh/en/ja); ignored.`,
          );
        }
      } else {
        delete next.prompt_guidance;
        warnings.push(`goal "${id}" has no prompt_guidance; only mode-level guidance will apply.`);
      }

      normalizedGoals[id] = next;
    }

    const purchaseWindow = typeof obj.purchase_window_days === 'number'
      && Number.isFinite(obj.purchase_window_days)
      && obj.purchase_window_days > 0
      ? obj.purchase_window_days
      : 7;
    if (purchaseWindow !== obj.purchase_window_days) {
      warnings.push('purchase_window_days invalid; fallback to 7.');
    }

    return {
      config: {
        purchase_window_days: purchaseWindow,
        baseline: {
          primary_goal_id: baselinePrimary,
          secondary_goal_id: baselineSecondary,
        },
        goals: normalizedGoals as unknown as GoalConfig['goals'],
      },
      warnings: Array.from(new Set(warnings)),
    };
  }

  function normalizeGoalConfig(raw: unknown): GoalConfig {
    return normalizeGoalConfigResult(raw).config;
  }

  function readGoalConfigFile(): {
    path: string;
    file_exists: boolean;
    config: GoalConfig;
  } {
    try {
      if (!fs.existsSync(goalsConfigPath)) {
        return {
          path: goalsConfigPath,
          file_exists: false,
          config: normalizeGoalConfig({}),
        };
      }
      const raw = JSON.parse(fs.readFileSync(goalsConfigPath, 'utf-8')) as unknown;
      return {
        path: goalsConfigPath,
        file_exists: true,
        config: normalizeGoalConfig(raw),
      };
    } catch {
      return {
        path: goalsConfigPath,
        file_exists: true,
        config: normalizeGoalConfig({}),
      };
    }
  }

  app.post('/admin/reimport', async (c) => {
    const body = await c.req.json<{ card_path?: string }>().catch(() => ({} as { card_path?: string }));
    const cardPath = body.card_path;

    if (!cardPath) {
      return c.json({ status: 'error', message: 'card_path is required' }, 400);
    }

    try {
      const config = engine.config;
      const workspacePath = config.workspace_path;

      // 1. Re-import card (preserves MEMORY.md, emotion_state.md)
      const result = await importCard(cardPath, workspacePath, {
        reimport: true,
        embeddingConfig: config.embedding_url
          ? { baseUrl: config.embedding_url }
          : undefined,
      });
      engine.pipeline.invalidateCardDataCache();

      // 2. Run Import LLM to regenerate IMPULSE.md and SOUL.md
      const llmResult = await callImportLLM(config, workspacePath);

      return c.json({
        status: 'ok',
        import: {
          wi_count: result.wi_count,
          detected_language: result.detected_language,
        },
        import_llm: llmResult ? 'success' : 'skipped_or_failed',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/archive', async (c) => {
    try {
      const count = engine.chatHistory.archive();
      return c.json({ status: 'ok', archived_count: count });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/life-simulate', async (c) => {
    try {
      const result = await engine.run({
        trigger: 'cron',
        content: '[LifeSimulation] Periodic activity check',
        timestamp: new Date().toISOString(),
      });
      return c.json({
        status: 'ok',
        decision: result.decision,
        actions: result.actions.map(a => a.type),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/behavior/public-life/simulate', async (c) => {
    const body = await c.req.json<BehaviorPublicLifeSimulateBody>().catch(() => null);
    if (!body?.content || body.content.trim().length === 0) {
      return c.json({ status: 'error', message: 'content is required' }, 400);
    }
    if (!body?.s1_output) {
      return c.json({ status: 'error', message: 's1_output is required' }, 400);
    }

    try {
      const result = await engine.runBehaviorPublicLifeBridge({
        user_id: resolveUserId(body.user_id),
        session_id: body.session_id?.trim() || 'session-1',
        domain_profile: body.domain_profile ?? 'companion_safe',
        event: {
          type: 'user_message',
          content: body.content,
          timestamp: body.timestamp ?? new Date().toISOString(),
        },
        s1_output: body.s1_output,
      });

      return c.json({
        status: 'ok',
        ...result,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/simulate', async (c) => {
    const body = await c.req.json<SimulateBody>().catch(() => null);
    if (!body?.content || body.content.trim().length === 0) {
      return c.json({ status: 'error', message: 'content is required' }, 400);
    }

    try {
      const result = await engine.run({
        trigger: body.trigger ?? 'user_message',
        content: body.content,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: attachClientIdMetadata(c.req.raw, body.metadata),
      });

      return c.json({
        status: 'ok',
        trace_id: result.trace_id,
        decision: result.decision,
        action_types: result.actions.map((action) => action.type),
        actions: result.actions,
        impulse: result.impulse,
        emotion: result.emotion,
        goal_runtime: result.goal_runtime,
        metrics: result.metrics,
        reply: result.reply ?? null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/eval/quick', async (c) => {
    const body = await c.req.json<QuickEvalRequest>().catch(() => ({} as QuickEvalRequest));

    const prompts = (body.prompts ?? []).filter((p: string) => p.trim().length > 0);
    if (prompts.length === 0) {
      return c.json({ status: 'error', message: 'prompts is required and must be non-empty' }, 400);
    }

    try {
      const quickCase = await runEvalCase(engine, {
        id: 'quick',
        prompts,
      }, body.st, body.judge);

      const alanScores = quickCase.alan.judge_scores;
      const stScores = quickCase.st?.judge_scores;

      return c.json({
        status: 'ok',
        prompts: prompts.length,
        alan: {
          replies: quickCase.alan.replies,
          avg_latency_ms: average(quickCase.alan.replies.map((r) => r.latency_ms)),
          avg_judge_score: avg(alanScores),
        },
        st: quickCase.st
          ? {
              replies: quickCase.st.replies,
              avg_latency_ms: average(quickCase.st.replies.map((r) => r.latency_ms)),
              avg_judge_score: avg(stScores),
            }
          : null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.get('/admin/memory-extraction', (c) => {
    const info = engine.getMemoryExtractionProfileInfo();
    return c.json({
      status: 'ok',
      ...info,
    });
  });

  app.post('/admin/memory-extraction/reload', (c) => {
    const result = engine.reloadMemoryExtractionProfile();
    return c.json({
      status: 'ok',
      ...result,
    });
  });

  app.get('/admin/memory/snapshot', (c) => {
    const factLimit = clampMemoryLimit(c.req.query('fact_limit'), 6);
    const episodeLimit = clampMemoryLimit(c.req.query('episode_limit'), 4);
    const affectiveLimit = clampMemoryLimit(c.req.query('affective_limit'), 3);
    const commitmentLimit = clampMemoryLimit(c.req.query('commitment_limit'), 3);
    const includePersistStats = parseBooleanFlag(
      c.req.query('include_persist_stats'),
    );

    const snapshot = engine.structuredMemoryStore.getStructuredSnapshot({
      factLimit,
      episodeLimit,
      affectiveLimit,
      commitmentLimit,
      markEpisodeRecalled: false,
    });

    if (!includePersistStats) {
      return c.json({
        status: 'ok',
        ...snapshot,
      });
    }

    const persistStats = readPersistStatsOrNull(engine.structuredMemoryStore);

    return c.json({
      status: 'ok',
      ...snapshot,
      persist_stats: persistStats,
    });
  });

  app.get('/admin/memory/persist-stats', (c) => {
    return c.json({
      status: 'ok',
      persist_stats: readPersistStatsOrNull(engine.structuredMemoryStore),
    });
  });

  app.post('/admin/memory/persist-stats/reset', (c) => {
    const resetResult = resetPersistStatsIfSupported(engine.structuredMemoryStore);
    return c.json({
      status: 'ok',
      reset: resetResult.reset,
      persist_stats: resetResult.persistStats,
    });
  });

  app.get('/admin/proactive/policy', (c) => {
    const info = engine.getProactivePolicyInfo();
    return c.json({
      status: 'ok',
      ...info,
    });
  });

  app.post('/admin/proactive/policy', async (c) => {
    const body = await c.req.json<ProactivePolicyBody>().catch(() => null);
    if (!body) {
      return c.json({
        status: 'error',
        message: 'invalid JSON body',
      }, 400);
    }
    if (!body.cooldown_hours_by_type && !body.quiet_hours) {
      return c.json({
        status: 'error',
        message: 'cooldown_hours_by_type or quiet_hours is required',
      }, 400);
    }

    const policy = engine.updateProactivePolicy({
      cooldown_hours_by_type: body.cooldown_hours_by_type,
      quiet_hours: body.quiet_hours,
    }, {
      actor: body.actor,
      reason: body.reason,
    });
    return c.json({
      status: 'ok',
      policy,
    });
  });

  app.post('/admin/proactive/policy/reset', async (c) => {
    const body = await c.req.json<{ actor?: string; reason?: string }>().catch(
      () => ({}) as { actor?: string; reason?: string },
    );
    const policy = engine.resetProactivePolicy({
      actor: body.actor,
      reason: body.reason,
    });
    return c.json({
      status: 'ok',
      policy,
    });
  });

  app.get('/admin/proactive/policy/templates', (c) => {
    const templates = engine.listProactivePolicyTemplates();
    return c.json({
      status: 'ok',
      templates,
    });
  });

  app.post('/admin/proactive/policy/templates/:id/apply', async (c) => {
    const templateId = c.req.param('id');
    const body = await c.req.json<ProactiveTemplateApplyBody>().catch(
      () => ({}) as ProactiveTemplateApplyBody,
    );
    const policy = engine.applyProactivePolicyTemplate(templateId, {
      actor: body.actor,
      reason: body.reason,
    });
    if (!policy) {
      return c.json({
        status: 'error',
        message: 'template not found',
      }, 404);
    }
    return c.json({
      status: 'ok',
      template_id: templateId,
      policy,
    });
  });

  app.get('/admin/proactive/policy/audit', (c) => {
    const limitRaw = Number(c.req.query('limit') ?? '20');
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.floor(limitRaw), 1), 200)
      : 20;
    const entries = engine.getProactivePolicyAudit(limit);
    return c.json({
      status: 'ok',
      entries,
      total: entries.length,
    });
  });

  app.post('/admin/proactive/evaluate', async (c) => {
    const body = await c.req.json<ProactiveEvaluateBody>().catch(
      () => ({}) as ProactiveEvaluateBody,
    );
    const result = engine.evaluateProactiveNow(body);
    return c.json({
      status: 'ok',
      ...result,
    });
  });

  app.get('/admin/proactive/evaluate', (c) => {
    const input = buildEvaluateInputFromQuery((name) => c.req.query(name));
    const result = engine.evaluateProactiveNow(input);
    return c.json({
      status: 'ok',
      ...result,
    });
  });

  app.get('/admin/commitments', (c) => {
    const rawStatus = c.req.query('status');
    const status: CommitmentMemory['status'] | 'all' =
      rawStatus === 'open' || rawStatus === 'done' || rawStatus === 'cancelled'
        ? rawStatus
        : 'all';
    const limit = Math.max(clampMemoryLimit(c.req.query('limit'), 50), 1);
    const commitments = engine.structuredMemoryStore.listCommitments({
      status,
      limit,
    });
    return c.json({
      status: 'ok',
      commitments,
      total: commitments.length,
    });
  });

  app.post('/admin/commitments/:id/status', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({
        status: 'error',
        message: 'invalid commitment id',
      }, 400);
    }

    const body = await c.req.json<CommitmentStatusBody>().catch(() => null);
    const status = body?.status;
    if (status !== 'open' && status !== 'done' && status !== 'cancelled') {
      return c.json({
        status: 'error',
        message: 'status must be open, done, or cancelled',
      }, 400);
    }

    const updated = engine.structuredMemoryStore.setCommitmentStatus(
      id,
      status,
      body?.completed_at,
    );
    if (!updated) {
      return c.json({
        status: 'error',
        message: 'commitment not found',
      }, 404);
    }

    const commitment = engine.structuredMemoryStore.getCommitmentById(id);
    return c.json({
      status: 'ok',
      commitment,
    });
  });

  app.get('/admin/goals/state', (c) => {
    const userId = resolveUserId(c.req.query('user_id'));
    const state = engine.getGoalState(userId);
    return c.json({
      status: 'ok',
      user_id: userId,
      ...state,
    });
  });

  app.get('/admin/goals/audit', (c) => {
    const userId = resolveUserId(c.req.query('user_id'));
    const limitRaw = Number.parseInt(c.req.query('limit') ?? '20', 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(200, limitRaw))
      : 20;
    const reasonRaw = c.req.query('reason')?.trim();
    if (reasonRaw && !isGoalAuditReason(reasonRaw)) {
      return c.json({
        status: 'error',
        message: 'reason is invalid',
      }, 400);
    }

    const reason = reasonRaw && isGoalAuditReason(reasonRaw)
      ? reasonRaw
      : undefined;
    const audit = engine.getGoalAudit(userId, {
      limit,
      reason,
    });
    return c.json({
      status: 'ok',
      user_id: userId,
      count: audit.length,
      audit,
    });
  });

  app.post('/admin/goals/mission', async (c) => {
    const body = await c.req.json<GoalMissionBody>().catch(() => null);
    const userId = resolveUserId(body?.user_id);
    const primaryGoalId = body?.primary_goal_id?.trim();
    const secondaryGoalId = body?.secondary_goal_id?.trim();

    if (!primaryGoalId) {
      return c.json({
        status: 'error',
        message: 'primary_goal_id is required',
      }, 400);
    }
    if (secondaryGoalId && secondaryGoalId === primaryGoalId) {
      return c.json({
        status: 'error',
        message: 'secondary_goal_id must differ from primary_goal_id',
      }, 400);
    }

    try {
      const state = engine.setMissionGoals(userId, {
        primary_goal_id: primaryGoalId,
        secondary_goal_id: secondaryGoalId || undefined,
      });

      return c.json({
        status: 'ok',
        user_id: userId,
        ...state,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isValidationError = message.includes('goal_id')
        || message.includes('primary_goal_id')
        || message.includes('secondary_goal_id');
      return c.json({
        status: 'error',
        message,
      }, isValidationError ? 400 : 500);
    }
  });

  app.post('/admin/goals/mission/clear', async (c) => {
    const body = await c.req.json<{ user_id?: string }>().catch(() => null);
    const userId = resolveUserId(body?.user_id);
    const state = engine.clearMissionGoals(userId);
    return c.json({
      status: 'ok',
      user_id: userId,
      ...state,
    });
  });

  app.get('/admin/testing/reply-mode', (c) => {
    return c.json(getReplyModePayload());
  });

  app.post('/admin/testing/reply-mode', async (c) => {
    const body = await c.req.json<ReplyModeBody>().catch(() => null);
    if (!body?.mode) {
      return c.json({
        status: 'error',
        message: 'mode is required',
      }, 400);
    }

    if (body.mode !== 'normal' && body.mode !== 'force_reply' && body.mode !== 'force_canned') {
      return c.json({
        status: 'error',
        message: 'mode must be one of normal, force_reply, force_canned',
      }, 400);
    }

    if (body.mode === 'normal') {
      engine.faultStore.reset();
      return c.json(getReplyModePayload());
    }

    const next: Partial<FaultInjectionState> = {
      ...engine.faultStore.reset(),
      enabled: true,
      force_decision: 'reply',
      force_reply_text: null,
      force_s1_degraded: false,
      force_s2_degraded: false,
      disable_wi: false,
      extra_latency_ms: 0,
    };

    if (body.mode === 'force_canned') {
      const canned = body.canned_text?.trim();
      next.force_reply_text = canned && canned.length > 0
        ? canned
        : '[TestMode] 我在，继续说。';
    }

    engine.faultStore.set(next);
    return c.json(getReplyModePayload());
  });

  app.post('/admin/goals/mission/swap', async (c) => {
    const body = await c.req.json<GoalMissionSwapBody>().catch(() => null);
    const userId = resolveUserId(body?.user_id);
    const result = engine.swapMissionGoals(userId);
    if (!result.swapped) {
      return c.json({
        status: 'error',
        message: 'active mission with secondary_goal_id is required to swap',
        user_id: userId,
        ...result.state,
      }, 400);
    }

    return c.json({
      status: 'ok',
      user_id: userId,
      swapped: true,
      transition: result.transition,
      ...result.state,
    });
  });

  app.get('/admin/goals/config', (c) => {
    const result = readGoalConfigFile();
    return c.json({
      status: 'ok',
      ...result,
    });
  });

  app.post('/admin/goals/config/validate', async (c) => {
    const body = await c.req.json<GoalConfigBody | GoalConfig>().catch(() => null);
    if (!body) {
      return c.json({
        status: 'error',
        message: 'invalid JSON body',
      }, 400);
    }

    const rawConfig = asObject(body).config ?? body;
    const validated = normalizeGoalConfigResult(rawConfig);
    return c.json({
      status: 'ok',
      path: goalsConfigPath,
      config: validated.config,
      warnings: validated.warnings,
    });
  });

  app.post('/admin/goals/config', async (c) => {
    const body = await c.req.json<GoalConfigBody | GoalConfig>().catch(() => null);
    if (!body) {
      return c.json({
        status: 'error',
        message: 'invalid JSON body',
      }, 400);
    }

    const rawConfig = asObject(body).config ?? body;
    const config = normalizeGoalConfig(rawConfig);

    try {
      fs.mkdirSync(path.dirname(goalsConfigPath), { recursive: true });
      fs.writeFileSync(goalsConfigPath, JSON.stringify(config, null, 2), 'utf-8');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({
        status: 'error',
        message: `failed to write goals config: ${message}`,
      }, 500);
    }

    return c.json({
      status: 'ok',
      path: goalsConfigPath,
      file_exists: true,
      config,
    });
  });

  app.post('/admin/eval/batch', async (c) => {
    const body = await c.req.json<BatchEvalRequest>().catch(() => ({} as BatchEvalRequest));
    const cases = (body.cases ?? []).map((item, idx) => ({
      id: item.id ?? `case-${idx + 1}`,
      prompts: (item.prompts ?? []).filter((p) => typeof p === 'string' && p.trim().length > 0),
    })).filter((item) => item.prompts.length > 0);
    if (cases.length === 0) {
      return c.json({ status: 'error', message: 'cases is required and each case needs non-empty prompts' }, 400);
    }

    try {
      const results: Awaited<ReturnType<typeof runEvalCase>>[] = [];
      for (const evalCase of cases) {
        results.push(await runEvalCase(engine, evalCase, body.st, body.judge));
      }

      const report = {
        report_id: `eval-${Date.now()}`,
        created_at: new Date().toISOString(),
        case_count: results.length,
        cases: results,
        summary: {
          alan_avg_latency_ms: average(results.flatMap((r) => r.alan.replies.map((x) => x.latency_ms))),
          alan_avg_judge_score: average(results.flatMap((r) => r.alan.judge_scores ?? [])),
          st_avg_latency_ms: average(results.flatMap((r) => r.st?.replies.map((x) => x.latency_ms) ?? [])),
          st_avg_judge_score: average(results.flatMap((r) => r.st?.judge_scores ?? [])),
        },
      };

      if (body.save_report !== false) {
        const reportsDir = path.join(ws, 'internal', 'eval-reports');
        fs.mkdirSync(reportsDir, { recursive: true });
        fs.writeFileSync(
          path.join(reportsDir, `${report.report_id}.json`),
          JSON.stringify(report, null, 2),
          'utf-8',
        );
      }

      return c.json({ status: 'ok', ...report });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.get('/admin/eval/reports', async (c) => {
    try {
      const reportsDir = path.join(ws, 'internal', 'eval-reports');
      if (!fs.existsSync(reportsDir)) return c.json({ reports: [] });
      const reports = fs.readdirSync(reportsDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => path.join(reportsDir, f))
        .map((filePath) => {
          const data = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
            report_id: string;
            created_at: string;
            case_count: number;
            summary?: Record<string, number | undefined>;
          };
          return {
            report_id: data.report_id,
            created_at: data.created_at,
            case_count: data.case_count,
            summary: data.summary ?? {},
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return c.json({ reports });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.get('/admin/eval/reports/:id', async (c) => {
    try {
      const id = c.req.param('id');
      const reportPath = path.join(ws, 'internal', 'eval-reports', `${id}.json`);
      if (!fs.existsSync(reportPath)) {
        return c.json({ status: 'error', message: 'report not found' }, 404);
      }
      return c.json(JSON.parse(fs.readFileSync(reportPath, 'utf-8')));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.get('/admin/custom-emotions', (c) => {
    const cardDataPath = path.join(ws, 'internal', 'card-data.json');
    if (!fs.existsSync(cardDataPath)) {
      return c.json({ status: 'error', message: 'card-data.json not found' }, 404);
    }
    try {
      const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as {
        behavioral_engine?: {
          custom_emotions?: Record<string, unknown>;
        };
      };
      const snapshot = engine.emotionStore.read(ws);
      const profile = readCustomEmotionProfile(ws);
      return c.json({
        status: 'ok',
        custom_emotions: cardData.behavioral_engine?.custom_emotions ?? {},
        profile,
        current_state: snapshot?.custom_state ?? {},
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  app.post('/admin/custom-emotions', async (c) => {
    const body = await c.req.json<{
      custom_emotions?: Record<string, {
        range: [number, number];
        baseline: number;
        projection?: Partial<Record<EmotionDimension, number>>;
      }>;
      profile_gains?: Record<string, number | string>;
    }>().catch(() => ({} as {
      custom_emotions?: Record<string, {
        range: [number, number];
        baseline: number;
        projection?: Partial<Record<EmotionDimension, number>>;
      }>;
      profile_gains?: Record<string, number | string>;
    }));

    const cardDataPath = path.join(ws, 'internal', 'card-data.json');
    if (!fs.existsSync(cardDataPath)) {
      return c.json({ status: 'error', message: 'card-data.json not found' }, 404);
    }

    try {
      const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as {
        behavioral_engine?: {
          schema_version?: string;
          custom_emotions?: Record<string, unknown>;
        };
      };
      const incoming = body.custom_emotions ?? {};
      const sanitizedCustom = sanitizeCustomEmotionConfig(incoming);

      cardData.behavioral_engine = {
        ...(cardData.behavioral_engine ?? { schema_version: '1.0' }),
        schema_version: cardData.behavioral_engine?.schema_version ?? '1.0',
        custom_emotions: sanitizedCustom,
      };
      fs.writeFileSync(cardDataPath, JSON.stringify(cardData, null, 2), 'utf-8');

      const snapshot = engine.emotionStore.read(ws);
      if (snapshot) {
        const nextState: Record<string, number> = {};
        for (const [name, cfg] of Object.entries(sanitizedCustom)) {
          const prev = snapshot.custom_state?.[name];
          nextState[name] = typeof prev === 'number' ? prev : cfg.baseline;
        }
        snapshot.custom_state = nextState;
        engine.emotionStore.write(ws, snapshot);
      }

      const profile = readCustomEmotionProfile(ws);
      for (const [name, gain] of Object.entries(body.profile_gains ?? {})) {
        if (!sanitizedCustom[name]) continue;
        const gainNum = Number(gain);
        if (!Number.isFinite(gainNum)) continue;
        const entry = ensureEmotionProfileEntry(profile, name);
        entry.delta_gain = clampGain(gainNum);
        entry.updated_at = new Date().toISOString();
      }
      profile.updated_at = new Date().toISOString();
      writeCustomEmotionProfile(ws, profile);

      engine.pipeline.invalidateCardDataCache();

      return c.json({
        status: 'ok',
        updated: Object.keys(sanitizedCustom).length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ status: 'error', message }, 500);
    }
  });

  return app;
}

function average(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(3));
}

function avg(values: number[] | undefined): number | undefined {
  return values && values.length > 0
    ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(3))
    : undefined;
}

async function runEvalCase(
  engine: AlanEngine,
  evalCase: { id: string; prompts: string[] },
  st: QuickEvalRequest['st'],
  judgeCfg: QuickEvalRequest['judge'],
): Promise<{
  case_id: string;
  prompts: string[];
  alan: {
    replies: Array<{ prompt: string; reply: string; latency_ms: number }>;
    judge_scores?: number[];
  };
  st: {
    replies: Array<{ prompt: string; reply: string; latency_ms: number }>;
    judge_scores?: number[];
  } | null;
}> {
  const alanReplies: Array<{ prompt: string; reply: string; latency_ms: number }> = [];
  for (const prompt of evalCase.prompts) {
    const start = Date.now();
    const result = await engine.run({
      trigger: 'user_message',
      content: prompt,
      timestamp: new Date().toISOString(),
      metadata: {
        client_id: `admin-eval:${evalCase.id}`,
      },
    });
    alanReplies.push({
      prompt,
      reply: result.reply ?? '',
      latency_ms: Date.now() - start,
    });
  }

  let stReplies: Array<{ prompt: string; reply: string; latency_ms: number }> | undefined;
  if (st?.base_url) {
    stReplies = [];
    for (const prompt of evalCase.prompts) {
      const res = await sendSTMessage(prompt, {
        baseUrl: st.base_url,
        apiKey: st.api_key,
      }, st.character_name);
      stReplies.push({
        prompt,
        reply: res.text,
        latency_ms: res.latency_ms,
      });
    }
  }

  let alanScores: number[] | undefined;
  let stScores: number[] | undefined;
  if (judgeCfg?.base_url) {
    const judge = new Judge({
      llmBaseUrl: judgeCfg.base_url,
      llmModel: judgeCfg.model,
      apiKey: judgeCfg.api_key,
      consensusCount: judgeCfg.consensus ?? 3,
    });
    const characterName = judgeCfg.character_name ?? engine.config.agent_id;
    const expectedLanguage = judgeCfg.expected_language ?? engine.config.character_language;
    const description = judgeCfg.character_description ?? 'Roleplay character';

    alanScores = [];
    for (const item of alanReplies) {
      const verdict = await judge.evaluate({
        characterName,
        characterDescription: description,
        conversationHistory: [{ role: 'user', content: item.prompt }],
        replyToEvaluate: item.reply,
        expectedLanguage,
      });
      alanScores.push(verdict.overall);
    }

    if (stReplies) {
      stScores = [];
      for (const item of stReplies) {
        const verdict = await judge.evaluate({
          characterName,
          characterDescription: description,
          conversationHistory: [{ role: 'user', content: item.prompt }],
          replyToEvaluate: item.reply,
          expectedLanguage,
        });
        stScores.push(verdict.overall);
      }
    }
  }

  return {
    case_id: evalCase.id,
    prompts: evalCase.prompts,
    alan: {
      replies: alanReplies,
      judge_scores: alanScores,
    },
    st: stReplies
      ? {
          replies: stReplies,
          judge_scores: stScores,
        }
      : null,
  };
}

function sanitizeCustomEmotionConfig(
  raw: Record<string, { range: [number, number]; baseline: number; projection?: Partial<Record<EmotionDimension, number>> }>,
): Record<string, { range: [number, number]; baseline: number; projection?: Partial<Record<EmotionDimension, number>> }> {
  const out: Record<string, { range: [number, number]; baseline: number; projection?: Partial<Record<EmotionDimension, number>> }> = {};
  const dims: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];

  for (const [name, cfg] of Object.entries(raw)) {
    if (name.length === 0 || name.length > 64) continue;
    if (!cfg || !Array.isArray(cfg.range) || cfg.range.length !== 2) continue;
    const min = Number(cfg.range[0]);
    const max = Number(cfg.range[1]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) continue;
    const baselineRaw = Number(cfg.baseline);
    if (!Number.isFinite(baselineRaw)) continue;
    const baseline = Math.min(max, Math.max(min, baselineRaw));

    const projection: Partial<Record<EmotionDimension, number>> = {};
    for (const dim of dims) {
      const value = cfg.projection?.[dim];
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      projection[dim] = Math.min(1, Math.max(-1, value));
    }

    out[name] = {
      range: [min, max],
      baseline,
      projection: Object.keys(projection).length > 0 ? projection : undefined,
    };
  }

  return out;
}
