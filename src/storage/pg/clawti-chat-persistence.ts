import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { rewriteClawtiSchema } from './clawti-pool.js';

type QueryableClient = Pick<pg.PoolClient, 'query'>;

function rewritePersistenceQuery(text: string): string {
  try {
    return rewriteClawtiSchema(text);
  } catch {
    return text;
  }
}

export interface PersistClawtiChatTurnInput {
  workspaceKey: string;
  userId: string;
  sessionId: string;
  sessionTimeoutHours?: number | null;
  userMessage: string;
  userTimestamp: string;
  assistantMessage?: string | null;
  assistantTimestamp?: string | null;
  assistantModel?: string | null;
  assistantDisplaySegments?: unknown[] | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  creditCost?: number | null;
  traceId?: string | null;
}

export interface PersistClawtiProactiveTurnInput {
  workspaceKey: string;
  userId: string;
  sessionId: string;
  sessionTimeoutHours?: number | null;
  proactiveMessage: string;
  proactiveTimestamp: string;
  proactiveModel?: string | null;
  proactiveDisplaySegments?: unknown[] | null;
  traceId?: string | null;
  metadata?: Record<string, unknown> | null;
}

function buildConversationTitle(message: string): string {
  const normalized = message.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) return 'New chat';
  return normalized.slice(0, 80);
}

function isGuestUserId(userId: string): boolean {
  return userId.startsWith('guest_') && userId.length > 'guest_'.length;
}

function buildGuestUserEmail(userId: string): string {
  return `${userId}@guest.soulvai.local`;
}

function stringifyJsonb(value: unknown): string {
  return JSON.stringify(value ?? null);
}

async function ensureGuestConversationUserExists(
  client: QueryableClient,
  input: {
    userId: string;
    timestamp: string;
  },
): Promise<void> {
  if (!isGuestUserId(input.userId)) {
    return;
  }

  const guestEmail = buildGuestUserEmail(input.userId);
  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti."user" (
       id, name, email, normalized_email, email_verified, image, created_at, updated_at, role, banned, ban_reason, ban_expires, customer_id, age_verified_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (id) DO NOTHING`),
    [
      input.userId,
      'Guest User',
      guestEmail,
      guestEmail,
      false,
      null,
      input.timestamp,
      input.timestamp,
      'guest',
      false,
      null,
      null,
      null,
      null,
    ],
  );
}

function normalizeTimestamp(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

function resolveReusableSessionId(input: {
  requestedSessionId: string;
  latestSessionId: string | null;
  latestActivityAt: string | null;
  userTimestamp: string;
  sessionTimeoutHours?: number | null;
}): string {
  const timeoutHours = input.sessionTimeoutHours ?? null;
  if (!input.latestSessionId || !input.latestActivityAt || !timeoutHours || timeoutHours <= 0) {
    return input.requestedSessionId;
  }
  const latestTime = new Date(input.latestActivityAt).getTime();
  const currentTime = new Date(input.userTimestamp).getTime();
  if (!Number.isFinite(latestTime) || !Number.isFinite(currentTime)) {
    return input.requestedSessionId;
  }
  const timeoutMs = timeoutHours * 3600_000;
  if (currentTime - latestTime < timeoutMs) {
    return input.latestSessionId;
  }
  return input.requestedSessionId;
}

export async function persistClawtiChatTurn(
  client: QueryableClient,
  input: PersistClawtiChatTurnInput,
): Promise<string> {
  const agentResult = await client.query<{ id: string }>(
    rewritePersistenceQuery(`SELECT id::text AS id
       FROM clawti.vibe_agent
      WHERE workspace_key = $1
      LIMIT 1`),
    [input.workspaceKey],
  );
  const agentId = agentResult.rows[0]?.id;
  if (!agentId) {
    throw new Error(`No clawti.vibe_agent found for workspace_key=${input.workspaceKey}`);
  }

  const userTimestamp = input.userTimestamp;
  const assistantTimestamp = input.assistantMessage
    ? (input.assistantTimestamp ?? userTimestamp)
    : null;
  const lastMessageAt = assistantTimestamp ?? userTimestamp;

  await ensureGuestConversationUserExists(client, {
    userId: input.userId,
    timestamp: userTimestamp,
  });

  const latestConversationResult = await client.query<{
    id: string;
    last_message_at: string | Date | null;
    updated_at: string | Date | null;
  }>(
    rewritePersistenceQuery(`SELECT id::text AS id, last_message_at, updated_at
       FROM clawti.vibe_conversation
      WHERE agent_id = $1 AND user_id = $2 AND status = 'active'
      ORDER BY COALESCE(last_message_at, updated_at) DESC NULLS LAST, updated_at DESC
      LIMIT 1`),
    [agentId, input.userId],
  );
  const latestConversation = latestConversationResult.rows[0] ?? null;
  const resolvedSessionId = resolveReusableSessionId({
    requestedSessionId: input.sessionId,
    latestSessionId: latestConversation?.id ?? null,
    latestActivityAt: normalizeTimestamp(
      latestConversation?.last_message_at ?? latestConversation?.updated_at ?? null,
    ),
    userTimestamp,
    sessionTimeoutHours: input.sessionTimeoutHours,
  });

  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti.vibe_conversation (
       id, user_id, agent_id, title, last_message_at, status, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, 'active', $6, $7)
     ON CONFLICT (id) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           agent_id = EXCLUDED.agent_id,
           title = COALESCE(clawti.vibe_conversation.title, EXCLUDED.title),
           last_message_at = EXCLUDED.last_message_at,
           status = 'active',
           updated_at = EXCLUDED.updated_at`),
    [
      resolvedSessionId,
      input.userId,
      agentId,
      buildConversationTitle(input.userMessage),
      lastMessageAt,
      userTimestamp,
      lastMessageAt,
    ],
  );

  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti.vibe_message (
       id, conversation_id, role, content, model, input_tokens, output_tokens, credit_cost, alan_message_id, created_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`),
    [
      randomUUID(),
      resolvedSessionId,
      'user',
      input.userMessage,
      null,
      null,
      null,
      null,
      null,
      userTimestamp,
    ],
  );

  if (!input.assistantMessage) return resolvedSessionId;

  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti.vibe_message (
       id, conversation_id, role, content, display_segments, model, input_tokens, output_tokens, credit_cost, alan_message_id, created_at
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)`),
    [
      randomUUID(),
      resolvedSessionId,
      'assistant',
      input.assistantMessage,
      stringifyJsonb(input.assistantDisplaySegments),
      input.assistantModel ?? null,
      input.inputTokens ?? null,
      input.outputTokens ?? null,
      input.creditCost ?? null,
      input.traceId ?? null,
      assistantTimestamp,
    ],
  );

  return resolvedSessionId;
}

export async function persistClawtiProactiveTurn(
  client: QueryableClient,
  input: PersistClawtiProactiveTurnInput,
): Promise<string> {
  const agentResult = await client.query<{ id: string }>(
    rewritePersistenceQuery(`SELECT id::text AS id
       FROM clawti.vibe_agent
      WHERE workspace_key = $1
      LIMIT 1`),
    [input.workspaceKey],
  );
  const agentId = agentResult.rows[0]?.id;
  if (!agentId) {
    throw new Error(`No clawti.vibe_agent found for workspace_key=${input.workspaceKey}`);
  }

  await ensureGuestConversationUserExists(client, {
    userId: input.userId,
    timestamp: input.proactiveTimestamp,
  });

  const latestConversationResult = await client.query<{
    id: string;
    last_message_at: string | Date | null;
    updated_at: string | Date | null;
  }>(
    rewritePersistenceQuery(`SELECT id::text AS id, last_message_at, updated_at
       FROM clawti.vibe_conversation
      WHERE agent_id = $1 AND user_id = $2 AND status = 'active'
      ORDER BY COALESCE(last_message_at, updated_at) DESC NULLS LAST, updated_at DESC
      LIMIT 1`),
    [agentId, input.userId],
  );
  const latestConversation = latestConversationResult.rows[0] ?? null;
  const resolvedSessionId = resolveReusableSessionId({
    requestedSessionId: input.sessionId,
    latestSessionId: latestConversation?.id ?? null,
    latestActivityAt: normalizeTimestamp(
      latestConversation?.last_message_at ?? latestConversation?.updated_at ?? null,
    ),
    userTimestamp: input.proactiveTimestamp,
    sessionTimeoutHours: input.sessionTimeoutHours,
  });

  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti.vibe_conversation (
       id, user_id, agent_id, title, last_message_at, status, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, 'active', $6, $7)
     ON CONFLICT (id) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           agent_id = EXCLUDED.agent_id,
           title = COALESCE(clawti.vibe_conversation.title, EXCLUDED.title),
           last_message_at = EXCLUDED.last_message_at,
           status = 'active',
           updated_at = EXCLUDED.updated_at`),
    [
      resolvedSessionId,
      input.userId,
      agentId,
      buildConversationTitle(input.proactiveMessage),
      input.proactiveTimestamp,
      input.proactiveTimestamp,
      input.proactiveTimestamp,
    ],
  );

  await client.query(
    rewritePersistenceQuery(`INSERT INTO clawti.vibe_message (
       id, conversation_id, role, content, display_segments, model, input_tokens, output_tokens, credit_cost, alan_message_id, created_at
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)`),
    [
      randomUUID(),
      resolvedSessionId,
      'assistant',
      input.proactiveMessage,
      stringifyJsonb(input.proactiveDisplaySegments),
      input.proactiveModel ?? 'proactive',
      null,
      null,
      null,
      input.traceId ?? null,
      input.proactiveTimestamp,
    ],
  );

  return resolvedSessionId;
}
