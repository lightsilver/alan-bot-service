/**
 * Clawti Routes — API endpoints for clawti frontend integration.
 *
 * POST /clawti/chat        — Run pipeline for a user×character pair, return result.
 * POST /clawti/chat/stream — Run pipeline with SSE streaming.
 * GET  /clawti/health      — Health check for clawti mode.
 *
 * Auth: x-service-key header must match CLAWTI_SERVICE_KEY env var.
 */

import { Hono } from 'hono';
import { stream } from 'hono/streaming';
import type { ClawtiEngine } from '../../storage/pg/clawti-engine.js';

export function clawtiRoutes(clawtiEngine: ClawtiEngine) {
  const app = new Hono();
  const serviceKey = process.env.CLAWTI_SERVICE_KEY ?? '';

  // Auth middleware
  app.use('/clawti/*', async (c, next) => {
    if (!serviceKey) {
      return c.json({ error: 'CLAWTI_SERVICE_KEY not configured' }, 500);
    }
    const provided = c.req.header('x-service-key') ?? '';
    if (provided !== serviceKey) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });

  // Health check
  app.get('/clawti/health', (c) => {
    return c.json({ status: 'ok', mode: 'clawti-pg' });
  });

  // Run pipeline — accepts message, returns pipeline result
  app.post('/clawti/chat', async (c) => {
    const body = await c.req.json<{
      workspace_key: string;
      message: string;
      timestamp?: string;
      user_id?: string;
      character_id?: string;
    }>();

    if (!body.workspace_key || !body.message) {
      return c.json({ error: 'workspace_key and message are required' }, 400);
    }

    try {
      const result = await clawtiEngine.run(body.workspace_key, {
        trigger: 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
      });

      return c.json({
        reply: result.reply ?? '',
        decision: result.decision,
        emotion: result.emotion,
        impulse: result.impulse,
      });
    } catch (err) {
      console.error('[clawti] pipeline error:', err);
      return c.json({ error: 'Pipeline execution failed' }, 500);
    }
  });

  // Stream pipeline — SSE endpoint for streaming S2 output
  app.post('/clawti/chat/stream', async (c) => {
    const body = await c.req.json<{
      workspace_key: string;
      message: string;
      timestamp?: string;
      user_id?: string;
      character_id?: string;
    }>();

    if (!body.workspace_key || !body.message) {
      return c.json({ error: 'workspace_key and message are required' }, 400);
    }

    // For now, run pipeline and return result as SSE
    // TODO: Integrate with Pipeline's streaming S2 for real-time token output
    try {
      const result = await clawtiEngine.run(body.workspace_key, {
        trigger: 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
      });

      return stream(c, async (s) => {
        // Emit reply tokens (simulated streaming for now)
        const reply = result.reply ?? '';
        if (reply) {
          await s.write(`data: ${JSON.stringify({ type: 'token', content: reply })}\n\n`);
        }

        // Emit metadata
        await s.write(`data: ${JSON.stringify({
          type: 'done',
          decision: result.decision,
        })}\n\n`);
      });
    } catch (err) {
      console.error('[clawti] stream error:', err);
      return c.json({ error: 'Pipeline execution failed' }, 500);
    }
  });

  return app;
}
