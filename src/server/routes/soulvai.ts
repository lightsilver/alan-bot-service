/**
 * Soulvai Routes — API endpoints for soulvai frontend integration.
 *
 * POST /soulvai/chat   — Run pipeline for a workspace, return enriched JSON payload.
 * GET  /soulvai/health  — Health check for soulvai mode.
 *
 * Auth: x-service-key header must match SOULVAI_SERVICE_KEY env var.
 */

import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { SoulvaiEngine } from '../../storage/pg/soulvai-engine.js';
import { MessageInbox } from '../message-inbox.js';

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const MSG_ID_PREFIX = 'msg_soulvai_';

function generateId(): string {
  return MSG_ID_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function isSafeWorkspaceKey(value: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(value);
}

interface SoulvaiChatBody {
  workspace_key: string;
  message: string;
  timestamp?: string;
  trigger?: string;
  response_locale?: string;
  metadata?: Record<string, unknown>;
}

export function soulvaiRoutes(soulvaiEngine: SoulvaiEngine) {
  const app = new Hono();
  const serviceKey = process.env.SOULVAI_SERVICE_KEY
    ?? process.env.ALAN_SERVICE_KEY
    ?? process.env.CLAWTI_SERVICE_KEY
    ?? '';
  const inboxes = new Map<string, MessageInbox>();
  const rawMergeWindowMs = Number(process.env.SOULVAI_MERGE_WINDOW_MS ?? '2000');
  const mergeWindowMs = Number.isFinite(rawMergeWindowMs) && rawMergeWindowMs >= 0
    ? rawMergeWindowMs
    : 2000;

  const getInbox = (workspaceKey: string): MessageInbox => {
    const existing = inboxes.get(workspaceKey);
    if (existing) return existing;

    const inbox = new MessageInbox(
      (event, hooks) => soulvaiEngine.run(workspaceKey, event, hooks),
      { mergeWindowMs },
    );
    inboxes.set(workspaceKey, inbox);
    return inbox;
  };

  // Health check
  app.get('/soulvai/health', (c) => {
    return c.json({ status: 'ok', mode: 'soulvai-pg' });
  });

  // Auth middleware
  app.use('/soulvai/*', async (c, next) => {
    if (!serviceKey) {
      return c.json({ error: 'SOULVAI_SERVICE_KEY or ALAN_SERVICE_KEY or CLAWTI_SERVICE_KEY not configured' }, 500);
    }
    const provided = c.req.header('x-service-key') ?? '';
    if (!provided || !safeCompare(provided, serviceKey)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });

  // Run pipeline — accepts message, returns pipeline result
  app.post('/soulvai/chat', async (c) => {
    const body = await c.req.json<SoulvaiChatBody>();

    if (!body.workspace_key || !body.message) {
      return c.json({ error: 'workspace_key and message are required' }, 400);
    }
    if (!isSafeWorkspaceKey(body.workspace_key)) {
      return c.json({ error: 'workspace_key contains unsafe characters' }, 400);
    }

    try {
      const inbox = getInbox(body.workspace_key);
      const result = await inbox.submit({
        trigger: (body.trigger as any) ?? 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: body.response_locale
          ? { ...(body.metadata ?? {}), response_locale: body.response_locale }
          : body.metadata,
      });

      return c.json({
        reply: result.reply ?? '',
        trace_id: result.trace_id ?? null,
        decision: result.decision,
        emotion: result.emotion,
        impulse: result.impulse,
        merged_messages: result.merged_messages ?? 1,
        segments: result.segments ?? null,
        delivery_mode: result.delivery_mode ?? null,
        kernel_entry: result.kernel_entry ?? null,
        metrics: result.metrics,
      });
    } catch (err) {
      console.error('[soulvai] pipeline error:', err);
      return c.json({ error: 'Pipeline execution failed' }, 500);
    }
  });

  // Stream pipeline — SSE endpoint for streaming S2 output
  app.post('/soulvai/chat/stream', async (c) => {
    const reqStart = Date.now();
    const body = await c.req.json<SoulvaiChatBody>();

    if (!body.workspace_key || !body.message) {
      return c.json({ error: 'workspace_key and message are required' }, 400);
    }
    if (!isSafeWorkspaceKey(body.workspace_key)) {
      return c.json({ error: 'workspace_key contains unsafe characters' }, 400);
    }

    const msgId = generateId();
    const modelName = 'bot-service';

    return streamSSE(c, async (sseStream) => {
      await sseStream.writeSSE({
        event: 'message_start',
        data: JSON.stringify({
          type: 'message_start',
          message: {
            id: msgId,
            type: 'message',
            role: 'assistant',
            content: [],
            model: modelName,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        }),
      });

      await sseStream.writeSSE({
        event: 'content_block_start',
        data: JSON.stringify({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        }),
      });

      let streamedAny = false;
      let outputTokens = 0;
      let result: Awaited<ReturnType<SoulvaiEngine['run']>> | null = null;
      let firstChunkLogged = false;

      try {
        const inbox = getInbox(body.workspace_key);
        result = await inbox.submit(
          {
            trigger: (body.trigger as any) ?? 'user_message',
            content: body.message,
            timestamp: body.timestamp ?? new Date().toISOString(),
            metadata: body.response_locale
              ? { ...(body.metadata ?? {}), response_locale: body.response_locale }
              : body.metadata,
          },
          {
            onSystem2Chunk: async (chunk) => {
              if (chunk.type === 'text_delta' && chunk.text) {
                if (!firstChunkLogged) {
                  firstChunkLogged = true;
                  console.info(`[soulvai] first visible token: ${Date.now() - reqStart}ms from request`);
                }
                streamedAny = true;
                await sseStream.writeSSE({
                  event: 'content_block_delta',
                  data: JSON.stringify({
                    type: 'content_block_delta',
                    index: 0,
                    delta: { type: 'text_delta', text: chunk.text },
                  }),
                });
              } else if (chunk.type === 'reasoning_delta' && chunk.text) {
                await sseStream.writeSSE({
                  event: 'reasoning_delta',
                  data: JSON.stringify({
                    type: 'reasoning_delta',
                    delta: { type: 'thinking_text_delta', text: chunk.text },
                  }),
                });
              }
            },
          },
        );
        outputTokens = result.metrics?.token_usage?.s2_out ?? 0;
      } catch (err) {
        console.error('[soulvai] stream pipeline error:', err);
        const errText = '[Engine temporarily unavailable. Please try again.]';
        await sseStream.writeSSE({
          event: 'content_block_delta',
          data: JSON.stringify({
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: errText },
          }),
        });
        await sseStream.writeSSE({
          event: 'content_block_stop',
          data: JSON.stringify({ type: 'content_block_stop', index: 0 }),
        });
        await sseStream.writeSSE({
          event: 'message_delta',
          data: JSON.stringify({
            type: 'message_delta',
            delta: { stop_reason: 'end_turn', stop_sequence: null },
            usage: { output_tokens: 0 },
          }),
        });
        await sseStream.writeSSE({
          event: 'message_stop',
          data: JSON.stringify({ type: 'message_stop' }),
        });
        return;
      }

      if (!streamedAny) {
        const replyText = result?.reply ?? '';
        if (replyText) {
          const chars = Array.from(replyText);
          const chunkSize = 20;
          for (let i = 0; i < chars.length; i += chunkSize) {
            const chunk = chars.slice(i, i + chunkSize).join('');
            await sseStream.writeSSE({
              event: 'content_block_delta',
              data: JSON.stringify({
                type: 'content_block_delta',
                index: 0,
                delta: { type: 'text_delta', text: chunk },
              }),
            });
          }
        }
      }

      await sseStream.writeSSE({
        event: 'content_block_stop',
        data: JSON.stringify({ type: 'content_block_stop', index: 0 }),
      });

      await sseStream.writeSSE({
        event: 'message_delta',
        data: JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: outputTokens },
          trace_id: result?.trace_id ?? null,
          merged_messages: result?.merged_messages ?? 1,
          delivery_mode: result?.delivery_mode ?? null,
          segments: result?.segments ?? null,
          kernel_entry: result?.kernel_entry ?? null,
        }),
      });

      await sseStream.writeSSE({
        event: 'message_stop',
        data: JSON.stringify({ type: 'message_stop' }),
      });
    });
  });

  return app;
}
