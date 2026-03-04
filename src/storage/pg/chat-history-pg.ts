/**
 * PG ChatHistoryStore — bridges to soulvai's `chat_messages` table.
 * Same public API as ChatHistoryStore (SQLite-based).
 *
 * Key difference: soulvai writes messages from the chat API route,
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

export class ChatHistoryPgStore {
  /**
   * No-op — soulvai's chat route writes messages directly.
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
   * Get recent messages for a session (workspaceKey = "userId_creatureId").
   * Parses workspaceKey to extract userId and creatureId.
   */
  getRecent(sessionId: string, limit: number): ChatMessage[] {
    // Synchronous API — must use preloaded cache
    throw new Error('Use ChatHistoryPgStoreAsync.getRecent() instead');
  }

  /**
   * Returns sessionId as-is — soulvai doesn't use session rotation.
   */
  getOrCreateSession(
    _lastInteractionTime: string | null,
    _timeoutHours: number,
  ): string {
    throw new Error('Use ChatHistoryPgStoreAsync.getOrCreateSession() instead');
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
export class ChatHistoryPgStoreAsync {
  private cache = new Map<string, ChatMessage[]>();

  /** Parse workspaceKey into userId + creatureId */
  private parseWorkspaceKey(key: string): { userId: string; creatureId: string } | null {
    // Format: "uuid_uuid" — first UUID is 36 chars
    const idx = key.indexOf('_', 36);
    if (idx === -1) return null;
    return {
      userId: key.slice(0, idx),
      creatureId: key.slice(idx + 1),
    };
  }

  /** Pre-load chat history into cache before pipeline run */
  async preload(workspaceKey: string, limit = 50): Promise<void> {
    const parsed = this.parseWorkspaceKey(workspaceKey);
    if (!parsed) {
      this.cache.set(workspaceKey, []);
      return;
    }

    const rows = await query<{
      id: string;
      role: string;
      content: string;
      created_at: string;
    }>(
      `SELECT id, role, content, created_at
       FROM chat_messages
       WHERE user_id = $1 AND creature_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [parsed.userId, parsed.creatureId, limit],
    );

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
    // No-op — soulvai's chat route writes messages directly
  }

  getRecent(sessionId: string, limit: number): ChatMessage[] {
    const all = this.cache.get(sessionId) ?? [];
    return all.slice(-limit);
  }

  getOrCreateSession(
    _lastInteractionTime: string | null,
    _timeoutHours: number,
  ): string {
    // Soulvai doesn't use session rotation — all messages in one stream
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
