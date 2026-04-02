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
import { getCurrentTenantId } from '../tenant.js';

// ─── Types ──────────────────────────────────────────────────────

export interface ProactiveMessage {
  id: string;
  characterId: string;
  content: string;
  display_segments?: Array<{
    type: 'narration' | 'dialogue';
    content: string;
  }>;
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
  /** Trigger confidence score used by proactive evaluator */
  triggerConfidence?: number;
  /** Trigger rank in current evaluation cycle (1 = highest) */
  triggerRank?: number;
  /** Extra trigger metadata for analytics/debugging */
  triggerMetadata?: Record<string, unknown>;
  /** Goal context that influenced this proactive message */
  goalContext?: {
    userId: string;
    source: 'baseline' | 'mission';
    primaryGoalId: string;
    secondaryGoalId?: string;
    primaryPromptHint?: string;
    secondaryPromptHint?: string;
  };
  richPayload?: {
    kind: 'proactive_share';
    triggerType?: string;
    shareLabel?: string;
    narrative?: string;
    replyHint?: string;
    image?: {
      url: string;
      alt?: string;
    };
  };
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
  private tenantStates = new Map<string, {
    messages: ProactiveMessage[];
    isTyping: boolean;
  }>();
  private maxMessages = 100;

  private state() {
    const tenantId = getCurrentTenantId();
    const cached = this.tenantStates.get(tenantId);
    if (cached) return cached;
    const created = {
      messages: [] as ProactiveMessage[],
      isTyping: false,
    };
    this.tenantStates.set(tenantId, created);
    return created;
  }

  /** Enqueue a new proactive message */
  enqueue(msg: Omit<ProactiveMessage, 'id' | 'createdAt' | 'isRead' | 'isMuted'>): ProactiveMessage {
    const state = this.state();
    const entry: ProactiveMessage = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      isRead: false,
      isMuted: false,
      ...msg,
    };
    state.messages.unshift(entry);

    // Trim old messages
    if (state.messages.length > this.maxMessages) {
      state.messages = state.messages.slice(0, this.maxMessages);
    }

    return entry;
  }

  /** Get all messages, optionally filtered */
  list(opts?: { unreadOnly?: boolean; limit?: number }): ProactiveMessage[] {
    const state = this.state();
    let result = state.messages.filter(m => !m.isMuted);
    if (opts?.unreadOnly) {
      result = result.filter(m => !m.isRead);
    }
    const limit = opts?.limit ?? 50;
    return result.slice(0, limit);
  }

  /** Find a message by ID */
  get(id: string): ProactiveMessage | undefined {
    return this.state().messages.find(m => m.id === id);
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
    return this.state().messages.filter(m => !m.isRead && !m.isMuted).length;
  }

  /** Get status */
  status(): ProactiveStatus {
    const state = this.state();
    const lastMsg = state.messages[0];
    return {
      isTyping: state.isTyping,
      lastMessageTime: lastMsg?.createdAt,
      unreadCount: this.unreadCount(),
    };
  }

  /** Set typing state (called by engine during proactive generation) */
  setTyping(typing: boolean): void {
    this.state().isTyping = typing;
  }

  /** Get typing state */
  get isTyping(): boolean {
    return this.state().isTyping;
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
      display_segments?: ProactiveMessage['display_segments'];
      triggerReason?: string;
      triggerType?: string;
      triggerConfidence?: number;
      triggerRank?: number;
      triggerMetadata?: Record<string, unknown>;
      goalContext?: {
        userId: string;
        source: 'baseline' | 'mission';
        primaryGoalId: string;
        secondaryGoalId?: string;
        primaryPromptHint?: string;
        secondaryPromptHint?: string;
      };
      richPayload?: ProactiveMessage['richPayload'];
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
      display_segments: body.display_segments,
      triggerReason: body.triggerReason,
      triggerType: body.triggerType,
      triggerConfidence: body.triggerConfidence,
      triggerRank: body.triggerRank,
      triggerMetadata: body.triggerMetadata,
      goalContext: body.goalContext,
      richPayload: body.richPayload,
    });

    return c.json({ ok: true, data: msg }, 201);
  });

  return app;
}
