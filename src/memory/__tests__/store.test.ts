import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initDatabase } from '../../storage/database.js';
import { StructuredMemoryStore } from '../store.js';

let tmpDir: string;
let store: StructuredMemoryStore;
let db: ReturnType<typeof initDatabase>;

describe('StructuredMemoryStore', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-memory-store-'));
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
    db = initDatabase(tmpDir);
    store = new StructuredMemoryStore(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ingests plain memory into episodes', () => {
    store.ingest('今天我们一起聊了猫咪和下雨天。');
    const row = db.prepare('SELECT COUNT(*) as c FROM companion_episodes').get() as { c: number };
    expect(row.c).toBe(1);
  });

  it('extracts and upserts basic facts from memory text', () => {
    store.ingest('用户喜欢爵士乐。');
    store.ingest('用户喜欢后摇滚。');
    const fact = db.prepare(`
      SELECT key, value
      FROM companion_facts
      WHERE key = 'user.likes'
    `).get() as { key: string; value: string } | undefined;
    expect(fact?.key).toBe('user.likes');
    expect(fact?.value).toContain('后摇滚');
  });

  it('creates due commitments and returns them from query', () => {
    const now = '2026-03-03T00:00:00.000Z';
    store.ingest('记得提醒我明天面试要早点睡。', { timestamp: now });
    const due = store.getDueCommitments('2026-03-05T00:00:00.000Z');
    expect(due.length).toBeGreaterThanOrEqual(1);
    expect(due[0].content).toContain('明天面试');
    expect(due[0].due_at).toBeTruthy();
  });

  it('builds prompt context with four-layer memory snapshot', () => {
    store.ingest('用户叫小林。');
    store.ingest('记得明天提醒我去看牙医。', { timestamp: '2026-03-03T00:00:00.000Z' });
    store.ingest('我今天真的很想你。');
    const context = store.getPromptContext();
    expect(context).toContain('Companion Memory Snapshot');
    expect(context).toContain('Facts');
    expect(context).toContain('Shared Episodes');
    expect(context).toContain('Open Commitments');
  });

  it('supports configurable extraction profile rules', () => {
    store.setExtractionProfile({
      facts: [
        {
          pattern: 'fav_game:\\s*([^\\n]+)',
          flags: 'i',
          key: 'user.favorite_game',
          valueGroup: 1,
        },
      ],
    });
    store.ingest('fav_game: Disco Elysium');

    const fact = db.prepare(`
      SELECT key, value
      FROM companion_facts
      WHERE key = 'user.favorite_game'
    `).get() as { key: string; value: string } | undefined;

    expect(fact?.key).toBe('user.favorite_game');
    expect(fact?.value).toContain('Disco Elysium');
  });

  it('prefers higher-priority fact extraction rules when multiple rules match', () => {
    store.setExtractionProfile({
      facts: [
        {
          pattern: 'city:\\s*([^\\n]+)',
          flags: 'i',
          key: 'user.city.low',
          valueGroup: 1,
          priority: 1,
        },
        {
          pattern: 'city:\\s*([^\\n]+)',
          flags: 'i',
          key: 'user.city',
          valueGroup: 1,
          priority: 10,
        },
      ],
    });
    store.ingest('city: Hangzhou');

    const preferred = db.prepare(`
      SELECT key, value
      FROM companion_facts
      WHERE key = 'user.city'
    `).get() as { key: string; value: string } | undefined;
    const lowPriority = db.prepare(`
      SELECT key
      FROM companion_facts
      WHERE key = 'user.city.low'
    `).get() as { key: string } | undefined;

    expect(preferred?.key).toBe('user.city');
    expect(preferred?.value).toContain('Hangzhou');
    expect(lowPriority).toBeUndefined();
  });

  it('applies ttlHours from fact extraction rule to expires_at', () => {
    const now = '2026-03-03T10:00:00.000Z';
    store.setExtractionProfile({
      facts: [
        {
          pattern: 'favorite:\\s*([^\\n]+)',
          flags: 'i',
          key: 'user.favorite',
          valueGroup: 1,
          ttlHours: 24,
        },
      ],
    });

    store.ingest('favorite: coffee', { timestamp: now });

    const fact = db.prepare(`
      SELECT key, value, expires_at
      FROM companion_facts
      WHERE key = 'user.favorite'
    `).get() as { key: string; value: string; expires_at: string | null } | undefined;
    expect(fact?.key).toBe('user.favorite');
    expect(fact?.value).toContain('coffee');
    expect(fact?.expires_at).toBe('2026-03-04T10:00:00.000Z');
  });

  it('loads extraction profile from JSON file', () => {
    const profilePath = path.join(tmpDir, 'internal', 'memory-extraction.json');
    fs.writeFileSync(profilePath, JSON.stringify({
      facts: [{ pattern: 'city:\\s*([^\\n]+)', key: 'user.city', valueGroup: 1 }],
    }), 'utf-8');

    const loaded = StructuredMemoryStore.loadExtractionProfile(profilePath);
    expect(loaded).toBeTruthy();
    expect(loaded?.facts?.[0]?.key).toBe('user.city');
  });

  it('supports commitment status lifecycle transitions', () => {
    const now = '2026-03-03T00:00:00.000Z';
    store.addCommitment('提醒我明天面试', {
      dueAt: '2026-03-03T08:00:00.000Z',
      createdAt: now,
    });
    const idRow = db.prepare(`
      SELECT id
      FROM companion_commitments
      LIMIT 1
    `).get() as { id: number } | undefined;
    expect(idRow?.id).toBeTruthy();
    const id = idRow?.id ?? 0;

    const done = store.setCommitmentStatus(id, 'done', '2026-03-03T09:00:00.000Z');
    expect(done).toBe(true);
    let statusRow = db.prepare(`
      SELECT status, completed_at
      FROM companion_commitments
      WHERE id = @id
    `).get({ id }) as { status: string; completed_at: string | null } | undefined;
    expect(statusRow?.status).toBe('done');
    expect(statusRow?.completed_at).toBe('2026-03-03T09:00:00.000Z');

    const reopened = store.setCommitmentStatus(id, 'open');
    expect(reopened).toBe(true);
    statusRow = db.prepare(`
      SELECT status, completed_at
      FROM companion_commitments
      WHERE id = @id
    `).get({ id }) as { status: string; completed_at: string | null } | undefined;
    expect(statusRow?.status).toBe('open');
    expect(statusRow?.completed_at).toBeNull();
  });

  it('filters reminder candidates by cooldown hours', () => {
    const now = '2026-03-03T12:00:00.000Z';
    store.addCommitment('今天下午五点开会', {
      dueAt: '2026-03-03T10:00:00.000Z',
      createdAt: '2026-03-03T09:00:00.000Z',
    });

    const idRow = db.prepare(`
      SELECT id
      FROM companion_commitments
      LIMIT 1
    `).get() as { id: number } | undefined;
    const id = idRow?.id ?? 0;
    store.markCommitmentReminded(id, '2026-03-03T09:30:00.000Z');

    const blocked = store.getDueCommitmentsForReminder(now, 5, 6);
    expect(blocked).toHaveLength(0);

    const dueAgain = store.getDueCommitmentsForReminder(now, 5, 2);
    expect(dueAgain).toHaveLength(1);
    expect(dueAgain[0].id).toBe(id);
  });

  it('updates episode recall timestamp after prompt-context retrieval', () => {
    store.addEpisode('我们昨晚一起看电影。', {
      salience: 0.8,
      tags: ['movie'],
      createdAt: '2026-03-03T08:00:00.000Z',
    });

    const episode = db.prepare(`
      SELECT id, last_recalled_at
      FROM companion_episodes
      LIMIT 1
    `).get() as { id: number; last_recalled_at: string | null } | undefined;
    expect(episode?.last_recalled_at).toBeNull();

    const context = store.getPromptContext({
      factLimit: 0,
      episodeLimit: 1,
      affectiveLimit: 0,
      commitmentLimit: 0,
    });
    expect(context).toContain('Shared Episodes');
    expect(context).toContain('看电影');

    const recalled = db.prepare(`
      SELECT last_recalled_at
      FROM companion_episodes
      WHERE id = @id
    `).get({ id: episode?.id ?? 0 }) as { last_recalled_at: string | null } | undefined;
    expect(recalled?.last_recalled_at).toBeTruthy();
  });

  it('auto closes matching open commitment from completion-style user message', () => {
    store.addCommitment('提醒我明天面试结束后告诉你', {
      dueAt: '2026-03-04T10:00:00.000Z',
      createdAt: '2026-03-03T08:00:00.000Z',
    });
    store.addCommitment('今晚记得喝水', {
      dueAt: '2026-03-03T20:00:00.000Z',
      createdAt: '2026-03-03T09:00:00.000Z',
    });

    const closed = store.autoCloseCommitmentFromUserMessage(
      '面试已经结束了，我搞定了。',
      { nowIso: '2026-03-04T12:00:00.000Z' },
    );

    expect(closed).toBeTruthy();
    expect(closed?.status).toBe('done');
    expect(closed?.content).toContain('面试');
  });

  it('does not auto close when user message is future plan', () => {
    store.addCommitment('明天记得去面试', {
      dueAt: '2026-03-04T10:00:00.000Z',
      createdAt: '2026-03-03T08:00:00.000Z',
    });

    const closed = store.autoCloseCommitmentFromUserMessage(
      '我明天会去面试，记得提醒我。',
      { nowIso: '2026-03-03T12:00:00.000Z' },
    );

    expect(closed).toBeNull();
    const open = store.listCommitments({ status: 'open' });
    expect(open).toHaveLength(1);
  });
});
