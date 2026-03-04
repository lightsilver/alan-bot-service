import { beforeEach, describe, expect, it, vi } from 'vitest';

type MemoryRow = {
  id: string;
  workspace_key: string;
  content: string;
  created_at: string;
};

const { memoryRows, queryMock } = vi.hoisted(() => {
  const rows: MemoryRow[] = [];
  const mock = vi.fn(
    async (text: string, params?: unknown[]): Promise<Array<Record<string, unknown>>> => {
      if (text.includes('SELECT content, created_at FROM alan_memory')) {
        const workspaceKey = String(params?.[0] ?? '');
        const limit = Number(params?.[1] ?? 200);
        return rows
          .filter((row) => row.workspace_key === workspaceKey)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, limit)
          .map((row) => ({
            content: row.content,
            created_at: row.created_at,
          }));
      }

      if (text.includes('INSERT INTO alan_memory')) {
        rows.push({
          id: `row-${rows.length + 1}`,
          workspace_key: String(params?.[0] ?? ''),
          content: String(params?.[1] ?? ''),
          created_at: String(params?.[2] ?? new Date().toISOString()),
        });
        return [];
      }

      return [];
    },
  );
  return {
    memoryRows: rows,
    queryMock: mock,
  };
});

vi.mock('../pool.js', () => ({
  query: queryMock,
}));

import { StructuredMemoryPgStore } from '../memory-pg.js';

describe('StructuredMemoryPgStore', () => {
  beforeEach(() => {
    memoryRows.length = 0;
    queryMock.mockClear();
  });

  it('rebuilds four-layer structured memory snapshot from alan_memory rows', async () => {
    memoryRows.push(
      {
        id: 'r1',
        workspace_key: 'ws-1',
        content: '用户叫小林。',
        created_at: '2026-03-03T08:00:00.000Z',
      },
      {
        id: 'r2',
        workspace_key: 'ws-1',
        content: '记得明天提醒我面试。',
        created_at: '2026-03-03T08:05:00.000Z',
      },
      {
        id: 'r3',
        workspace_key: 'ws-1',
        content: '我今天很开心。',
        created_at: '2026-03-03T08:10:00.000Z',
      },
    );

    const store = new StructuredMemoryPgStore('ws-1');
    await store.preload();

    const snapshot = store.getStructuredSnapshot({
      factLimit: 10,
      episodeLimit: 10,
      affectiveLimit: 10,
      commitmentLimit: 10,
      nowIso: '2026-03-03T09:00:00.000Z',
    });

    expect(snapshot.facts.some((fact) => fact.key === 'user.name')).toBe(true);
    expect(snapshot.episodes.length).toBeGreaterThan(0);
    expect(snapshot.affective.some((item) => item.emotion === 'joy')).toBe(true);
    expect(snapshot.commitments.some((item) => item.status === 'open')).toBe(true);

    const prompt = store.getPromptContext();
    expect(prompt).toContain('Companion Memory Snapshot');
    expect(prompt).toContain('Facts');
    expect(prompt).toContain('Open Commitments');
  });

  it('ingests new memory into structured store and persists append-only row', () => {
    const store = new StructuredMemoryPgStore('ws-2');

    store.ingest('记得今晚提醒我喝水。', {
      timestamp: '2026-03-03T10:00:00.000Z',
      source: 'test',
    });

    const due = store.getDueCommitments('2026-03-04T00:00:00.000Z', 5);
    expect(due.length).toBeGreaterThanOrEqual(1);
    expect(due[0].content).toContain('提醒我喝水');
    expect(
      queryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO alan_memory')),
    ).toBe(true);
  });
});
