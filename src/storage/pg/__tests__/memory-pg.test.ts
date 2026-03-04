import { beforeEach, describe, expect, it, vi } from 'vitest';

type MemoryRow = {
  id: string;
  workspace_key: string;
  content: string;
  created_at: string;
};

type FactRow = {
  workspace_key: string;
  id: number;
  key: string;
  value: string;
  confidence: number;
  source: string | null;
  updated_at: string;
  expires_at: string | null;
  row_updated_at: string;
};

type EpisodeRow = {
  workspace_key: string;
  id: number;
  summary: string;
  salience: number;
  tags: string[];
  created_at: string;
  last_recalled_at: string | null;
  source: string | null;
  row_updated_at: string;
};

type AffectiveRow = {
  workspace_key: string;
  id: number;
  emotion: string;
  valence: number;
  intensity: number;
  summary: string;
  created_at: string;
  source: string | null;
  row_updated_at: string;
};

type CommitmentRow = {
  workspace_key: string;
  id: number;
  content: string;
  due_at: string | null;
  status: 'open' | 'done' | 'cancelled';
  created_at: string;
  completed_at: string | null;
  source: string | null;
  last_reminded_at: string | null;
  row_updated_at: string;
};

const {
  memoryRows,
  factRows,
  episodeRows,
  affectiveRows,
  commitmentRows,
  queryMock,
} = vi.hoisted(() => {
  const rows: MemoryRow[] = [];
  const facts: FactRow[] = [];
  const episodes: EpisodeRow[] = [];
  const affective: AffectiveRow[] = [];
  const commitments: CommitmentRow[] = [];
  const mock = vi.fn(
    async (text: string, params?: unknown[]): Promise<Array<Record<string, unknown>>> => {
      if (text.includes('CREATE TABLE IF NOT EXISTS alan_memory_facts')) {
        return [];
      }
      if (text.includes('CREATE TABLE IF NOT EXISTS alan_memory_episodes')) {
        return [];
      }
      if (text.includes('CREATE TABLE IF NOT EXISTS alan_memory_affective_traces')) {
        return [];
      }
      if (text.includes('CREATE TABLE IF NOT EXISTS alan_memory_commitments')) {
        return [];
      }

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

      if (text.includes('SELECT id, key, value, confidence, source, updated_at, expires_at')
        && text.includes('FROM alan_memory_facts')) {
        const workspaceKey = String(params?.[0] ?? '');
        return facts
          .filter((row) => row.workspace_key === workspaceKey)
          .map((row) => ({ ...row }));
      }

      if (text.includes('SELECT id, summary, salience, tags, created_at, last_recalled_at, source')
        && text.includes('FROM alan_memory_episodes')) {
        const workspaceKey = String(params?.[0] ?? '');
        return episodes
          .filter((row) => row.workspace_key === workspaceKey)
          .map((row) => ({ ...row, tags: JSON.stringify(row.tags) }));
      }

      if (text.includes('SELECT id, emotion, valence, intensity, summary, created_at, source')
        && text.includes('FROM alan_memory_affective_traces')) {
        const workspaceKey = String(params?.[0] ?? '');
        return affective
          .filter((row) => row.workspace_key === workspaceKey)
          .map((row) => ({ ...row }));
      }

      if (text.includes('SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at')
        && text.includes('FROM alan_memory_commitments')) {
        const workspaceKey = String(params?.[0] ?? '');
        return commitments
          .filter((row) => row.workspace_key === workspaceKey)
          .map((row) => ({ ...row }));
      }

      if (text.includes('DELETE FROM alan_memory_facts WHERE workspace_key = $1 AND id = $2')) {
        const workspaceKey = String(params?.[0] ?? '');
        const id = Number(params?.[1] ?? 0);
        const maxRowUpdatedAt = String(params?.[2] ?? '');
        for (let i = factRows.length - 1; i >= 0; i--) {
          if (
            factRows[i].workspace_key === workspaceKey
            && factRows[i].id === id
            && factRows[i].row_updated_at <= maxRowUpdatedAt
          ) {
            factRows.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_facts WHERE workspace_key = $1')) {
        const workspaceKey = String(params?.[0] ?? '');
        for (let i = facts.length - 1; i >= 0; i--) {
          if (facts[i].workspace_key === workspaceKey) {
            facts.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_episodes WHERE workspace_key = $1 AND id = $2')) {
        const workspaceKey = String(params?.[0] ?? '');
        const id = Number(params?.[1] ?? 0);
        const maxRowUpdatedAt = String(params?.[2] ?? '');
        for (let i = episodeRows.length - 1; i >= 0; i--) {
          if (
            episodeRows[i].workspace_key === workspaceKey
            && episodeRows[i].id === id
            && episodeRows[i].row_updated_at <= maxRowUpdatedAt
          ) {
            episodeRows.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_episodes WHERE workspace_key = $1')) {
        const workspaceKey = String(params?.[0] ?? '');
        for (let i = episodes.length - 1; i >= 0; i--) {
          if (episodes[i].workspace_key === workspaceKey) {
            episodes.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_affective_traces WHERE workspace_key = $1 AND id = $2')) {
        const workspaceKey = String(params?.[0] ?? '');
        const id = Number(params?.[1] ?? 0);
        const maxRowUpdatedAt = String(params?.[2] ?? '');
        for (let i = affectiveRows.length - 1; i >= 0; i--) {
          if (
            affectiveRows[i].workspace_key === workspaceKey
            && affectiveRows[i].id === id
            && affectiveRows[i].row_updated_at <= maxRowUpdatedAt
          ) {
            affectiveRows.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_affective_traces WHERE workspace_key = $1')) {
        const workspaceKey = String(params?.[0] ?? '');
        for (let i = affective.length - 1; i >= 0; i--) {
          if (affective[i].workspace_key === workspaceKey) {
            affective.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_commitments WHERE workspace_key = $1 AND id = $2')) {
        const workspaceKey = String(params?.[0] ?? '');
        const id = Number(params?.[1] ?? 0);
        const maxRowUpdatedAt = String(params?.[2] ?? '');
        for (let i = commitmentRows.length - 1; i >= 0; i--) {
          if (
            commitmentRows[i].workspace_key === workspaceKey
            && commitmentRows[i].id === id
            && commitmentRows[i].row_updated_at <= maxRowUpdatedAt
          ) {
            commitmentRows.splice(i, 1);
          }
        }
        return [];
      }
      if (text.includes('DELETE FROM alan_memory_commitments WHERE workspace_key = $1')) {
        const workspaceKey = String(params?.[0] ?? '');
        for (let i = commitments.length - 1; i >= 0; i--) {
          if (commitments[i].workspace_key === workspaceKey) {
            commitments.splice(i, 1);
          }
        }
        return [];
      }

      if (text.includes('INSERT INTO alan_memory_facts')) {
        const workspaceKey = String(params?.[0] ?? '');
        if (workspaceKey === 'ws-error') {
          throw new Error('forced persist failure');
        }
        if (workspaceKey === 'ws-error-secret') {
          throw new Error(
            `token=abc123 password=hunter2 api_key=xyz999 ${'x'.repeat(320)}`,
          );
        }
        const row = {
          workspace_key: workspaceKey,
          id: Number(params?.[1] ?? 0),
          key: String(params?.[2] ?? ''),
          value: String(params?.[3] ?? ''),
          confidence: Number(params?.[4] ?? 0),
          source: (params?.[5] as string | null) ?? null,
          updated_at: String(params?.[6] ?? ''),
          expires_at: (params?.[7] as string | null) ?? null,
          row_updated_at: String(params?.[8] ?? params?.[6] ?? ''),
        };
        const idx = facts.findIndex(
          (item) => item.workspace_key === row.workspace_key && item.id === row.id,
        );
        if (idx >= 0) {
          const isGuarded = text.includes(
            'WHERE excluded.row_updated_at >= alan_memory_facts.row_updated_at',
          );
          if (!isGuarded || row.row_updated_at >= facts[idx].row_updated_at) {
            facts[idx] = row;
          }
        } else {
          facts.push(row);
        }
        return [];
      }

      if (text.includes('INSERT INTO alan_memory_episodes')) {
        const row = {
          workspace_key: String(params?.[0] ?? ''),
          id: Number(params?.[1] ?? 0),
          summary: String(params?.[2] ?? ''),
          salience: Number(params?.[3] ?? 0),
          tags: JSON.parse(String(params?.[4] ?? '[]')) as string[],
          created_at: String(params?.[5] ?? ''),
          last_recalled_at: (params?.[6] as string | null) ?? null,
          source: (params?.[7] as string | null) ?? null,
          row_updated_at: String(params?.[8] ?? params?.[5] ?? ''),
        };
        const idx = episodes.findIndex(
          (item) => item.workspace_key === row.workspace_key && item.id === row.id,
        );
        if (idx >= 0) {
          const isGuarded = text.includes(
            'WHERE excluded.row_updated_at >= alan_memory_episodes.row_updated_at',
          );
          if (!isGuarded || row.row_updated_at >= episodes[idx].row_updated_at) {
            episodes[idx] = row;
          }
        } else {
          episodes.push(row);
        }
        return [];
      }

      if (text.includes('INSERT INTO alan_memory_affective_traces')) {
        const row = {
          workspace_key: String(params?.[0] ?? ''),
          id: Number(params?.[1] ?? 0),
          emotion: String(params?.[2] ?? ''),
          valence: Number(params?.[3] ?? 0),
          intensity: Number(params?.[4] ?? 0),
          summary: String(params?.[5] ?? ''),
          created_at: String(params?.[6] ?? ''),
          source: (params?.[7] as string | null) ?? null,
          row_updated_at: String(params?.[8] ?? params?.[6] ?? ''),
        };
        const idx = affective.findIndex(
          (item) => item.workspace_key === row.workspace_key && item.id === row.id,
        );
        if (idx >= 0) {
          const isGuarded = text.includes(
            'WHERE excluded.row_updated_at >= alan_memory_affective_traces.row_updated_at',
          );
          if (!isGuarded || row.row_updated_at >= affective[idx].row_updated_at) {
            affective[idx] = row;
          }
        } else {
          affective.push(row);
        }
        return [];
      }

      if (text.includes('INSERT INTO alan_memory_commitments')) {
        const row = {
          workspace_key: String(params?.[0] ?? ''),
          id: Number(params?.[1] ?? 0),
          content: String(params?.[2] ?? ''),
          due_at: (params?.[3] as string | null) ?? null,
          status: String(params?.[4] ?? 'open') as 'open' | 'done' | 'cancelled',
          created_at: String(params?.[5] ?? ''),
          completed_at: (params?.[6] as string | null) ?? null,
          source: (params?.[7] as string | null) ?? null,
          last_reminded_at: (params?.[8] as string | null) ?? null,
          row_updated_at: String(params?.[9] ?? params?.[5] ?? ''),
        };
        const idx = commitments.findIndex(
          (item) => item.workspace_key === row.workspace_key && item.id === row.id,
        );
        if (idx >= 0) {
          const isGuarded = text.includes(
            'WHERE excluded.row_updated_at >= alan_memory_commitments.row_updated_at',
          );
          if (!isGuarded || row.row_updated_at >= commitments[idx].row_updated_at) {
            commitments[idx] = row;
          }
        } else {
          commitments.push(row);
        }
        return [];
      }

      if (/INSERT INTO alan_memory\s*\(/.test(text)) {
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
    factRows: facts,
    episodeRows: episodes,
    affectiveRows: affective,
    commitmentRows: commitments,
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
    factRows.length = 0;
    episodeRows.length = 0;
    affectiveRows.length = 0;
    commitmentRows.length = 0;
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

  it('prefers persisted structured tables over replay rows on preload', async () => {
    memoryRows.push({
      id: 'raw-1',
      workspace_key: 'ws-structured',
      content: '用户叫旧名字。',
      created_at: '2026-03-03T07:00:00.000Z',
    });
    factRows.push({
      workspace_key: 'ws-structured',
      id: 1,
      key: 'user.name',
      value: '新名字',
      confidence: 0.9,
      source: 'persisted',
      updated_at: '2026-03-03T09:00:00.000Z',
      expires_at: null,
      row_updated_at: '2026-03-03T09:00:00.000Z',
    });

    const store = new StructuredMemoryPgStore('ws-structured');
    await store.preload();

    const snapshot = store.getStructuredSnapshot({ factLimit: 10 });
    const nameFact = snapshot.facts.find((fact) => fact.key === 'user.name');
    expect(nameFact?.value).toBe('新名字');
  });

  it('persists structured snapshot into PG structured tables after ingest', async () => {
    const store = new StructuredMemoryPgStore('ws-sync');
    await store.preload();

    store.ingest('用户喜欢咖啡。', {
      timestamp: '2026-03-03T10:00:00.000Z',
    });
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    expect(
      queryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO alan_memory_facts')),
    ).toBe(true);
    expect(
      queryMock.mock.calls.some(
        (call) => String(call[0]).trim() === 'DELETE FROM alan_memory_facts WHERE workspace_key = $1',
      ),
    ).toBe(false);
  });

  it('does not overwrite newer persisted fact with stale snapshot update', async () => {
    factRows.push({
      workspace_key: 'ws-stale',
      id: 1,
      key: 'user.name',
      value: '新名字',
      confidence: 0.95,
      source: 'persisted',
      updated_at: '2026-03-03T09:00:00.000Z',
      expires_at: null,
      row_updated_at: '2026-03-03T09:00:00.000Z',
    });

    const store = new StructuredMemoryPgStore('ws-stale');
    await store.preload();

    store.upsertFact('user.name', '旧名字', {
      updatedAt: '2026-03-03T08:00:00.000Z',
      confidence: 0.7,
      source: 'stale-runner',
    });
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    const persisted = factRows.find(
      (item) => item.workspace_key === 'ws-stale' && item.id === 1,
    );
    expect(persisted?.value).toBe('新名字');
    expect(persisted?.row_updated_at).toBe('2026-03-03T09:00:00.000Z');
  });

  it('coalesces burst fact updates into fewer structured sync writes', async () => {
    const store = new StructuredMemoryPgStore('ws-burst');
    await store.preload();

    store.upsertFact('user.name', 'A', {
      updatedAt: '2026-03-03T10:00:00.000Z',
      source: 'burst',
    });
    store.upsertFact('user.name', 'B', {
      updatedAt: '2026-03-03T10:00:01.000Z',
      source: 'burst',
    });
    store.upsertFact('user.name', 'C', {
      updatedAt: '2026-03-03T10:00:02.000Z',
      source: 'burst',
    });

    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    const factUpserts = queryMock.mock.calls.filter((call) => {
      const sql = String(call[0]);
      const workspaceKey = String((call[1] as unknown[] | undefined)?.[0] ?? '');
      return sql.includes('INSERT INTO alan_memory_facts')
        && workspaceKey === 'ws-burst';
    });

    expect(factUpserts.length).toBeGreaterThanOrEqual(1);
    expect(factUpserts.length).toBeLessThanOrEqual(2);

    const persisted = factRows.find(
      (item) => item.workspace_key === 'ws-burst' && item.key === 'user.name',
    );
    expect(persisted?.value).toBe('C');

    const stats = store.getPersistStats();
    expect(stats.flushAttempts).toBeGreaterThanOrEqual(1);
    expect(stats.flushSuccesses).toBeGreaterThanOrEqual(1);
    expect(stats.flushRuns).toBeGreaterThanOrEqual(1);
    expect(stats.flushRuns).toBeLessThanOrEqual(2);
    expect(stats.flushRuns).toBe(stats.flushSuccesses);
    expect(stats.flushAttempts).toBeGreaterThanOrEqual(stats.flushSuccesses);
    expect(stats.factsUpserts).toBeGreaterThanOrEqual(1);
  });

  it('persists episode recall updates triggered by getPromptContext', async () => {
    memoryRows.push({
      id: 'r-recall',
      workspace_key: 'ws-recall',
      content: '昨天我们一起逛了公园。',
      created_at: '2026-03-03T07:00:00.000Z',
    });
    const store = new StructuredMemoryPgStore('ws-recall');
    await store.preload();
    queryMock.mockClear();

    const context = store.getPromptContext();
    expect(context).toContain('Shared Episodes');
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    const recallPersisted = queryMock.mock.calls.some((call) => {
      const sql = String(call[0]);
      const workspaceKey = String((call[1] as unknown[] | undefined)?.[0] ?? '');
      return sql.includes('INSERT INTO alan_memory_episodes')
        && workspaceKey === 'ws-recall';
    });
    expect(recallPersisted).toBe(true);
  });

  it('skips structured writes for empty no-op prompt context', async () => {
    const store = new StructuredMemoryPgStore('ws-empty');
    await store.preload();
    queryMock.mockClear();

    const context = store.getPromptContext();
    expect(context).toBe('');
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    const hasStructuredInsert = queryMock.mock.calls.some((call) => {
      const sql = String(call[0]);
      const workspaceKey = String((call[1] as unknown[] | undefined)?.[0] ?? '');
      return workspaceKey === 'ws-empty'
        && (
          sql.includes('INSERT INTO alan_memory_facts')
          || sql.includes('INSERT INTO alan_memory_episodes')
          || sql.includes('INSERT INTO alan_memory_affective_traces')
          || sql.includes('INSERT INTO alan_memory_commitments')
        );
    });
    expect(hasStructuredInsert).toBe(false);

    const stats = store.getPersistStats();
    expect(stats.flushAttempts).toBeGreaterThanOrEqual(1);
    expect(stats.flushSuccesses).toBeGreaterThanOrEqual(1);
    expect(stats.flushRuns).toBeGreaterThanOrEqual(1);
    expect(stats.flushRuns).toBe(stats.flushSuccesses);
    expect(stats.noOpSkips).toBeGreaterThanOrEqual(1);
    expect(stats.factsUpserts).toBe(0);
    expect(stats.episodesUpserts).toBe(0);
    expect(stats.affectiveUpserts).toBe(0);
    expect(stats.commitmentsUpserts).toBe(0);
  });

  it('records persist errors in stats for failed PG sync runs', async () => {
    const store = new StructuredMemoryPgStore('ws-error');
    await store.preload();
    queryMock.mockClear();

    store.upsertFact('user.name', 'Failure', {
      updatedAt: '2026-03-03T10:00:00.000Z',
      source: 'error-test',
    });
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    const stats = store.getPersistStats();
    expect(stats.flushAttempts).toBeGreaterThanOrEqual(1);
    expect(stats.flushSuccesses).toBe(0);
    expect(stats.flushRuns).toBe(0);
    expect(stats.flushErrors).toBeGreaterThanOrEqual(1);
    expect(stats.flushAttempts).toBeGreaterThanOrEqual(stats.flushErrors);
    expect(stats.lastErrorAt).not.toBeNull();
    expect(stats.lastErrorMessage).toContain('forced persist failure');
  });

  it('resets persist stats to initial zero state', async () => {
    const store = new StructuredMemoryPgStore('ws-error');
    await store.preload();
    queryMock.mockClear();

    store.upsertFact('user.name', 'Failure', {
      updatedAt: '2026-03-03T10:00:00.000Z',
      source: 'error-test',
    });
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    const before = store.getPersistStats();
    expect(before.flushAttempts).toBeGreaterThanOrEqual(1);
    expect(before.flushErrors).toBeGreaterThanOrEqual(1);

    const after = store.resetPersistStats();
    expect(after.flushAttempts).toBe(0);
    expect(after.flushSuccesses).toBe(0);
    expect(after.flushRuns).toBe(0);
    expect(after.noOpSkips).toBe(0);
    expect(after.flushErrors).toBe(0);
    expect(after.lastErrorAt).toBeNull();
    expect(after.lastErrorMessage).toBeNull();
    expect(after.factsUpserts).toBe(0);
    expect(after.factsDeletes).toBe(0);
    expect(after.episodesUpserts).toBe(0);
    expect(after.episodesDeletes).toBe(0);
    expect(after.affectiveUpserts).toBe(0);
    expect(after.affectiveDeletes).toBe(0);
    expect(after.commitmentsUpserts).toBe(0);
    expect(after.commitmentsDeletes).toBe(0);
  });

  it('sanitizes and truncates persist error message before exposing stats', async () => {
    const store = new StructuredMemoryPgStore('ws-error-secret');
    await store.preload();
    queryMock.mockClear();

    store.upsertFact('user.name', 'Failure', {
      updatedAt: '2026-03-03T10:00:00.000Z',
      source: 'error-test',
    });
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    const stats = store.getPersistStats();
    expect(stats.flushErrors).toBeGreaterThanOrEqual(1);
    expect(stats.lastErrorMessage).toContain('token=[redacted]');
    expect(stats.lastErrorMessage).toContain('password=[redacted]');
    expect(stats.lastErrorMessage).toContain('api_key=[redacted]');
    expect(stats.lastErrorMessage).not.toContain('abc123');
    expect(stats.lastErrorMessage).not.toContain('hunter2');
    expect(stats.lastErrorMessage).not.toContain('xyz999');
    expect((stats.lastErrorMessage ?? '').length).toBeLessThanOrEqual(240);
  });
});
