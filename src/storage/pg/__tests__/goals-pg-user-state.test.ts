import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import {
  loadGoalState,
  readGoalStateFromFile,
  saveGoalState,
} from '../goals-pg.js';

let workspacePath: string;

const makeUserState = (primaryGoalId: string) => ({
  active: {
    source: 'baseline' as const,
    primary_goal_id: primaryGoalId,
  },
  progress: {},
  audit_log: [],
});

describe('goals-pg user state', () => {
  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-goals-pg-'));
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('uses alan_goal_user_state as the canonical per-user goal store', async () => {
    clawtiQueryMock.mockImplementation(async (text: string) => {
      if (text.includes('FROM clawti.alan_goal_user_state')) {
        return [
          {
            user_id: 'user-a',
            state: makeUserState('goal-a'),
          },
          {
            user_id: 'user-b',
            state: makeUserState('goal-b'),
          },
        ];
      }
      return [];
    });

    const state = await loadGoalState({
      workspaceKey: 'ws-1',
      workspacePath,
    });

    expect(state.users['user-a']?.active.primary_goal_id).toBe('goal-a');
    expect(state.users['user-b']?.active.primary_goal_id).toBe('goal-b');
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('FROM clawti.alan_goal_user_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_goal_user_state'),
      ),
    ).toBe(false);
  });

  it('hydrates legacy workspace blob state into per-user rows when user rows are absent', async () => {
    clawtiQueryMock.mockImplementation(async (text: string) => {
      if (text.includes('FROM clawti.alan_goal_user_state')) {
        return [];
      }
      return [];
    });
    clawtiQueryOneMock.mockImplementation(async (text: string) => {
      if (text.includes('SELECT state FROM clawti.alan_goal_state')) {
        return {
          state: {
            users: {
              'user-a': makeUserState('goal-a'),
            },
          },
        };
      }
      return null;
    });

    const state = await loadGoalState({
      workspaceKey: 'ws-1',
      workspacePath,
    });

    expect(state.users['user-a']?.active.primary_goal_id).toBe('goal-a');
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_goal_user_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_goal_user_state'),
      ),
    ).toBe(false);
    expect(readGoalStateFromFile(workspacePath).users['user-a']?.active.primary_goal_id).toBe('goal-a');
  });

  it('persists different users into separate alan_goal_user_state rows', async () => {
    await saveGoalState(
      {
        workspaceKey: 'ws-1',
        workspacePath,
      },
      {
        users: {
          'user-a': makeUserState('goal-a'),
          'user-b': makeUserState('goal-b'),
        },
      },
    );

    const upserts = clawtiQueryMock.mock.calls.filter((call) =>
      String(call[0]).includes('INSERT INTO clawti.alan_goal_user_state'),
    );

    expect(upserts).toHaveLength(2);
    expect(
      upserts.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-a',
      ),
    ).toBe(true);
    expect(
      upserts.some((call) =>
        Array.isArray(call[1]) && call[1][0] === 'ws-1' && call[1][1] === 'user-b',
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_goal_state'),
      ),
    ).toBe(false);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_goal_user_state'),
      ),
    ).toBe(false);
  });
});
