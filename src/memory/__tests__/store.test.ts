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

  it('loads extraction profile from JSON file', () => {
    const profilePath = path.join(tmpDir, 'internal', 'memory-extraction.json');
    fs.writeFileSync(profilePath, JSON.stringify({
      facts: [{ pattern: 'city:\\s*([^\\n]+)', key: 'user.city', valueGroup: 1 }],
    }), 'utf-8');

    const loaded = StructuredMemoryStore.loadExtractionProfile(profilePath);
    expect(loaded).toBeTruthy();
    expect(loaded?.facts?.[0]?.key).toBe('user.city');
  });
});
