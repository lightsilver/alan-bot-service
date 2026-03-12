import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlanConfig } from '../../../types/actions.js';

const advisoryLockKeys: string[] = [];

const mockClient = {
  query: vi.fn(async (text: string, params?: unknown[]) => {
    if (text.includes('pg_try_advisory_lock')) {
      advisoryLockKeys.push(String(params?.[0] ?? ''));
      return { rows: [{ acquired: true }] };
    }
    return { rows: [] };
  }),
  release: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
};

const mockPool = {
  connect: vi.fn(async () => mockClient),
};

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: vi.fn(),
  clawtiQueryOne: vi.fn(),
  getClawtiPool: () => mockPool,
}));

import { ClawtiEngine } from '../clawti-engine.js';

function defer<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('clawti-engine concurrency', () => {
  beforeEach(() => {
    advisoryLockKeys.length = 0;
    mockClient.query.mockClear();
    mockClient.release.mockClear();
    mockClient.on.mockClear();
    mockClient.off.mockClear();
    mockPool.connect.mockClear();
  });

  it('allows different users on one workspace to run concurrently through different execution scope keys', async () => {
    const engine = new ClawtiEngine({} as AlanConfig);
    (engine as unknown as {
      ensureWorkspacePackageFiles: (workspaceKey: string, workspacePath: string) => Promise<void>;
    }).ensureWorkspacePackageFiles = vi.fn().mockResolvedValue(undefined);

    const releaseA = defer<void>();
    const releaseB = defer<void>();
    const started: string[] = [];

    const taskA = (engine as unknown as {
      withWorkspaceLease: (
        input: { workspaceKey: string; userId: string; requestKey: string },
        handler: (workspacePath: string) => Promise<string>,
      ) => Promise<string>;
    }).withWorkspaceLease(
      { workspaceKey: 'ws-1', userId: 'user-a', requestKey: 'req-a' },
      async (workspacePath) => {
        started.push(`a:${workspacePath}`);
        await releaseA.promise;
        return workspacePath;
      },
    );

    const taskB = (engine as unknown as {
      withWorkspaceLease: (
        input: { workspaceKey: string; userId: string; requestKey: string },
        handler: (workspacePath: string) => Promise<string>,
      ) => Promise<string>;
    }).withWorkspaceLease(
      { workspaceKey: 'ws-1', userId: 'user-b', requestKey: 'req-b' },
      async (workspacePath) => {
        started.push(`b:${workspacePath}`);
        await releaseB.promise;
        return workspacePath;
      },
    );

    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    expect(started).toHaveLength(2);

    releaseA.resolve();
    releaseB.resolve();
    const [pathA, pathB] = await Promise.all([taskA, taskB]);

    expect(pathA).toContain('/ws-1/user-a/req-a');
    expect(pathB).toContain('/ws-1/user-b/req-b');
    expect(new Set(advisoryLockKeys).size).toBe(2);
    expect(advisoryLockKeys.every((key) => key.includes('ws-1'))).toBe(true);
    expect(advisoryLockKeys.some((key) => key.includes('user-a'))).toBe(true);
    expect(advisoryLockKeys.some((key) => key.includes('user-b'))).toBe(true);
  });

  it('still serializes overlapping requests for the same user', async () => {
    const engine = new ClawtiEngine({} as AlanConfig);
    (engine as unknown as {
      ensureWorkspacePackageFiles: (workspaceKey: string, workspacePath: string) => Promise<void>;
    }).ensureWorkspacePackageFiles = vi.fn().mockResolvedValue(undefined);

    const releaseA = defer<void>();
    const started: string[] = [];

    const taskA = (engine as unknown as {
      withWorkspaceLease: (
        input: { workspaceKey: string; userId: string; requestKey: string },
        handler: (workspacePath: string) => Promise<string>,
      ) => Promise<string>;
    }).withWorkspaceLease(
      { workspaceKey: 'ws-1', userId: 'user-a', requestKey: 'req-a' },
      async (workspacePath) => {
        started.push(`a:${workspacePath}`);
        await releaseA.promise;
        return workspacePath;
      },
    );

    const taskB = (engine as unknown as {
      withWorkspaceLease: (
        input: { workspaceKey: string; userId: string; requestKey: string },
        handler: (workspacePath: string) => Promise<string>,
      ) => Promise<string>;
    }).withWorkspaceLease(
      { workspaceKey: 'ws-1', userId: 'user-a', requestKey: 'req-b' },
      async (workspacePath) => {
        started.push(`b:${workspacePath}`);
        return workspacePath;
      },
    );

    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    expect(started).toHaveLength(1);
    expect(started[0]).toContain('/ws-1/user-a/req-a');

    releaseA.resolve();
    const [, pathB] = await Promise.all([taskA, taskB]);

    expect(pathB).toContain('/ws-1/user-a/req-b');
    expect(started).toHaveLength(2);
  });
});
