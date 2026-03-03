/**
 * Proactive Message Routes — API endpoints for proactive message delivery,
 * tracking, and muting.
 *
 * Endpoints:
 *   GET  /proactive/messages          — list proactive messages (with filters)
 *   POST /proactive/messages/:id/read — mark a message as read
 *   POST /proactive/messages/:id/mute — mute a message
 *   GET  /proactive/status            — typing/connection state + unread count
 *   POST /proactive/messages          — enqueue a new proactive message (internal)
 *
 * PRD v2 §P2-3
 */

import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';

// ─── Types ──────────────────────────────────────────────────────

export interface ProactiveMessage {
  id: string;
  characterId: string;
  content: string;
  /** ISO timestamp of when the message was generated */
  createdAt: string;
  /** Whether the user has read this message */
  isRead: boolean;
  /** Whether the user has muted/dismissed this message */
  isMuted: boolean;
  /** Why this message was triggered (from trigger system) */
  triggerReason?: string;
  /** Suggested action type from trigger evaluation */
  triggerType?: string;
}

export interface ProactiveStatus {
  /** Whether the character is "typing" (composing a proactive message) */
  isTyping: boolean;
  /** ISO timestamp of last proactive message */
  lastMessageTime?: string;
  /** Number of unread proactive messages */
  unreadCount: number;
}

// ─── In-Memory Store ────────────────────────────────────────────

export class ProactiveMessageStore {
  private messages: ProactiveMessage[] = [];
  private _isTyping = false;
  private maxMessages = 100;

  /** Enqueue a new proactive message */
  enqueue(msg: Omit<ProactiveMessage, 'id' | 'createdAt' | 'isRead' | 'isMuted'>): ProactiveMessage {
    const entry: ProactiveMessage = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      isRead: false,
      isMuted: false,
      ...msg,
    };
    this.messages.unshift(entry);

    // Trim old messages
    if (this.messages.length > this.maxMessages) {
      this.messages = this.messages.slice(0, this.maxMessages);
    }

    return entry;
  }

  /** Get all messages, optionally filtered */
  list(opts?: { unreadOnly?: boolean; limit?: number }): ProactiveMessage[] {
    let result = this.messages.filter(m => !m.isMuted);
    if (opts?.unreadOnly) {
      result = result.filter(m => !m.isRead);
    }
    const limit = opts?.limit ?? 50;
    return result.slice(0, limit);
  }

  /** Find a message by ID */
  get(id: string): ProactiveMessage | undefined {
    return this.messages.find(m => m.id === id);
  }

  /** Mark a message as read */
  markRead(id: string): boolean {
    const msg = this.get(id);
    if (!msg) return false;
    msg.isRead = true;
    return true;
  }

  /** Mute/dismiss a message */
  mute(id: string): boolean {
    const msg = this.get(id);
    if (!msg) return false;
    msg.isMuted = true;
    return true;
  }

  /** Get unread count */
  unreadCount(): number {
    return this.messages.filter(m => !m.isRead && !m.isMuted).length;
  }

  /** Get status */
  status(): ProactiveStatus {
    const lastMsg = this.messages[0];
    return {
      isTyping: this._isTyping,
      lastMessageTime: lastMsg?.createdAt,
      unreadCount: this.unreadCount(),
    };
  }

  /** Set typing state (called by engine during proactive generation) */
  setTyping(typing: boolean): void {
    this._isTyping = typing;
  }

  /** Get typing state */
  get isTyping(): boolean {
    return this._isTyping;
  }
}

// ─── Routes ─────────────────────────────────────────────────────

export function proactiveRoutes(store: ProactiveMessageStore) {
  const app = new Hono();

  // List proactive messages
  app.get('/proactive/messages', (c) => {
    const unreadOnly = c.req.query('unread') === 'true';
    const limit = parseInt(c.req.query('limit') ?? '50', 10);
    const messages = store.list({ unreadOnly, limit });
    return c.json({ ok: true, data: { messages, total: messages.length } });
  });

  // Get proactive status (typing, unread count)
  app.get('/proactive/status', (c) => {
    return c.json({ ok: true, data: store.status() });
  });

  // Mark message as read
  app.post('/proactive/messages/:id/read', (c) => {
    const id = c.req.param('id');
    if (store.markRead(id)) {
      return c.json({ ok: true });
    }
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found' } }, 404);
  });

  // Mute/dismiss message
  app.post('/proactive/messages/:id/mute', (c) => {
    const id = c.req.param('id');
    if (store.mute(id)) {
      return c.json({ ok: true });
    }
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Message not found' } }, 404);
  });

  // Enqueue a new proactive message (internal use)
  app.post('/proactive/messages', async (c) => {
    const body = await c.req.json<{
      characterId: string;
      content: string;
      triggerReason?: string;
      triggerType?: string;
    }>().catch(() => null);

    if (!body?.characterId || !body?.content) {
      return c.json({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'characterId and content are required' },
      }, 400);
    }

    const msg = store.enqueue({
      characterId: body.characterId,
      content: body.content,
      triggerReason: body.triggerReason,
      triggerType: body.triggerType,
    });

    return c.json({ ok: true, data: msg }, 201);
  });

  return app;
}
