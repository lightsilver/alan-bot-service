import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { DomainProfile } from '../../../behavior/state/types.js';
import type { AlanBotEngine } from '../../../storage/pg/alan-bot-engine.js';
import { resolveClawtiWorkspaceDomainProfile } from '../../../storage/pg/clawti-card-data-pg.js';
import { clawtiQueryOne } from '../../../storage/pg/clawti-pool.js';
import { IncrementalSegmentParser } from '../../../action/adapters/incremental-display-segment-parser.js';
import { gateAttachments, type AttachmentInput } from '../../attachments/capability-gate.js';
import { extractProvidedKey } from '../../middleware/service-key-auth.js';
import { MessageInbox } from '../../message-inbox.js';

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

interface PgChatBody {
  workspace_key?: string;
  message: string;
  timestamp?: string;
  user_id: string;
  character_id: string;
  domain_profile?: DomainProfile;
  response_locale?: string;
  response_locale_policy?: string;
  locale_policy?: string;
  explicit_language_override?: string;
  preferred_output_locale?: string;
  metadata?: Record<string, unknown>;
  history_limit?: number;
  attachments?: AttachmentInput[];
}

async function readPgChatBody(
  c: Context,
): Promise<{ body: PgChatBody } | { error: string; status: number }> {
  try {
    return { body: await c.req.json<PgChatBody>() };
  } catch {
    return { error: 'Malformed JSON body', status: 400 };
  }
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

function normalizeDomainProfile(
  value: unknown,
): DomainProfile | undefined | 'invalid' {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (
    normalized === 'companion_safe'
    || normalized === 'therapeutic_support'
    || normalized === 'creator_adult'
  ) {
    return normalized;
  }
  return 'invalid';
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

function splitBufferedReply(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(trimmed);
  const chunkLimit = hasCjk ? 2 : 6;
  const chunks: string[] = [];
  let current = '';

  for (const char of trimmed) {
    current += char;
    const isBoundary = /[，。！？；：,.!?;:\s]/.test(char);
    if (current.length >= chunkLimit || isBoundary) {
      chunks.push(current);
      current = '';
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function buildEventMetadata(
  metadata: unknown,
  responseLanguage: 'zh' | 'en' | 'ja' | undefined,
  responseLocalePolicy: 'follow_user_locale' | 'flexible' | undefined,
  explicitLanguageOverride: string | undefined,
  preferredOutputLocale: string | undefined,
  historyLimit: number | undefined,
): Record<string, unknown> | undefined {
  const base =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? { ...(metadata as Record<string, unknown>) }
      : {};

  if (responseLanguage) {
    base.response_locale = responseLanguage;
  }

  if (responseLocalePolicy) {
    base.response_locale_policy = responseLocalePolicy;
  }

  if (explicitLanguageOverride) {
    base.explicit_language_override = explicitLanguageOverride;
  }

  if (preferredOutputLocale) {
    base.preferred_output_locale = preferredOutputLocale;
  }

  if (typeof historyLimit === 'number' && historyLimit > 0) {
    base.history_limit = Math.max(1, Math.min(200, Math.trunc(historyLimit)));
  }

  return Object.keys(base).length > 0 ? base : undefined;
}

interface WorkspaceKeyCacheEntry {
  workspaceKey: string;
  expiresAt: number;
  source: 'db' | 'body';
}

const workspaceKeyCache = new Map<string, WorkspaceKeyCacheEntry>();
const domainProfileCache = new Map<string, { value: DomainProfile; expiresAt: number }>();
const WORKSPACE_KEY_TTL_MS = Number(process.env.CLAWTI_WORKSPACE_KEY_CACHE_TTL_MS ?? 30 * 60 * 1000);
const DOMAIN_PROFILE_TTL_MS = Number(
  process.env.CLAWTI_DOMAIN_PROFILE_CACHE_TTL_MS ?? 5 * 60 * 1000,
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

async function resolveWorkspaceKey(
  characterId: string,
  userId: string,
  bodyWorkspaceKey: string | undefined,
  logLabel: string,
): Promise<{ workspaceKey: string } | { error: string; status: number }> {
  const cacheKey = `${characterId}:${userId}`;
  const cached = workspaceKeyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (bodyWorkspaceKey && bodyWorkspaceKey !== cached.workspaceKey) {
      return {
        error: `workspace_key mismatch: body=${bodyWorkspaceKey}, canonical=${cached.workspaceKey}`,
        status: 400,
      };
    }
    return { workspaceKey: cached.workspaceKey };
  }

  let row: { workspace_key: string } | null = null;
  try {
    row = await clawtiQueryOne<{ workspace_key: string }>(
      `SELECT workspace_key FROM clawti.vibe_agent
       WHERE id = $1
         AND (
           owner_user_id = $2
           OR (is_public = true AND status = 'active')
         )`,
      [characterId, userId],
    );
  } catch (err) {
    if (cached) {
      console.warn(
        `[${logLabel}] workspace lookup failed for ${cacheKey}, using stale cache: ${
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

  if (bodyWorkspaceKey) {
    if (!isSafeWorkspaceKey(bodyWorkspaceKey)) {
      return { error: 'workspace_key contains unsafe characters', status: 400 };
    }
    if (bodyWorkspaceKey !== row.workspace_key) {
      return {
        error: `workspace_key mismatch: body=${bodyWorkspaceKey}, canonical=${row.workspace_key}`,
        status: 400,
      };
    }
  }

  cacheWorkspaceKey(cacheKey, row.workspace_key, WORKSPACE_KEY_TTL_MS, 'db');
  return { workspaceKey: row.workspace_key };
}

function resolveServiceKey(candidates: string[]): string {
  for (const name of candidates) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return '';
}

async function resolveDomainProfileForWorkspace(
  workspaceKey: string,
  explicitDomainProfile: DomainProfile | undefined,
): Promise<DomainProfile> {
  if (explicitDomainProfile) return explicitDomainProfile;

  const cached = domainProfileCache.get(workspaceKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const resolved = await resolveClawtiWorkspaceDomainProfile(workspaceKey);
  const effective = resolved ?? 'companion_safe';
  domainProfileCache.set(workspaceKey, {
    value: effective,
    expiresAt: Date.now() + Math.max(1_000, DOMAIN_PROFILE_TTL_MS),
  });
  return effective;
}

export function createPgChatRoutes(input: {
  engine: AlanBotEngine;
  prefix: '/ss' | '/clawti' | '/soulvai2' | '/soulvai';
  mode: string;
  logLabel: string;
  serviceKeyEnvNames: string[];
  mergeWindowEnvName: string;
  mergeLanguageEnvName: string;
  messageIdPrefix: string;
  deprecatedHeader?: string;
}) {
  const app = new Hono();
  const serviceKey = resolveServiceKey(input.serviceKeyEnvNames);
  const inboxes = new Map<string, MessageInbox>();
  const rawMergeWindowMs = Number(process.env[input.mergeWindowEnvName] ?? '2000');
  const mergeWindowMs = Number.isFinite(rawMergeWindowMs) && rawMergeWindowMs >= 0
    ? rawMergeWindowMs
    : 2000;
  const mergeLanguage =
    process.env[input.mergeLanguageEnvName] === 'en'
      ? 'en'
      : process.env[input.mergeLanguageEnvName] === 'ja'
        ? 'ja'
        : 'zh';

  const generateId = (): string =>
    input.messageIdPrefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const getInbox = (
    workspaceKey: string,
    userId: string,
    characterId: string,
    domainProfile: DomainProfile,
  ): MessageInbox => {
    const key = `${workspaceKey}:${userId}:${characterId}:${domainProfile}`;
    const existing = inboxes.get(key);
    if (existing) return existing;

    const inbox = new MessageInbox(
      (event, hooks) => input.engine.run(
        workspaceKey,
        event,
        {
          userId,
          characterId,
          domainProfile,
        },
        hooks,
      ),
      {
        mergeWindowMs,
        language: mergeLanguage,
      },
    );
    inboxes.set(key, inbox);
    return inbox;
  };

  app.get(`${input.prefix}/health`, (c) => {
    if (input.deprecatedHeader) {
      c.header('X-Deprecated', input.deprecatedHeader);
    }
    return c.json({ status: 'ok', mode: input.mode });
  });

  if (input.deprecatedHeader) {
    app.use(`${input.prefix}/*`, async (c, next) => {
      c.header('X-Deprecated', input.deprecatedHeader);
      await next();
    });
  }

  const authorize = async (provided: string) => {
    if (!serviceKey) return { error: 'Service key not configured', status: 500 };
    if (!provided || !safeCompare(provided, serviceKey)) {
      return { error: 'Unauthorized', status: 401 };
    }
    return null;
  };

  app.use(`${input.prefix}/chat`, async (c, next) => {
    const failure = await authorize(
      extractProvidedKey(c.req.header('x-service-key'), c.req.header('authorization')),
    );
    if (failure) return c.json({ error: failure.error }, failure.status as any);
    await next();
  });
  app.use(`${input.prefix}/chat/*`, async (c, next) => {
    const failure = await authorize(
      extractProvidedKey(c.req.header('x-service-key'), c.req.header('authorization')),
    );
    if (failure) return c.json({ error: failure.error }, failure.status as any);
    await next();
  });

  app.post(`${input.prefix}/chat`, async (c) => {
    const parsed = await readPgChatBody(c);
    if ('error' in parsed) {
      return c.json({ error: parsed.error }, parsed.status as any);
    }
    const { body } = parsed;
    const attachmentGate = gateAttachments({
      attachments: body.attachments,
      supportedModalities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({ error: attachmentGate.error?.message }, attachmentGate.status as any);
    }
    const responseLanguage = normalizeResponseLocale(body.response_locale);
    const eventMetadata = buildEventMetadata(
      body.metadata,
      responseLanguage,
      normalizeResponseLocalePolicy(body.response_locale_policy ?? body.locale_policy),
      normalizePreferredOutputLocale(body.explicit_language_override),
      normalizePreferredOutputLocale(body.preferred_output_locale),
      body.history_limit,
    );
    const domainProfile = normalizeDomainProfile(body.domain_profile);

    if (!body.message || typeof body.message !== 'string'
      || !body.character_id || typeof body.character_id !== 'string'
      || !body.user_id || typeof body.user_id !== 'string') {
      return c.json({ error: 'message, character_id, and user_id are required (strings)' }, 400);
    }
    if (body.message.length > 4000) {
      return c.json({ error: 'message exceeds 4000 characters' }, 400);
    }
    if (domainProfile === 'invalid') {
      return c.json(
        { error: 'domain_profile must be one of companion_safe, therapeutic_support, creator_adult' },
        400,
      );
    }

    const resolved = await resolveWorkspaceKey(
      body.character_id,
      body.user_id,
      body.workspace_key,
      input.logLabel,
    );
    if ('error' in resolved) {
      return c.json({ error: resolved.error }, resolved.status as any);
    }

    try {
      const effectiveDomainProfile = await resolveDomainProfileForWorkspace(
        resolved.workspaceKey,
        domainProfile,
      );
      const inbox = getInbox(
        resolved.workspaceKey,
        body.user_id,
        body.character_id,
        effectiveDomainProfile,
      );
      const result = await inbox.submit({
        trigger: 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: eventMetadata,
      });

      const displaySegments = result.display_segments ?? [];

      return c.json({
        reply: result.reply ?? '',
        trace_id: result.trace_id ?? null,
        decision: result.decision,
        effective_domain_profile: effectiveDomainProfile,
        emotion: result.emotion,
        impulse: result.impulse,
        merged_messages: result.merged_messages ?? 1,
        segments: result.segments ?? null,
        display_segments: displaySegments.length > 0 ? displaySegments : null,
        delivery_mode: result.delivery_mode ?? null,
        kernel_entry: result.kernel_entry ?? null,
        public_life_bridge: result.public_life_bridge ?? null,
        side_effects: {
          public_life_bridge_allowed:
            result.kernel_entry?.capabilities?.public_life_side_effects_allowed === true,
          public_life_bridge_executed: result.public_life_bridge != null,
        },
        metrics: result.metrics,
        planner_audit: result.planner_audit ?? null,
      });
    } catch (err) {
      console.error(`[${input.logLabel}] pipeline error:`, err);
      return c.json({ error: 'Pipeline execution failed' }, 500);
    }
  });

  app.post(`${input.prefix}/chat/stream`, async (c) => {
    const reqStart = Date.now();
    const parsed = await readPgChatBody(c);
    if ('error' in parsed) {
      return c.json({ error: parsed.error }, parsed.status as any);
    }
    const { body } = parsed;
    const attachmentGate = gateAttachments({
      attachments: body.attachments,
      supportedModalities: ['text'],
    });
    if (!attachmentGate.ok) {
      return c.json({ error: attachmentGate.error?.message }, attachmentGate.status as any);
    }
    const responseLanguage = normalizeResponseLocale(body.response_locale);
    const eventMetadata = buildEventMetadata(
      body.metadata,
      responseLanguage,
      normalizeResponseLocalePolicy(body.response_locale_policy ?? body.locale_policy),
      normalizePreferredOutputLocale(body.explicit_language_override),
      normalizePreferredOutputLocale(body.preferred_output_locale),
      body.history_limit,
    );
    const domainProfile = normalizeDomainProfile(body.domain_profile);

    if (!body.message || typeof body.message !== 'string'
      || !body.character_id || typeof body.character_id !== 'string'
      || !body.user_id || typeof body.user_id !== 'string') {
      return c.json({ error: 'message, character_id, and user_id are required (strings)' }, 400);
    }
    if (body.message.length > 4000) {
      return c.json({ error: 'message exceeds 4000 characters' }, 400);
    }
    if (domainProfile === 'invalid') {
      return c.json(
        { error: 'domain_profile must be one of companion_safe, therapeutic_support, creator_adult' },
        400,
      );
    }

    const resolved = await resolveWorkspaceKey(
      body.character_id,
      body.user_id,
      body.workspace_key,
      input.logLabel,
    );
    console.info(`[${input.logLabel}] resolveWorkspaceKey: ${Date.now() - reqStart}ms`);
    if ('error' in resolved) {
      return c.json({ error: resolved.error }, resolved.status as any);
    }

    const workspaceKey = resolved.workspaceKey;
    const encoder = new TextEncoder();
    let firstTokenAt: number | null = null;

    return streamSSE(c, async (stream) => {
      // resolveDomainProfileForWorkspace is a PG query — run it while
      // getInbox (which triggers engine preload) also starts.
      const domainProfilePromise = resolveDomainProfileForWorkspace(
        workspaceKey,
        domainProfile,
      );
      const effectiveDomainProfile = await domainProfilePromise;
      const inbox = getInbox(
        workspaceKey,
        body.user_id,
        body.character_id,
        effectiveDomainProfile,
      );

      const contentBlockIndex = 0;
      const segmentParser = new IncrementalSegmentParser();

      await stream.writeSSE({
        event: 'message_start',
        data: JSON.stringify({
          type: 'message_start',
          message: {
            id: generateId(),
            type: 'message',
            role: 'assistant',
            content: [],
            model: input.mode,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        }),
      });

      await stream.writeSSE({
        event: 'content_block_start',
        data: JSON.stringify({
          type: 'content_block_start',
          index: contentBlockIndex,
          content_block: { type: 'text', text: '' },
        }),
      });

      const emitBoundaryEvents = async (
        events: Array<{
          kind: 'segment_start' | 'segment_end';
          segmentIndex: number;
          segmentType: 'narration' | 'dialogue' | 'unknown';
        }>,
      ) => {
        for (const evt of events) {
          await stream.writeSSE({
            event: evt.kind,
            data: JSON.stringify({
              type: evt.kind,
              segment_index: evt.segmentIndex,
              segment_type: evt.segmentType,
            }),
          });
        }
      };

      const splitLeadingSegmentStarts = (
        events: Array<{
          kind: 'segment_start' | 'segment_end';
          segmentIndex: number;
          segmentType: 'narration' | 'dialogue' | 'unknown';
        }>,
      ) => {
        let splitIndex = 0;
        while (
          splitIndex < events.length &&
          events[splitIndex]?.kind === 'segment_start'
        ) {
          splitIndex += 1;
        }
        return {
          beforeDelta: events.slice(0, splitIndex),
          afterDelta: events.slice(splitIndex),
        };
      };

      const result = await inbox.submit({
        trigger: 'user_message',
        content: body.message,
        timestamp: body.timestamp ?? new Date().toISOString(),
        metadata: eventMetadata,
      }, {
        async onSystem2Chunk(chunk) {
          if (chunk.type !== 'text_delta' || !chunk.text) {
            return;
          }
          if (firstTokenAt === null) {
            firstTokenAt = Date.now();
            console.info(
              `[${input.logLabel}] first visible token: ${firstTokenAt - reqStart}ms from request`,
            );
          }
          const boundaryEvents = segmentParser.feed(chunk.text);
          const { beforeDelta, afterDelta } =
            splitLeadingSegmentStarts(boundaryEvents);
          await emitBoundaryEvents(beforeDelta);
          await stream.writeSSE({
            event: 'content_block_delta',
            data: JSON.stringify({
              type: 'content_block_delta',
              index: contentBlockIndex,
              delta: { type: 'text_delta', text: chunk.text },
            }),
          });
          await emitBoundaryEvents(afterDelta);
        },
      });

      if (firstTokenAt === null && result.reply) {
        firstTokenAt = Date.now();
        console.info(
          `[${input.logLabel}] first visible token (buffered): ${firstTokenAt - reqStart}ms from request`,
        );
        for (const chunk of splitBufferedReply(result.reply)) {
          const boundaryEvents = segmentParser.feed(chunk);
          const { beforeDelta, afterDelta } =
            splitLeadingSegmentStarts(boundaryEvents);
          await emitBoundaryEvents(beforeDelta);
          await stream.writeSSE({
            event: 'content_block_delta',
            data: JSON.stringify({
              type: 'content_block_delta',
              index: contentBlockIndex,
              delta: { type: 'text_delta', text: chunk },
            }),
          });
          await emitBoundaryEvents(afterDelta);
          await new Promise((resolve) => setTimeout(resolve, 12));
        }
      }

      // Finalize incremental segment parser and emit remaining boundary events
      const finishEvents = segmentParser.finish();
      await emitBoundaryEvents(finishEvents);

      await stream.writeSSE({
        event: 'content_block_stop',
        data: JSON.stringify({
          type: 'content_block_stop',
          index: contentBlockIndex,
        }),
      });

      await stream.writeSSE({
        event: 'message_delta',
        data: JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: result.metrics?.token_usage?.s2_out ?? 0 },
        }),
      });

      const explicitDisplaySegments = result.display_segments ?? [];
      const fallbackDisplaySegments = segmentParser
        .getSegments()
        .filter((segment) => segment.content.trim().length > 0)
        .map((segment) => ({
          type: segment.type === 'narration' ? 'narration' : 'dialogue',
          content: segment.content,
        }));
      const displaySegments =
        explicitDisplaySegments.length > 0
          ? explicitDisplaySegments
          : fallbackDisplaySegments;
      const segmentSource =
        result.display_segment_source
        ?? (displaySegments.length > 0 ? 'parser_fallback' : null);

      await stream.writeSSE({
        event: 'message_stop',
        data: JSON.stringify({
          type: 'message_stop',
          trace_id: result.trace_id ?? null,
          decision: result.decision,
          effective_domain_profile: effectiveDomainProfile,
          emotion: result.emotion,
          impulse: result.impulse,
          merged_messages: result.merged_messages ?? 1,
          segments: result.segments ?? null,
          display_segments: displaySegments.length > 0 ? displaySegments : null,
          delivery_mode: result.delivery_mode ?? null,
          kernel_entry: result.kernel_entry ?? null,
          public_life_bridge: result.public_life_bridge ?? null,
          side_effects: {
            public_life_bridge_allowed:
              result.kernel_entry?.capabilities?.public_life_side_effects_allowed === true,
            public_life_bridge_executed: result.public_life_bridge != null,
          },
          metrics: result.metrics,
        }),
      });

      if (result.planner_audit) {
        await stream.writeSSE({
          event: 'planner_audit',
          data: JSON.stringify({ type: 'planner_audit', ...result.planner_audit }),
        });
      }

      // Post-completion typed segment snapshot — emit whenever segments exist
      if (displaySegments.length > 0) {
        await stream.writeSSE({
          event: 'segments_complete',
          data: JSON.stringify({
            type: 'segments_complete',
            segment_source: segmentSource,
            display_segments: displaySegments,
          }),
        });
      }

      await stream.write(encoder.encode('event: ping\ndata: {}\n\n'));
    });
  });

  return app;
}
