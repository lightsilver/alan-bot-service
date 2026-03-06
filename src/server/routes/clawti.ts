/**
 * Clawti Routes — temporary rescue bridge for clawti frontend.
 *
 * POST /clawti/chat        — Non-streaming pipeline execution
 * POST /clawti/chat/stream  — SSE in Anthropic format (content_block_delta)
 * GET  /clawti/health       — Health check (no auth)
 *
 * Auth: x-service-key header validated against CLAWTI_SERVICE_KEY (fallback ALAN_SERVICE_KEY).
 * Workspace: canonical workspace_key resolved via character_id + user_id lookup.
 *
 * Sunset plan: Phase 1.5 migrates clawti to /v1/messages, then /clawti/* is removed.
 */

import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ClawtiEngine } from '../../storage/pg/clawti-engine.js';
import { clawtiQueryOne } from '../../storage/pg/clawti-pool.js';
import { MessageInbox } from '../message-inbox.js';

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const MSG_ID_PREFIX = 'msg_clawti_';

function generateId(): string {
  return MSG_ID_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

interface ClawtiChatBody {
  workspace_key?: string;
  message: string;
  timestamp?: string;
  user_id: string;
  character_id: string;
}

interface WorkspaceKeyCacheEntry {
  workspaceKey: string;
  expiresAt: number;
  source: 'db' | 'body';
}

/**
 * In-memory TTL cache for resolveWorkspaceKey.
 * character_id+user_id → workspace_key mapping rarely changes.
 */
const workspaceKeyCache = new Map<string, WorkspaceKeyCacheEntry>();
const workspaceKeyValidationInFlight = new Map<string, Promise<void>>();
const WORKSPACE_KEY_TTL_MS = Number(process.env.CLAWTI_WORKSPACE_KEY_CACHE_TTL_MS ?? 30 * 60 * 1000);
const TRUST_BODY_WORKSPACE_KEY_TTL_MS = Number(
  process.env.CLAWTI_TRUST_BODY_WORKSPACE_KEY_TTL_MS ?? 30 * 60 * 1000,
);

function isSafeWorkspaceKey(value: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(value);
}

function cacheWorkspaceKey(
  cacheKey: string,
  workspaceKey: string,
  ttlMs: number,
  source: WorkspaceKeyCacheEntry['source'],
): WorkspaceKeyCacheEntry {
  const entry: WorkspaceKeyCacheEntry = {
    workspaceKey,
    expiresAt: Date.now() + Math.max(1_000, ttlMs),
    source,
  };
  workspaceKeyCache.set(cacheKey, entry);
  return entry;
}

function validateWorkspaceKeyCacheInBackground(
  cacheKey: string,
  characterId: string,
  userId: string,
  workspaceKey: string,
): void {
  if (workspaceKeyValidationInFlight.has(cacheKey)) return;
  const validation = (async () => {
    try {
      const row = await clawtiQueryOne<{ workspace_key: string }>(
        `SELECT workspace_key FROM clawti.vibe_agent
         WHERE id = $1 AND owner_user_id = $2`,
        [characterId, userId],
      );
      if (!row) {
        console.warn(
          `[clawti] workspace validation miss for ${cacheKey} body=${workspaceKey}`,
        );
        return;
      }
      if (row.workspace_key !== workspaceKey) {
        console.warn(
          `[clawti] workspace validation mismatch for ${cacheKey} body=${workspaceKey} canonical=${row.workspace_key}`,
        );
      }
      cacheWorkspaceKey(cacheKey, row.workspace_key, WORKSPACE_KEY_TTL_MS, 'db');
    } catch (err) {
      console.warn(
        `[clawti] workspace validation skipped for ${cacheKey}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    } finally {
      workspaceKeyValidationInFlight.delete(cacheKey);
    }
  })();
  workspaceKeyValidationInFlight.set(cacheKey, validation);
}

/**
 * Resolve canonical workspace_key from character_id + user_id.
 * Returns workspace_key or null if not found / owner mismatch.
 * Uses in-memory cache and trusts caller-supplied workspace_key on the authenticated
 * internal bridge to avoid remote PG lookups on the hot path.
 */
async function resolveWorkspaceKey(
  characterId: string,
  userId: string,
  bodyWorkspaceKey?: string,
): Promise<{ workspaceKey: string } | { error: string; status: number }> {
  const cacheKey = `${characterId}:${userId}`;
  const cached = workspaceKeyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    // Validate consistency if body workspace_key provided
    if (bodyWorkspaceKey && bodyWorkspaceKey !== cached.workspaceKey) {
      return {
        error: `workspace_key mismatch: body=${bodyWorkspaceKey}, canonical=${cached.workspaceKey}`,
        status: 400,
      };
    }
    return { workspaceKey: cached.workspaceKey };
  }

  if (bodyWorkspaceKey) {
    if (!isSafeWorkspaceKey(bodyWorkspaceKey)) {
      return { error: 'workspace_key contains unsafe characters', status: 400 };
    }
    if (cached && bodyWorkspaceKey !== cached.workspaceKey) {
      return {
        error: `workspace_key mismatch: body=${bodyWorkspaceKey}, canonical=${cached.workspaceKey}`,
        status: 400,
      };
    }
    cacheWorkspaceKey(
      cacheKey,
      bodyWorkspaceKey,
      cached?.source === 'db' ? WORKSPACE_KEY_TTL_MS : TRUST_BODY_WORKSPACE_KEY_TTL_MS,
      cached?.source === 'db' ? 'db' : 'body',
    );
    if (!cached || cached.source !== 'db') {
      validateWorkspaceKeyCacheInBackground(cacheKey, characterId, userId, bodyWorkspaceKey);
    }
    return { workspaceKey: bodyWorkspaceKey };
  }

  let row: { workspace_key: string } | null = null;
  try {
    row = await clawtiQueryOne<{ workspace_key: string }>(
      `SELECT workspace_key FROM clawti.vibe_agent
       WHERE id = $1 AND owner_user_id = $2`,
      [characterId, userId],
    );
  } catch (err) {
    if (cached) {
      console.warn(
        `[clawti] workspace lookup failed for ${cacheKey}, using stale cache: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      cacheWorkspaceKey(cacheKey, cached.workspaceKey, WORKSPACE_KEY_TTL_MS, cached.source);
      return { workspaceKey: cached.workspaceKey };
    }
    throw err;
  }

  if (!row) {
    return { error: 'Agent not found or owner mismatch', status: 404 };
  }

  // Validate body workspace_key consistency if provided
  if (bodyWorkspaceKey && bodyWorkspaceKey !== row.workspace_key) {
    return {
      error: `workspace_key mismatch: body=${bodyWorkspaceKey}, canonical=${row.workspace_key}`,
      status: 400,
    };
  }

  // Cache the result
  cacheWorkspaceKey(cacheKey, row.workspace_key, WORKSPACE_KEY_TTL_MS, 'db');

  return { workspaceKey: row.workspace_key };
}

export function clawtiRoutes(clawtiEngine: ClawtiEngine) {
  const app = new Hono();
  const serviceKey = process.env.CLAWTI_SERVICE_KEY ?? process.env.ALAN_SERVICE_KEY ?? '';
  const inboxes = new Map<string, MessageInbox>();
  const rawMergeWindowMs = Number(process.env.CLAWTI_MERGE_WINDOW_MS ?? '2000');
  const mergeWindowMs = Number.isFinite(rawMergeWindowMs) && rawMergeWindowMs >= 0
    ? rawMergeWindowMs
    : 2000;
  const mergeLanguage =
    process.env.CLAWTI_MERGE_LANGUAGE === 'en'
      ? 'en'
      : process.env.CLAWTI_MERGE_LANGUAGE === 'ja'
        ? 'ja'
        : 'zh';

  const getInbox = (workspaceKey: string, userId: string): MessageInbox => {
    const key = `${workspaceKey}:${userId}`;
    const existing = inboxes.get(key);
    if (existing) return existing;

    const inbox = new MessageInbox(
      (event, hooks) => clawtiEngine.run(workspaceKey, event, userId, hooks),
      {
        mergeWindowMs,
        language: mergeLanguage,
      }
    );
    inboxes.set(key, inbox);
    return inbox;
  };

  // Health check — NO auth, registered BEFORE auth middleware
  app.get('/clawti/health', (c) => {
    return c.json({ status: 'ok', mode: 'clawti-pg' });
  });

  // Auth middleware — applies to /clawti/chat and /clawti/chat/stream
  app.use('/clawti/chat', async (c, next) => {
    if (!serviceKey) {
      return c.json({ error: 'CLAWTI_SERVICE_KEY not configured' }, 500);
    }
    const provided = c.req.header('x-service-key') ?? '';
    if (!provided || !safeCompare(provided, serviceKey)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });
  app.use('/clawti/chat/*', async (c, next) => {
    if (!serviceKey) {
      return c.json({ error: 'CLAWTI_SERVICE_KEY not configured' }, 500);
    }
    const provided = c.req.header('x-service-key') ?? '';
    if (!provided || !safeCompare(provided, serviceKey)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });

  // Non-streaming chat
  app.post('/clawti/chat', async (c) => {
    const body = await c.req.json<ClawtiChatBody>();

    if (!body.message || typeof body.message !== 'string'
      || !body.character_id || typeof body.character_id !== 'string'
      || !body.user_id || typeof body.user_id !== 'string') {
      return c.json({ error: 'message, character_id, and user_id are required (strings)' }, 400);
    }
    if (body.message.length > 4000) {
      return c.json({ error: 'message exceeds 4000 characters' }, 400);
    }

    // Resolve canonical workspace_key
    const resolved = await resolveWorkspaceKey(body.character_id, body.user_id, body.workspace_key);
    if ('error' in resolved) {
      return c.json({ error: resolved.error }, resolved.status as any);
    }
    const { workspaceKey } = resolved;

    try {
      const inbox = getInbox(workspaceKey, body.user_id);
      const result = await inbox.submit({
        trigger: 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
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
        metrics: result.metrics,
      });
    } catch (err) {
      console.error('[clawti] pipeline error:', err);
      return c.json({ error: 'Pipeline execution failed' }, 500);
    }
  });

  // Streaming chat — Anthropic SSE format
  app.post('/clawti/chat/stream', async (c) => {
    const reqStart = Date.now();
    const body = await c.req.json<ClawtiChatBody>();

    if (!body.message || typeof body.message !== 'string'
      || !body.character_id || typeof body.character_id !== 'string'
      || !body.user_id || typeof body.user_id !== 'string') {
      return c.json({ error: 'message, character_id, and user_id are required (strings)' }, 400);
    }
    if (body.message.length > 4000) {
      return c.json({ error: 'message exceeds 4000 characters' }, 400);
    }

    // Resolve canonical workspace_key
    const resolved = await resolveWorkspaceKey(body.character_id, body.user_id, body.workspace_key);
    console.info(`[clawti] resolveWorkspaceKey: ${Date.now() - reqStart}ms`);
    if ('error' in resolved) {
      return c.json({ error: resolved.error }, resolved.status as any);
    }
    const { workspaceKey } = resolved;

    const msgId = generateId();
    const modelName = 'bot-service';

    return streamSSE(c, async (sseStream) => {
      // 1. message_start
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
            // Token usage is finalized after pipeline completion.
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        }),
      });

      // 2. content_block_start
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
      let result: Awaited<ReturnType<ClawtiEngine['run']>> | null = null;
      let firstChunkLogged = false;

      // 3. Run pipeline via MessageInbox and forward real-time S2 deltas while it executes.
      try {
        const inbox = getInbox(workspaceKey, body.user_id);
        result = await inbox.submit(
          {
            trigger: 'user_message',
            content: body.message,
            timestamp: body.timestamp ?? new Date().toISOString(),
          },
          {
            onSystem2Chunk: async (chunk) => {
              if (chunk.type === 'text_delta' && chunk.text) {
                if (!firstChunkLogged) {
                  firstChunkLogged = true;
                  console.info(`[clawti] first visible token: ${Date.now() - reqStart}ms from request`);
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
          }
        );
        outputTokens = result.metrics?.token_usage?.s2_out ?? 0;
      } catch (err) {
        console.error('[clawti] stream pipeline error:', err);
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

      // 4. Fallback for non-reply paths that produced no streamed deltas.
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

      // 5. content_block_stop
      await sseStream.writeSSE({
        event: 'content_block_stop',
        data: JSON.stringify({ type: 'content_block_stop', index: 0 }),
      });

      // 6. message_delta with usage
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
        }),
      });

      // 7. message_stop
      await sseStream.writeSSE({
        event: 'message_stop',
        data: JSON.stringify({ type: 'message_stop' }),
      });
    });
  });

  return app;
}
