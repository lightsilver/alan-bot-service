import { Hono } from 'hono';
import { importCard } from '../../card-import/index.js';
import { callImportLLM } from '../../card-import/import-llm.js';
import type { AlanEngine } from '../engine.js';
import type { TriggerType } from '../../types/actions.js';
import type { CommitmentMemory } from '../../memory/types.js';

export function adminRoutes(engine: AlanEngine) {
  const app = new Hono();

  type SimulateBody = {
    trigger?: TriggerType;
    content?: string;
    timestamp?: string;
    metadata?: Record<string, unknown>;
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

  function resolveUserId(raw: string | undefined): string {
    if (!raw) return 'default';
    const normalized = raw.trim();
    return normalized.length > 0 ? normalized : 'default';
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
        metadata: body.metadata,
      });

      return c.json({
        status: 'ok',
        trace_id: result.trace_id,
        decision: result.decision,
        action_types: result.actions.map((action) => action.type),
        actions: result.actions,
        impulse: result.impulse,
        emotion: result.emotion,
        metrics: result.metrics,
        reply: result.reply ?? null,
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

  app.get('/admin/commitments', (c) => {
    const rawStatus = c.req.query('status');
    const status: CommitmentMemory['status'] | 'all' =
      rawStatus === 'open' || rawStatus === 'done' || rawStatus === 'cancelled'
        ? rawStatus
        : 'all';
    const limitRaw = Number(c.req.query('limit') ?? '50');
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.floor(limitRaw), 1), 200)
      : 50;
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

    const state = engine.setMissionGoals(userId, {
      primary_goal_id: primaryGoalId,
      secondary_goal_id: secondaryGoalId || undefined,
    });

    return c.json({
      status: 'ok',
      user_id: userId,
      ...state,
    });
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

  return app;
}
