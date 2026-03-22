import { describe, it, expect, beforeEach } from 'vitest';
import { ProactiveMessageStore, proactiveRoutes } from '../routes/proactive.js';
import { runWithTenant } from '../tenant.js';

describe('ProactiveMessageStore', () => {
  let store: ProactiveMessageStore;

  beforeEach(() => {
    store = new ProactiveMessageStore();
  });

  it('enqueues a message with auto-generated fields', () => {
    const msg = store.enqueue({ characterId: 'char-1', content: 'Good morning!' });
    expect(msg.id).toBeDefined();
    expect(msg.createdAt).toBeDefined();
    expect(msg.isRead).toBe(false);
    expect(msg.isMuted).toBe(false);
    expect(msg.content).toBe('Good morning!');
  });

  it('lists messages newest first', () => {
    store.enqueue({ characterId: 'char-1', content: 'First' });
    store.enqueue({ characterId: 'char-1', content: 'Second' });
    const msgs = store.list();
    expect(msgs[0].content).toBe('Second');
    expect(msgs[1].content).toBe('First');
  });

  it('lists only unread messages', () => {
    const m1 = store.enqueue({ characterId: 'char-1', content: 'Read me' });
    store.enqueue({ characterId: 'char-1', content: 'Still unread' });
    store.markRead(m1.id);
    const unread = store.list({ unreadOnly: true });
    expect(unread).toHaveLength(1);
    expect(unread[0].content).toBe('Still unread');
  });

  it('excludes muted messages from list', () => {
    const m1 = store.enqueue({ characterId: 'char-1', content: 'Mute me' });
    store.enqueue({ characterId: 'char-1', content: 'Keep me' });
    store.mute(m1.id);
    const msgs = store.list();
    expect(msgs).toHaveLength(1);
    expect(msgs[0].content).toBe('Keep me');
  });

  it('respects list limit', () => {
    for (let i = 0; i < 10; i++) {
      store.enqueue({ characterId: 'char-1', content: `msg-${i}` });
    }
    expect(store.list({ limit: 3 })).toHaveLength(3);
  });

  it('marks message as read', () => {
    const msg = store.enqueue({ characterId: 'char-1', content: 'Hello' });
    expect(store.markRead(msg.id)).toBe(true);
    expect(store.get(msg.id)!.isRead).toBe(true);
  });

  it('returns false when marking non-existent message', () => {
    expect(store.markRead('nonexistent')).toBe(false);
  });

  it('mutes a message', () => {
    const msg = store.enqueue({ characterId: 'char-1', content: 'Hello' });
    expect(store.mute(msg.id)).toBe(true);
    expect(store.get(msg.id)!.isMuted).toBe(true);
  });

  it('returns correct unread count', () => {
    store.enqueue({ characterId: 'char-1', content: 'A' });
    store.enqueue({ characterId: 'char-1', content: 'B' });
    const m3 = store.enqueue({ characterId: 'char-1', content: 'C' });
    store.markRead(m3.id);
    expect(store.unreadCount()).toBe(2);
  });

  it('muted messages do not count as unread', () => {
    const m1 = store.enqueue({ characterId: 'char-1', content: 'A' });
    store.enqueue({ characterId: 'char-1', content: 'B' });
    store.mute(m1.id);
    expect(store.unreadCount()).toBe(1);
  });

  it('returns status with typing and unread', () => {
    store.enqueue({ characterId: 'char-1', content: 'Hello' });
    store.setTyping(true);
    const status = store.status();
    expect(status.isTyping).toBe(true);
    expect(status.unreadCount).toBe(1);
    expect(status.lastMessageTime).toBeDefined();
  });

  it('preserves trigger metadata', () => {
    const msg = store.enqueue({
      characterId: 'char-1',
      content: 'I miss you',
      triggerReason: 'Longing=0.8 threshold',
      triggerType: 'emotion',
      triggerConfidence: 0.84,
      triggerRank: 1,
      triggerMetadata: { trigger_rank: 1, quiet_hours_override: false },
    });
    expect(msg.triggerReason).toContain('Longing');
    expect(msg.triggerType).toBe('emotion');
    expect(msg.triggerConfidence).toBe(0.84);
    expect(msg.triggerRank).toBe(1);
    expect(msg.triggerMetadata?.trigger_rank).toBe(1);
  });

  it('preserves goal context metadata', () => {
    const msg = store.enqueue({
      characterId: 'char-1',
      content: '今天突然想起你了',
      goalContext: {
        userId: 'user-9',
        source: 'mission',
        primaryGoalId: 'user_delight',
        secondaryGoalId: 'upsell_gift',
      },
    });
    expect(msg.goalContext?.userId).toBe('user-9');
    expect(msg.goalContext?.source).toBe('mission');
    expect(msg.goalContext?.primaryGoalId).toBe('user_delight');
    expect(msg.goalContext?.secondaryGoalId).toBe('upsell_gift');
  });

  it('preserves structured rich payload metadata', () => {
    const msg = store.enqueue({
      characterId: 'char-1',
      content: '刚刚想把这一幕给你看看。![photo](https://example.com/share.jpg)',
      richPayload: {
        kind: 'proactive_share',
        image: {
          url: 'https://example.com/share.jpg',
        },
      },
    });

    expect(msg.richPayload?.kind).toBe('proactive_share');
    expect(msg.richPayload?.image?.url).toBe('https://example.com/share.jpg');
  });
});

describe('proactiveRoutes (HTTP)', () => {
  let store: ProactiveMessageStore;
  let app: ReturnType<typeof proactiveRoutes>;

  beforeEach(() => {
    store = new ProactiveMessageStore();
    app = proactiveRoutes(store);
  });

  it('GET /proactive/messages returns empty list', async () => {
    const res = await app.request('/proactive/messages');
    const body = await res.json() as { ok: boolean; data: { messages: unknown[]; total: number } };
    expect(body.ok).toBe(true);
    expect(body.data.messages).toHaveLength(0);
  });

  it('POST /proactive/messages creates a message', async () => {
    const res = await app.request('/proactive/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        characterId: 'char-1',
        content: 'Hello!',
        goalContext: {
          userId: 'user-http',
          source: 'baseline',
          primaryGoalId: 'user_delight',
        },
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json() as {
      ok: boolean;
      data: {
        id: string;
        content: string;
        goalContext?: { userId?: string };
      };
    };
    expect(body.data.content).toBe('Hello!');
    expect(body.data.goalContext?.userId).toBe('user-http');
  });

  it('POST /proactive/messages validates input', async () => {
    const res = await app.request('/proactive/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('POST /proactive/messages/:id/read marks as read', async () => {
    const msg = store.enqueue({ characterId: 'char-1', content: 'Read me' });
    const res = await app.request(`/proactive/messages/${msg.id}/read`, { method: 'POST' });
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);
    expect(store.get(msg.id)!.isRead).toBe(true);
  });

  it('POST /proactive/messages/:id/mute mutes message', async () => {
    const msg = store.enqueue({ characterId: 'char-1', content: 'Mute me' });
    const res = await app.request(`/proactive/messages/${msg.id}/mute`, { method: 'POST' });
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);
    expect(store.get(msg.id)!.isMuted).toBe(true);
  });

  it('returns 404 for non-existent message', async () => {
    const res = await app.request('/proactive/messages/nonexistent/read', { method: 'POST' });
    expect(res.status).toBe(404);
  });

  it('GET /proactive/status returns correct state', async () => {
    store.enqueue({ characterId: 'char-1', content: 'Hello' });
    store.setTyping(true);
    const res = await app.request('/proactive/status');
    const body = await res.json() as { ok: boolean; data: { isTyping: boolean; unreadCount: number } };
    expect(body.data.isTyping).toBe(true);
    expect(body.data.unreadCount).toBe(1);
  });

  it('isolates proactive messages by tenant context', async () => {
    await runWithTenant('tenant-a', () =>
      app.request('/proactive/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ characterId: 'char-a', content: 'from A' }),
      }));

    await runWithTenant('tenant-b', () =>
      app.request('/proactive/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ characterId: 'char-b', content: 'from B' }),
      }));

    const listA = await runWithTenant('tenant-a', () =>
      app.request('/proactive/messages'));
    const bodyA = await listA.json() as {
      ok: boolean;
      data: { messages: Array<{ content: string }> };
    };

    const listB = await runWithTenant('tenant-b', () =>
      app.request('/proactive/messages'));
    const bodyB = await listB.json() as {
      ok: boolean;
      data: { messages: Array<{ content: string }> };
    };

    expect(bodyA.ok).toBe(true);
    expect(bodyB.ok).toBe(true);
    expect(bodyA.data.messages).toHaveLength(1);
    expect(bodyB.data.messages).toHaveLength(1);
    expect(bodyA.data.messages[0].content).toBe('from A');
    expect(bodyB.data.messages[0].content).toBe('from B');
  });
});
