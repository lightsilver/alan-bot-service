import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harnessState = vi.hoisted(() => ({
  timestamps: [] as string[],
  workspacePath: '',
  doneResolver: null as (() => void) | null,
}));

vi.mock('../../server/engine.js', () => ({
  AlanEngine: class {
    async run(event: { timestamp: string }) {
      harnessState.timestamps.push(event.timestamp);
      return { reply: 'ok' };
    }
  },
}));

vi.mock('../../testing/local-env.js', () => ({
  applyRepoLocalEnv: () => {},
}));

vi.mock('../../card-import/index.js', () => ({
  importCard: async () => {},
}));

vi.mock('../../testkit/tmp-workspace.js', () => ({
  createTempWorkspace: () => harnessState.workspacePath,
  removeTempWorkspace: () => {
    harnessState.doneResolver?.();
  },
}));

vi.mock('../../storage/traces.js', () => ({
  TraceWriter: class {
    getRecent() {
      return [];
    }
  },
}));

describe('multi-turn-e2e harness timestamps', () => {
  const originalArgv = process.argv.slice();
  const originalEnv = { ...process.env };

  beforeEach(() => {
    harnessState.timestamps.length = 0;
    harnessState.doneResolver = null;
    harnessState.workspacePath = fs.mkdtempSync(
      path.join(os.tmpdir(), 'alan-multi-turn-e2e-'),
    );

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-21T09:19:44.665Z'));
    vi.resetModules();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((
      code?: string | number | null,
    ) => {
      throw new Error(`process.exit(${code ?? 0})`);
    });

    process.argv = [
      'node',
      'src/scripts/multi-turn-e2e.ts',
      '--output-dir',
      path.join(harnessState.workspacePath, 'out'),
    ];

    process.env.ALAN_S1_BASE_URL = 'http://s1.local';
    process.env.ALAN_S1_MODEL = 's1-test';
    process.env.ALAN_S1_API_KEY = 's1-key';
    process.env.ALAN_S2_BASE_URL = 'http://s2.local';
    process.env.ALAN_S2_MODEL = 's2-test';
    process.env.ALAN_S2_API_KEY = 's2-key';
  });

  afterEach(() => {
    process.argv = originalArgv.slice();
    process.env = { ...originalEnv };
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(harnessState.workspacePath, { force: true, recursive: true });
  });

  it('keeps scenario timestamps monotonic across a multi-scenario run', async () => {
    const done = new Promise<void>((resolve) => {
      harnessState.doneResolver = resolve;
    });

    const moduleSpecifier =
      new URL('../multi-turn-e2e.ts', import.meta.url).href +
      '?monotonic-regression';

    await import(/* @vite-ignore */ moduleSpecifier);
    await done;

    const eventTimes = harnessState.timestamps.map((timestamp) =>
      new Date(timestamp).getTime(),
    );

    expect(eventTimes).toHaveLength(15);

    for (let index = 1; index < eventTimes.length; index++) {
      expect(eventTimes[index]).toBeGreaterThanOrEqual(eventTimes[index - 1]);
    }
  });
});
