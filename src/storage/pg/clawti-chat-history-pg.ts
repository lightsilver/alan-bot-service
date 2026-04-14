/**
 * Clawti ChatHistoryStore — reads from clawti's vibe_message + vibe_conversation tables.
 * Same public API as ChatHistoryPgStoreAsync for Pipeline compatibility.
 *
 * Key difference from soulvai: clawti uses a 3-table join
 * (vibe_agent → vibe_conversation → vibe_message) instead of a flat chat_messages table.
 * Messages are written by clawti's backend chat route, not by this service.
 */

import type { ChatMessage } from './chat-history-pg.js';
import { randomUUID } from 'node:crypto';
import { clawtiQuery } from './clawti-pool.js';

export type { ChatMessage } from './chat-history-pg.js';

function normalizeHistoryContent(content: string): string {
  const photoPattern = /!\[[^\]]*\]\(([^)]+)\)/g;
  if (!photoPattern.test(content)) {
    return content;
  }

  // Extract scene context if embedded as HTML comment
  const sceneMatch = content.match(/<!-- scene: (.+?) -->/);
  const sceneHint = sceneMatch?.[1]?.trim();

  // Strip the URL and scene comment but keep caption + scene as descriptive context.
  const caption = content
    .replace(photoPattern, '')
    .replace(/<!-- scene: .+? -->/g, '')
    .trim();

  const parts = ['[I shared a photo with the user]'];
  if (caption) parts.push(caption);
  if (sceneHint) parts.push(`(In the photo: ${sceneHint})`);
  return parts.join(' ');
}

export class ClawtiChatHistoryPgStoreAsync {
  private cache = new Map<string, ChatMessage[]>();
  private activeWorkspaceKey: string | null = null;
  private latestSessionByWorkspace = new Map<string, string>();
  private forcedSessionByWorkspace = new Map<string, string>();

  /**
   * Pre-load chat history into cache before pipeline run.
   * @param workspaceKey - canonical workspace key (UUID)
   * @param userId - owner user ID for cross-user isolation on vibe_conversation
   * @param limit - max messages to load
   */
  async preload(
    workspaceKey: string,
    userId?: string,
    limit = 50,
    options?: {
      sessionId?: string;
      historySource?: 'product' | 'admin_debug';
    },
  ): Promise<void> {
    this.activeWorkspaceKey = workspaceKey;
    const historySource = options?.historySource ?? 'product';
    const forcedSessionId = options?.sessionId?.trim();
    if (forcedSessionId) {
      this.forcedSessionByWorkspace.set(workspaceKey, forcedSessionId);
    } else {
      this.forcedSessionByWorkspace.delete(workspaceKey);
    }

    if (historySource === 'admin_debug' && forcedSessionId && userId) {
      const rows = await clawtiQuery<{
        id: string;
        role: string;
        content: string;
        created_at: string;
      }>(
        `SELECT m.id, m.role, m.content, m.created_at
         FROM clawti.admin_debug_chat_message m
         JOIN clawti.admin_debug_chat_session s ON s.id = m.session_id
         WHERE s.workspace_key = $1
           AND s.target_user_id = $2
           AND s.id = $3
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT $4`,
        [workspaceKey, userId, forcedSessionId, limit],
      );

      this.latestSessionByWorkspace.set(workspaceKey, forcedSessionId);
      const messages: ChatMessage[] = rows.reverse().map((r, i) => ({
        id: i,
        session_id: forcedSessionId,
        role: r.role,
        content: normalizeHistoryContent(r.content),
        timestamp: r.created_at,
      }));
      this.cache.set(workspaceKey, messages);
      return;
    }

    // Filter by user_id on vibe_conversation to prevent cross-user message leakage
    const userFilter = userId ? 'AND c.user_id = $3' : '';
    const sessionFilter = forcedSessionId ? 'AND c.id = $4' : '';
    const params: unknown[] = forcedSessionId
      ? [workspaceKey, limit, userId, forcedSessionId]
      : userId
        ? [workspaceKey, limit, userId]
        : [workspaceKey, limit];

    const rows = await clawtiQuery<{
      id: string;
      session_id: string;
      role: string;
      content: string;
      created_at: string;
    }>(
      `SELECT m.id, c.id::text AS session_id, m.role, m.content, m.created_at
       FROM clawti.vibe_message m
       JOIN clawti.vibe_conversation c ON c.id = m.conversation_id
       JOIN clawti.vibe_agent a ON a.id = c.agent_id
       WHERE a.workspace_key = $1 AND c.status = 'active' ${userFilter} ${sessionFilter}
       ORDER BY m.created_at DESC,
                CASE WHEN m.role = 'assistant' THEN 0 ELSE 1 END ASC
       LIMIT $2`,
      params,
    );

    // Reverse for chronological order, map to ChatMessage format
    if (rows[0]?.session_id) {
      this.latestSessionByWorkspace.set(workspaceKey, rows[0].session_id);
    } else {
      this.latestSessionByWorkspace.delete(workspaceKey);
    }

    const messages: ChatMessage[] = rows.reverse().map((r, i) => ({
      id: i,
      session_id: r.session_id,
      role: r.role,
      content: normalizeHistoryContent(r.content),
      timestamp: r.created_at,
    }));

    this.cache.set(workspaceKey, messages);
  }

  setCacheDirectly(workspaceKey: string, messages: ChatMessage[]): void {
    this.activeWorkspaceKey = workspaceKey;
    const latestSession = [...messages].reverse().find((message) => message.session_id)?.session_id;
    if (latestSession) {
      this.latestSessionByWorkspace.set(workspaceKey, latestSession);
    } else {
      this.latestSessionByWorkspace.delete(workspaceKey);
    }
    this.cache.set(workspaceKey, messages.map((message) => ({ ...message })));
  }

  getCachedMessages(workspaceKey: string): ChatMessage[] {
    return (this.cache.get(workspaceKey) ?? []).map((message) => ({ ...message }));
  }

  /** No-op — clawti's backend chat route writes messages directly */
  write(
    _sessionId: string,
    _role: string,
    _content: string,
    _metadata?: Record<string, unknown>,
  ): void {
    // Intentional no-op
  }

  getRecent(sessionId: string, limit: number): ChatMessage[] {
    const workspaceKey = this.activeWorkspaceKey;
    if (!workspaceKey) return [];
    const all = this.cache.get(workspaceKey) ?? [];
    return all.filter((message) => message.session_id === sessionId).slice(-limit);
  }

  getOrCreateSession(
    lastInteractionTime: string | null,
    timeoutHours: number,
  ): string {
    const workspaceKey = this.activeWorkspaceKey;
    const latestSession = workspaceKey
      ? this.latestSessionByWorkspace.get(workspaceKey)
      : null;
    const forcedSession = workspaceKey
      ? this.forcedSessionByWorkspace.get(workspaceKey)
      : null;
    if (forcedSession) return forcedSession;
    if (latestSession && lastInteractionTime) {
      const elapsed = Date.now() - new Date(lastInteractionTime).getTime();
      const timeoutMs = timeoutHours * 3600_000;
      if (elapsed < timeoutMs) return latestSession;
    }
    return randomUUID();
  }

  getRecentAll(limit: number): ChatMessage[] {
    for (const msgs of this.cache.values()) {
      return msgs.slice(-limit);
    }
    return [];
  }

  listSessions(
    limit: number,
  ): Array<{ session_id: string; last_message: string; message_count: number }> {
    const workspaceKey = this.activeWorkspaceKey;
    if (!workspaceKey) return [];
    const all = this.cache.get(workspaceKey) ?? [];
    const sessions = new Map<string, { session_id: string; last_message: string; message_count: number }>();
    for (const message of all) {
      const existing = sessions.get(message.session_id);
      if (existing) {
        existing.message_count += 1;
        if (existing.last_message < message.timestamp) {
          existing.last_message = message.timestamp;
        }
        continue;
      }
      sessions.set(message.session_id, {
        session_id: message.session_id,
        last_message: message.timestamp,
        message_count: 1,
      });
    }
    return [...sessions.values()]
      .sort((a, b) => b.last_message.localeCompare(a.last_message))
      .slice(0, limit);
  }

  archive(): number {
    return 0;
  }
}
