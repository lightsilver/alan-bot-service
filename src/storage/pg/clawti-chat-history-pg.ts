/**
 * Clawti ChatHistoryStore — reads from clawti's vibe_message + vibe_conversation tables.
 * Same public API as ChatHistoryPgStoreAsync for Pipeline compatibility.
 *
 * Key difference from soulvai: clawti uses a 3-table join
 * (vibe_agent → vibe_conversation → vibe_message) instead of a flat chat_messages table.
 * Messages are written by clawti's backend chat route, not by this service.
 */

import type { ChatMessage } from './chat-history-pg.js';
import { clawtiQuery } from './clawti-pool.js';

export type { ChatMessage } from './chat-history-pg.js';

export class ClawtiChatHistoryPgStoreAsync {
  private cache = new Map<string, ChatMessage[]>();

  /**
   * Pre-load chat history into cache before pipeline run.
   * @param workspaceKey - canonical workspace key (UUID)
   * @param userId - owner user ID for cross-user isolation on vibe_conversation
   * @param limit - max messages to load
   */
  async preload(workspaceKey: string, userId?: string, limit = 50): Promise<void> {
    // Filter by user_id on vibe_conversation to prevent cross-user message leakage
    const userFilter = userId ? 'AND c.user_id = $3' : '';
    const params: unknown[] = userId
      ? [workspaceKey, limit, userId]
      : [workspaceKey, limit];

    const rows = await clawtiQuery<{
      id: string;
      role: string;
      content: string;
      created_at: string;
    }>(
      `SELECT m.id, m.role, m.content, m.created_at
       FROM clawti.vibe_message m
       JOIN clawti.vibe_conversation c ON c.id = m.conversation_id
       JOIN clawti.vibe_agent a ON a.id = c.agent_id
       WHERE a.workspace_key = $1 AND c.status = 'active' ${userFilter}
       ORDER BY m.created_at DESC
       LIMIT $2`,
      params,
    );

    // Reverse for chronological order, map to ChatMessage format
    const messages: ChatMessage[] = rows.reverse().map((r, i) => ({
      id: i,
      session_id: workspaceKey,
      role: r.role,
      content: r.content,
      timestamp: r.created_at,
    }));

    this.cache.set(workspaceKey, messages);
  }

  setCacheDirectly(workspaceKey: string, messages: ChatMessage[]): void {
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
    const all = this.cache.get(sessionId) ?? [];
    return all.slice(-limit);
  }

  getOrCreateSession(
    _lastInteractionTime: string | null,
    _timeoutHours: number,
  ): string {
    return 'default';
  }

  getRecentAll(limit: number): ChatMessage[] {
    for (const msgs of this.cache.values()) {
      return msgs.slice(-limit);
    }
    return [];
  }

  listSessions(
    _limit: number,
  ): Array<{ session_id: string; last_message: string; message_count: number }> {
    return [];
  }

  archive(): number {
    return 0;
  }
}
