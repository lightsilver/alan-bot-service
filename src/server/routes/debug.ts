import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { AlanEngine } from '../engine.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { getEmbedding } from '../../embedding/client.js';
import { preFilter } from '../../wi-engine/pre-filter.js';
import { scanEntries } from '../../wi-engine/text-scanner.js';
import { scoreEntries } from '../../wi-engine/semantic-scorer.js';
import { evaluateState } from '../../wi-engine/state-evaluator.js';
import { evaluateTemporal } from '../../wi-engine/temporal-evaluator.js';
import { combineSignals } from '../../wi-engine/combiner.js';
import type { SignalScores } from '../../wi-engine/combiner.js';
import { activateEntries } from '../../wi-engine/activation.js';
import type { FaultInjectionState } from '../../storage/faults.js';
import type { GoalAuditReason } from '../../goals/runtime.js';
import { compareControlPlaneDebugSummaries } from '../../control-plane/debug.js';

function asInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function readJsonOrNull(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
  } catch {
    return null;
  }
}

function readTextOrNull(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

function maskSecret(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.length <= 8) return '***';
  return `${value.slice(0, 4)}***${value.slice(-4)}`;
}

function isGoalAuditReason(value: string | undefined): value is GoalAuditReason {
  return value === 'mission_set'
    || value === 'mission_cleared'
    || value === 'mission_swapped'
    || value === 'mission_invalid_reset_to_baseline'
    || value === 'primary_completed_switch_to_baseline'
    || value === 'secondary_completed_disabled';
}

interface FaultPreset {
  id: string;
  name: string;
  description: string;
  expected: string[];
  checks: {
    require_applied_faults?: string[];
    expect_decision?: 'reply' | 'hesitate' | 'suppress';
    expect_reply_equals?: string;
    expect_metrics_degraded?: boolean;
    expect_wi_candidates_max?: number;
  };
  patch: Partial<FaultInjectionState>;
}

const FAULT_PRESETS: FaultPreset[] = [
  {
    id: 'normal',
    name: 'Normal',
    description: 'Disable all fault injections and restore default behavior.',
    expected: [
      'Fault injection disabled',
      'No forced decision/reply/degrade behavior',
    ],
    checks: {},
    patch: { enabled: false },
  },
  {
    id: 's1-degraded',
    name: 'S1 Degraded',
    description: 'Force System1 fallback path for robustness checks.',
    expected: [
      'metrics.degraded should be true',
      'applied faults should include force_s1_degraded',
    ],
    checks: {
      expect_metrics_degraded: true,
      require_applied_faults: ['force_s1_degraded'],
    },
    patch: { enabled: true, force_s1_degraded: true },
  },
  {
    id: 's2-degraded',
    name: 'S2 Degraded',
    description: 'Force System2 degraded response ("...").',
    expected: [
      'decision should be reply',
      'reply should equal "..."',
      'applied faults should include force_s2_degraded',
    ],
    checks: {
      expect_decision: 'reply',
      expect_reply_equals: '...',
      require_applied_faults: ['force_s2_degraded'],
    },
    patch: { enabled: true, force_s2_degraded: true, force_decision: 'reply' },
  },
  {
    id: 'wi-disabled',
    name: 'WI Disabled',
    description: 'Disable WI retrieval to isolate non-WI behavior.',
    expected: [
      'WI candidate count should be 0',
      'applied faults should include disable_wi',
    ],
    checks: {
      expect_wi_candidates_max: 0,
      require_applied_faults: ['disable_wi'],
    },
    patch: { enabled: true, disable_wi: true },
  },
  {
    id: 'slow-2s',
    name: 'Slow 2s',
    description: 'Inject fixed 2s latency on each run.',
    expected: [
      'run duration should increase by about 2000ms',
      'applied faults should include extra_latency_ms:2000',
    ],
    checks: {
      require_applied_faults: ['extra_latency_ms:2000'],
    },
    patch: { enabled: true, extra_latency_ms: 2000 },
  },
  {
    id: 'force-hesitate',
    name: 'Force Hesitate',
    description: 'Override decision as hesitate.',
    expected: [
      'decision should be hesitate',
      'applied faults should include force_decision:hesitate',
    ],
    checks: {
      expect_decision: 'hesitate',
      require_applied_faults: ['force_decision:hesitate'],
    },
    patch: { enabled: true, force_decision: 'hesitate' },
  },
  {
    id: 'canned-reply',
    name: 'Canned Reply',
    description: 'Force reply decision and fixed output text.',
    expected: [
      'decision should be reply',
      'reply should equal canned text',
      'applied faults should include force_reply_text',
    ],
    checks: {
      expect_decision: 'reply',
      expect_reply_equals: '[FaultPreset] forced canned reply',
      require_applied_faults: ['force_reply_text'],
    },
    patch: {
      enabled: true,
      force_decision: 'reply',
      force_reply_text: '[FaultPreset] forced canned reply',
    },
  },
];

function getFaultPreset(id: string): FaultPreset | null {
  return FAULT_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function debugRoutes(engine: AlanEngine) {
  const app = new Hono();

  app.get('/debug/emotion', (c) => {
    const snapshot = engine.emotionStore.read(engine.config.workspace_path);
    if (!snapshot) {
      return c.json({ error: 'no emotion state found' }, 404);
    }
    return c.json(snapshot);
  });

  app.get('/debug/impulse', (c) => {
    const impulsePath = path.join(engine.config.workspace_path, 'IMPULSE.md');
    try {
      const content = fs.readFileSync(impulsePath, 'utf-8');
      return c.json({ raw: content });
    } catch {
      return c.json({ error: 'no IMPULSE.md found' }, 404);
    }
  });

  app.get('/debug/wi', (c) => {
    const entries = engine.wiStore.getAllEntries();
    return c.json({ activated: entries, total: entries.length });
  });

  app.get('/debug/metrics', (c) => {
    const last = parseInt(c.req.query('last') ?? '10', 10);
    const metrics = engine.metricsWriter.getRecent(last);
    return c.json({ metrics, count: metrics.length });
  });

  app.get('/debug/traces', (c) => {
    const last = parseInt(c.req.query('last') ?? '20', 10);
    const traces = engine.traceWriter.getRecent(last);
    return c.json({ traces, count: traces.length });
  });

  app.get('/debug/traces/:id', (c) => {
    const traceId = c.req.param('id');
    const trace = engine.traceWriter.getById(traceId);
    if (!trace) {
      return c.json({ error: 'trace not found' }, 404);
    }
    return c.json(trace);
  });

  app.post('/debug/wi/explain', async (c) => {
    const body = await c.req.json<{
      content?: string;
      timestamp?: string;
      top_k?: number;
      include_disabled?: boolean;
    }>().catch(() => null);

    const content = body?.content?.trim() ?? '';
    if (!content) {
      return c.json({ error: 'content is required' }, 400);
    }

    const topKRaw = body?.top_k ?? 20;
    const topK = Number.isFinite(topKRaw)
      ? Math.max(1, Math.min(50, Math.trunc(topKRaw)))
      : 20;
    const includeDisabled = body?.include_disabled === true;

    const timestamp = body?.timestamp ?? new Date().toISOString();
    const now = new Date(timestamp);
    if (Number.isNaN(now.getTime())) {
      return c.json({ error: 'timestamp must be a valid ISO8601 datetime' }, 400);
    }

    const emotionSnapshot = engine.emotionStore.read(engine.config.workspace_path);
    const emotionCurrent = emotionSnapshot?.current ?? makeEmotionState(0.5);

    const allWI = engine.wiStore
      .getAllEntries()
      .filter((entry) => includeDisabled || entry.enabled !== false);

    const embeddingConfig = {
      baseUrl: engine.config.embedding_url,
      apiKey: engine.config.embedding_api_key,
      model: engine.config.embedding_model,
    };
    const queryEmbedding = await getEmbedding(content, embeddingConfig);

    const candidates = preFilter(
      content,
      queryEmbedding,
      allWI,
      engine.config.wi_weights,
    );
    const textScores = scanEntries(content, candidates);
    const semanticScores = queryEmbedding
      ? scoreEntries(queryEmbedding, candidates)
      : new Map<string, number>();
    const stateScores = evaluateState(candidates, emotionCurrent);
    const temporalScores = evaluateTemporal(candidates, now);

    const combinedScores = new Map<string, number>();
    for (const entry of candidates) {
      const scores: SignalScores = {
        text: textScores.get(entry.id) ?? 0,
        semantic: semanticScores.get(entry.id) ?? 0,
        state: stateScores.get(entry.id) ?? 0,
        temporal: temporalScores.get(entry.id) ?? 0,
      };
      combinedScores.set(entry.id, combineSignals(scores, engine.config.wi_weights));
    }

    const activated = activateEntries(
      candidates,
      combinedScores,
      engine.config.wi_activation_threshold,
    );
    const activatedIds = new Set(activated.map((entry) => entry.id));

    const explainedCandidates = candidates
      .map((entry) => {
        const text = textScores.get(entry.id) ?? 0;
        const semantic = semanticScores.get(entry.id) ?? 0;
        const state = stateScores.get(entry.id) ?? 0;
        const temporal = temporalScores.get(entry.id) ?? 0;
        const combined = combinedScores.get(entry.id) ?? 0;
        const activatedNow = activatedIds.has(entry.id);

        const reasons: string[] = [];
        if (text > 0) reasons.push('text_scanner_matched');
        if (text === 0) reasons.push('text_scanner_not_matched');
        if (!queryEmbedding) reasons.push('semantic_unavailable_query_embedding_missing');
        if (queryEmbedding && semantic > 0) reasons.push('semantic_similar');
        if (queryEmbedding && semantic === 0) reasons.push('semantic_no_similarity_or_entry_embedding_pending');
        if (entry.state_conditions && state > 0) reasons.push('state_conditions_partially_or_fully_matched');
        if (entry.state_conditions && state === 0) reasons.push('state_conditions_not_matched');
        if (entry.temporal_conditions && temporal > 0) reasons.push('temporal_conditions_matched');
        if (entry.temporal_conditions && temporal === 0) reasons.push('temporal_conditions_not_matched');
        if (combined >= engine.config.wi_activation_threshold) reasons.push('combined_score_passed_threshold');
        if (combined < engine.config.wi_activation_threshold) reasons.push('combined_score_below_threshold');
        if (activatedNow) reasons.push('activated');
        if (!activatedNow) reasons.push('not_activated');
        if (entry.probability !== undefined && entry.probability < 1) {
          reasons.push(`probability_gate_enabled_${entry.probability}`);
        }

        return {
          id: entry.id,
          keys: entry.keys,
          secondary_keys: entry.secondary_keys ?? [],
          group: entry.group ?? null,
          enabled: entry.enabled !== false,
          constant: entry.constant ?? false,
          probability: entry.probability ?? 1,
          has_embedding: !!entry.embedding && entry.embedding !== 'pending',
          text,
          semantic,
          state,
          temporal,
          combined,
          above_threshold: combined >= engine.config.wi_activation_threshold,
          activated: activatedNow,
          reasons,
        };
      })
      .sort((a, b) => b.combined - a.combined)
      .slice(0, topK);

    return c.json({
      event: {
        content,
        timestamp,
      },
      embedding: {
        available: queryEmbedding !== null,
        dimension: queryEmbedding?.length ?? null,
      },
      threshold: engine.config.wi_activation_threshold,
      weights: engine.config.wi_weights,
      total_entries: allWI.length,
      candidate_count: candidates.length,
      activated_count: activated.length,
      activated_ids: activated.map((entry) => entry.id),
      candidates: explainedCandidates,
    });
  });

  if (engine.config.debug_mode === true) {
    app.get('/debug/faults', (c) => {
      return c.json(engine.faultStore.get());
    });

    app.post('/debug/faults', async (c) => {
      const body = await c.req.json<{
        reset?: boolean;
        enabled?: boolean;
        force_s1_degraded?: boolean;
        force_s2_degraded?: boolean;
        disable_wi?: boolean;
        extra_latency_ms?: number;
        force_decision?: 'reply' | 'hesitate' | 'suppress' | null;
        force_reply_text?: string | null;
      }>().catch(() => null);

      if (!body) {
        return c.json({ error: 'invalid JSON body' }, 400);
      }

      const current = body.reset
        ? engine.faultStore.reset()
        : engine.faultStore.set({
            enabled: body.enabled,
            force_s1_degraded: body.force_s1_degraded,
            force_s2_degraded: body.force_s2_degraded,
            disable_wi: body.disable_wi,
            extra_latency_ms: body.extra_latency_ms,
            force_decision: body.force_decision,
            force_reply_text: body.force_reply_text,
          });

      return c.json({
        status: 'ok',
        debug_mode: true,
        faults: current,
      });
    });

    app.get('/debug/faults/presets', (c) => {
      return c.json({
        presets: FAULT_PRESETS.map((preset) => ({
          id: preset.id,
          name: preset.name,
          description: preset.description,
          expected: preset.expected,
          checks: preset.checks,
          patch: preset.patch,
        })),
      });
    });

    app.post('/debug/faults/presets/:id', (c) => {
      const presetId = c.req.param('id');
      const preset = getFaultPreset(presetId);
      if (!preset) {
        return c.json({ error: `unknown preset: ${presetId}` }, 404);
      }

      const next = preset.id === 'normal'
        ? engine.faultStore.reset()
        : engine.faultStore.set({
            ...engine.faultStore.reset(),
            ...preset.patch,
          });

      return c.json({
        status: 'ok',
        debug_mode: true,
        preset: {
          id: preset.id,
          name: preset.name,
          description: preset.description,
          expected: preset.expected,
          checks: preset.checks,
        },
        faults: next,
      });
    });

    app.get('/debug/export', (c) => {
      const wsPath = engine.config.workspace_path;
      const metricsLast = asInt(c.req.query('metrics_last'), 50, 1, 500);
      const tracesLast = asInt(c.req.query('traces_last'), 50, 1, 500);
      const sessionsLimit = asInt(c.req.query('sessions_limit'), 20, 1, 200);
      const messagesLimit = asInt(c.req.query('messages_limit'), 200, 1, 2000);
      const goalAuditLimit = asInt(c.req.query('goal_audit_limit'), 20, 1, 200);
      const goalUserIdRaw = c.req.query('goal_user_id')?.trim();
      const goalUserId = goalUserIdRaw && goalUserIdRaw.length > 0
        ? goalUserIdRaw
        : 'default';
      const goalAuditReasonRaw = c.req.query('goal_audit_reason')?.trim();
      if (goalAuditReasonRaw && !isGoalAuditReason(goalAuditReasonRaw)) {
        return c.json({ error: 'goal_audit_reason is invalid' }, 400);
      }
      const goalAuditReason = goalAuditReasonRaw && isGoalAuditReason(goalAuditReasonRaw)
        ? goalAuditReasonRaw
        : undefined;
      const goalState = engine.getGoalState(goalUserId);
      const goalAudit = engine.getGoalAudit(goalUserId, {
        limit: goalAuditLimit,
        reason: goalAuditReason,
      });

      const cardManifestPath = path.join(wsPath, 'internal', 'cards', 'manifest.json');
      const worldbookManifestPath = path.join(wsPath, 'internal', 'worldbooks', 'manifest.json');
      const presetManifestPath = path.join(wsPath, 'internal', 'presets', 'manifest.json');
      const modelsPath = path.join(wsPath, 'internal', 'models.json');
      const impulsePath = path.join(wsPath, 'IMPULSE.md');

      const bundle = {
        generated_at: new Date().toISOString(),
        agent_id: engine.config.agent_id,
        debug_mode: engine.config.debug_mode === true,
        fault_injection: engine.faultStore.get(),
        config: {
          workspace_path: engine.config.workspace_path,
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
          user_id: goalUserId,
          active: goalState.active,
          mission: goalState.mission,
          progress: goalState.progress,
          last_audit: goalState.last_audit ?? null,
          audit: goalAudit,
          audit_count: goalAudit.length,
        },
        state: {
          emotion: engine.emotionStore.read(wsPath),
          impulse: readTextOrNull(impulsePath),
          wi_total: engine.wiStore.getAllEntries().length,
        },
        manifests: {
          cards: readJsonOrNull(cardManifestPath),
          worldbooks: readJsonOrNull(worldbookManifestPath),
          presets: readJsonOrNull(presetManifestPath),
          models: readJsonOrNull(modelsPath),
        },
        sessions: engine.chatHistory.listSessions(sessionsLimit),
        chat_messages: engine.chatHistory.getRecentAll(messagesLimit),
        metrics: engine.metricsWriter.getRecent(metricsLast),
        traces: engine.traceWriter.getRecent(tracesLast),
      };

      return c.json(bundle);
    });
  } else {
    app.get('/debug/faults', (c) => c.json({ error: 'debug mode disabled' }, 404));
    app.post('/debug/faults', (c) => c.json({ error: 'debug mode disabled' }, 404));
    app.get('/debug/faults/presets', (c) => c.json({ error: 'debug mode disabled' }, 404));
    app.post('/debug/faults/presets/:id', (c) => c.json({ error: 'debug mode disabled' }, 404));
    app.get('/debug/export', (c) => c.json({ error: 'debug mode disabled' }, 404));
  }


  app.get('/debug/control-plane/runtime', async (c) => {
    const userId = c.req.query('user_id')?.trim();
    const sessionId = c.req.query('session_id')?.trim();
    const domainProfile = c.req.query('domain_profile')?.trim();
    if (!userId || !sessionId || !domainProfile) {
      return c.json({ error: 'user_id, session_id, and domain_profile are required' }, 400);
    }

    const bootstrap = await engine.getBehaviorRuntimeControlPlaneDebug({
      user_id: userId,
      session_id: sessionId,
      domain_profile: domainProfile as Parameters<typeof engine.getBehaviorRuntimeControlPlaneDebug>[0]['domain_profile'],
    });

    return c.json({
      path_kind: 'runtime',
      request: {
        user_id: userId,
        session_id: sessionId,
        domain_profile: domainProfile,
      },
      bootstrap,
    });
  });

  app.get('/debug/control-plane/public-profile', async (_c) => {
    const bootstrap = await engine.getPublicProfileControlPlaneDebug();

    return _c.json({
      path_kind: 'public_profile',
      request: {
        package_class: engine.config.public_profile_package_class ?? 'standard_character',
        domain_profile: engine.config.public_profile_domain_profile ?? 'companion_safe',
      },
      bootstrap,
    });
  });


  app.get('/debug/control-plane/compare', async (c) => {
    const userId = c.req.query('user_id')?.trim();
    const sessionId = c.req.query('session_id')?.trim();
    const domainProfile = c.req.query('domain_profile')?.trim();
    if (!userId || !sessionId || !domainProfile) {
      return c.json({ error: 'user_id, session_id, and domain_profile are required' }, 400);
    }

    const runtime = await engine.getBehaviorRuntimeControlPlaneDebug({
      user_id: userId,
      session_id: sessionId,
      domain_profile: domainProfile as Parameters<typeof engine.getBehaviorRuntimeControlPlaneDebug>[0]['domain_profile'],
    });
    const publicProfile = await engine.getPublicProfileControlPlaneDebug();

    return c.json({
      path_kind: 'compare',
      runtime,
      public_profile: publicProfile,
      comparison: compareControlPlaneDebugSummaries({
        runtime,
        public_profile: publicProfile,
      }),
    });
  });

  app.get('/debug/clock', (c) => {
    return c.json({
      now: new Date().toISOString(),
      uptime_s: Math.floor(process.uptime()),
      agent_id: engine.config.agent_id,
    });
  });

  // Aggregated state snapshot — emotion + impulse + wi + card + preset + session
  app.get('/debug/state', (c) => {
    const wsPath = engine.config.workspace_path;

    // Emotion
    const emotion = engine.emotionStore.read(wsPath);

    // Impulse
    let impulse: string | null = null;
    const impulsePath = path.join(wsPath, 'IMPULSE.md');
    try { impulse = fs.readFileSync(impulsePath, 'utf-8'); } catch { /* missing */ }

    // WI count
    const wiEntries = engine.wiStore.getAllEntries();

    // Card data
    let cardData: unknown = null;
    const cardDataPath = path.join(wsPath, 'internal', 'card-data.json');
    try { cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')); } catch { /* missing */ }

    // Active preset
    let preset: unknown = null;
    const presetPath = path.join(wsPath, 'internal', 'preset.json');
    try { preset = JSON.parse(fs.readFileSync(presetPath, 'utf-8')); } catch { /* missing */ }

    // Current session
    const sessions = engine.chatHistory.listSessions(1);

    // Active models
    let modelRegistry: unknown = null;
    const modelsPath = path.join(wsPath, 'internal', 'models.json');
    try { modelRegistry = JSON.parse(fs.readFileSync(modelsPath, 'utf-8')); } catch { /* missing */ }

    return c.json({
      emotion,
      impulse,
      wi: { total: wiEntries.length },
      card: cardData,
      preset,
      session: sessions[0] ?? null,
      models: {
        s1: { base_url: engine.config.system1_base_url, model: engine.config.system1_model },
        s2: { base_url: engine.config.system2_base_url, model: engine.config.system2_model },
        registry: modelRegistry,
      },
      agent_id: engine.config.agent_id,
      uptime_s: Math.floor(process.uptime()),
    });
  });

  return app;
}
