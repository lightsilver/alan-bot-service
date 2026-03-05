/**
 * PG ChatHistoryStore for clawti — bridges to clawti's `vibe_message` and `vibe_conversation` tables.
 * Same public API as ChatHistoryStore (SQLite-based).
 *
 * Key difference: clawti writes messages from the chat API route,
 * so write() here is a no-op. This store is read-only for the pipeline.
 */

import { query } from './pool.js';

export interface ChatMessage {
  id: number;
  session_id: string;
  role: string;
  content: string;
  timestamp: string;
  metadata?: string;
}

export class ClawtiChatHistoryPgStore {
  /**
   * No-op — clawti's chat route writes messages directly.
   */
  write(
    _sessionId: string,
    _role: string,
    _content: string,
    _metadata?: Record<string, unknown>,
  ): void {
    // Intentional no-op
  }

  /**
   * Get recent messages for a session (workspaceKey = "userId_characterId").
   * Parses workspaceKey to extract userId and characterId.
   */
  getRecent(sessionId: string, limit: number): ChatMessage[] {
    // Synchronous API — must use preloaded cache
    throw new Error('Use ClawtiChatHistoryPgStoreAsync.getRecent() instead');
  }

  /**
   * Returns sessionId as-is — clawti doesn't use session rotation.
   */
  getOrCreateSession(
    _lastInteractionTime: string | null,
    _timeoutHours: number,
  ): string {
    throw new Error('Use ClawtiChatHistoryPgStoreAsync.getOrCreateSession() instead');
  }

  getRecentAll(_limit: number): ChatMessage[] {
    return [];
  }

  listSessions(_limit: number): Array<{ session_id: string; last_message: string; message_count: number }> {
    return [];
  }

  archive(): number {
    return 0;
  }
}

/**
 * Async PG ChatHistoryStore with pre-loading support.
 */
export class ClawtiChatHistoryPgStoreAsync {
  private cache = new Map<string, ChatMessage[]>();

  /** Parse workspaceKey into userId + characterId */
  private parseWorkspaceKey(key: string): { userId: string; characterId: string } | null {
    // Format: "userId_characterId"
    const parts = key.split('_');
    if (parts.length < 2) return null;
    return {
      userId: parts[0],
      characterId: parts[parts.length - 1],
    };
  }

  /** Pre-load chat history into cache before pipeline run */
  async preload(workspaceKey: string, limit = 50): Promise<void> {
    const parsed = this.parseWorkspaceKey(workspaceKey);
    if (!parsed) {
      this.cache.set(workspaceKey, []);
      return;
    }

    // First, get the conversation ID
    const convRow = await query<{ id: string }>(`
      SELECT id FROM clawti.vibe_conversation
      WHERE user_id = $1 AND agent_id = $2
      ORDER BY last_message_at DESC
      LIMIT 1
    `, [parsed.userId, parsed.characterId]);

    if (convRow.length === 0) {
      this.cache.set(workspaceKey, []);
      return;
    }

    const conversationId = convRow[0].id;

    // Load messages from this conversation
    const rows = await query<{
      id: string;
      role: string;
      content: string;
      created_at: string;
    }>(`
      SELECT id, role, content, created_at
      FROM clawti.vibe_message
      WHERE conversation_id = $1
      ORDER BY created_at DESC
      LIMIT $2
    `, [conversationId, limit]);

    // Convert to ChatMessage format and reverse for chronological order
    const messages: ChatMessage[] = rows.reverse().map((r, i) => ({
      id: i,
      session_id: workspaceKey,
      role: r.role,
      content: r.content,
      timestamp: r.created_at,
    }));

    this.cache.set(workspaceKey, messages);
  }

  write(
    _sessionId: string,
    _role: string,
    _content: string,
    _metadata?: Record<string, unknown>,
  ): void {
    // No-op — clawti's chat route writes messages directly
  }

  getRecent(sessionId: string, limit: number): ChatMessage[] {
    const all = this.cache.get(sessionId) ?? [];
    return all.slice(-limit);
  }

  getOrCreateSession(
    _lastInteractionTime: string | null,
    _timeoutHours: number,
  ): string {
    // Clawti doesn't use session rotation — all messages in one stream
    return 'default';
  }

  getRecentAll(limit: number): ChatMessage[] {
    // Return from first cached workspace
    for (const msgs of this.cache.values()) {
      return msgs.slice(-limit);
    }
    return [];
  }

  listSessions(_limit: number): Array<{ session_id: string; last_message: string; message_count: number }> {
    return [];
  }

  archive(): number {
    return 0;
  }
}
