import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GoalRuntimeStore } from '../runtime.js';

let tmpDir: string;

function seedConfig(workspacePath: string): void {
  const internal = path.join(workspacePath, 'internal');
  fs.mkdirSync(internal, { recursive: true });

  fs.writeFileSync(
    path.join(internal, 'extensions.json'),
    JSON.stringify({
      goal_system: {
        baseline: {
          primary_goal_id: 'school_crush',
        },
      },
    }, null, 2),
    'utf-8',
  );

  fs.writeFileSync(
    path.join(internal, 'goals.json'),
    JSON.stringify({
      purchase_window_days: 7,
      goals: {
        school_crush: {
          id: 'school_crush',
          enabled: true,
          confidence_threshold: 0.7,
          completion: [],
          on_complete: { action: 'none' },
        },
        pet_bonding: {
          id: 'pet_bonding',
          enabled: true,
          confidence_threshold: 0.7,
          completion: [
            {
              type: 'event_count',
              event: 'pet_positive_interaction',
              min_count: 2,
            },
          ],
          on_complete: { action: 'switch_to_baseline' },
        },
        upsell_gift: {
          id: 'upsell_gift',
          enabled: true,
          confidence_threshold: 0.7,
          completion: [
            {
              type: 'purchase_within_days',
            },
          ],
          on_complete: { action: 'disable_secondary' },
        },
      },
    }, null, 2),
    'utf-8',
  );
}

describe('GoalRuntimeStore', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-goal-runtime-'));
    seedConfig(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('switches mission back to baseline when primary goal reaches confidence threshold', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-1', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });

    const t1 = new Date('2026-03-04T10:00:00.000Z').toISOString();
    const r1 = store.applyEvent('user-1', {
      trigger: 'user_message',
      timestamp: t1,
      metadata: { goal_event: 'pet_positive_interaction' },
    });
    expect(r1.switched_to_baseline).toBe(false);

    const t2 = new Date('2026-03-04T10:05:00.000Z').toISOString();
    const r2 = store.applyEvent('user-1', {
      trigger: 'user_message',
      timestamp: t2,
      metadata: { goal_event: 'pet_positive_interaction' },
    });

    expect(r2.switched_to_baseline).toBe(true);

    const state = store.getUserState('user-1');
    expect(state.active.source).toBe('baseline');
    expect(state.active.primary_goal_id).toBe('school_crush');
  });

  it('disables commercial secondary goal when purchase occurs within default 7-day window', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-2', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });

    const now = new Date('2026-03-04T12:00:00.000Z').toISOString();
    const result = store.applyEvent('user-2', {
      trigger: 'user_message',
      timestamp: now,
      metadata: {
        goal_event: 'purchase',
        purchase_at: now,
      },
    });

    expect(result.secondary_disabled).toBe(true);

    const state = store.getUserState('user-2');
    expect(state.active.source).toBe('mission');
    expect(state.active.primary_goal_id).toBe('pet_bonding');
    expect(state.active.secondary_goal_id).toBeUndefined();
    expect(state.progress.upsell_gift?.completed).toBe(true);
    expect(state.progress.upsell_gift?.confidence).toBeGreaterThanOrEqual(0.7);
  });
});
