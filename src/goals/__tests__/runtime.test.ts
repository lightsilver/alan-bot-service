import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GoalRuntimeStore, resolveGoalUserId } from '../runtime.js';

let tmpDir: string;

function seedConfig(workspacePath: string): void {
  const internal = path.join(workspacePath, 'internal');
  const longHint = 'l'.repeat(400);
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
          prompt_guidance: {
            en: 'Encourage kind pet interaction with gentle practical suggestions.',
            zh: '温和引导用户与宠物建立日常互动。',
          },
          proactive: {
            priority_bias_by_type: {
              emotion: 1.5,
            },
          },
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
          prompt_guidance: {
            en: 'If appropriate, softly surface optional virtual gifts without pressure.',
          },
          proactive: {
            priority_bias_by_type: {
              idle: 0.8,
            },
            suppress_types: ['night_checkin'],
          },
          completion: [
            {
              type: 'purchase_within_days',
            },
          ],
          on_complete: { action: 'disable_secondary' },
        },
        retired_goal: {
          id: 'retired_goal',
          enabled: false,
          confidence_threshold: 0.7,
          completion: [],
          on_complete: { action: 'none' },
        },
        default_only_goal: {
          id: 'default_only_goal',
          enabled: true,
          confidence_threshold: 0.7,
          prompt_guidance: {
            default: 'Use companionship-first framing in every proactive message.',
          },
          completion: [],
          on_complete: { action: 'none' },
        },
        long_hint_goal: {
          id: 'long_hint_goal',
          enabled: true,
          confidence_threshold: 0.7,
          prompt_guidance: longHint,
          completion: [],
          on_complete: { action: 'none' },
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
    expect(r2.transition?.reason).toBe('primary_completed_switch_to_baseline');
    expect(r2.transition?.details?.goal_id).toBe('pet_bonding');

    const state = store.getUserState('user-1');
    expect(state.active.source).toBe('baseline');
    expect(state.active.primary_goal_id).toBe('school_crush');
    expect(state.last_audit?.reason).toBe('primary_completed_switch_to_baseline');
    expect(state.audit_log.length).toBeGreaterThanOrEqual(2);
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
    expect(state.last_audit?.reason).toBe('secondary_completed_disabled');
  });

  it('swaps mission primary/secondary and writes audit log entry', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-3', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });

    const swapped = store.swapMissionGoals('user-3');
    expect(swapped.swapped).toBe(true);
    expect(swapped.state.active.primary_goal_id).toBe('upsell_gift');
    expect(swapped.state.active.secondary_goal_id).toBe('pet_bonding');
    expect(swapped.transition?.reason).toBe('mission_swapped');

    const state = store.getUserState('user-3');
    expect(state.active.primary_goal_id).toBe('upsell_gift');
    expect(state.active.secondary_goal_id).toBe('pet_bonding');
    expect(state.last_audit?.reason).toBe('mission_swapped');
  });

  it('returns swapped=false when no mission secondary goal exists', () => {
    const store = new GoalRuntimeStore(tmpDir);
    const result = store.swapMissionGoals('user-4');

    expect(result.swapped).toBe(false);
    expect(result.state.active.source).toBe('baseline');
  });

  it('returns filtered and latest-first audit records with limit', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-5', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });
    store.swapMissionGoals('user-5');
    store.clearMission('user-5');

    const filtered = store.getUserAudit('user-5', {
      reason: 'mission_swapped',
      limit: 5,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.reason).toBe('mission_swapped');

    const limited = store.getUserAudit('user-5', { limit: 2 });
    expect(limited).toHaveLength(2);
    // latest-first: clear happens after swap
    expect(limited[0]?.reason).toBe('mission_cleared');
  });

  it('rejects mission set when goal id is not defined in config', () => {
    const store = new GoalRuntimeStore(tmpDir);
    expect(() => store.setMission('user-6', {
      primary_goal_id: 'unknown_goal',
      secondary_goal_id: 'upsell_gift',
    })).toThrow('primary_goal_id "unknown_goal" is not defined in goals config');
  });

  it('rejects mission set when goal id is disabled in config', () => {
    const store = new GoalRuntimeStore(tmpDir);
    expect(() => store.setMission('user-7', {
      primary_goal_id: 'retired_goal',
      secondary_goal_id: 'upsell_gift',
    })).toThrow('primary_goal_id "retired_goal" is disabled');
  });

  it('self-heals invalid mission state to baseline and records audit', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'internal', 'goals-state.json'),
      JSON.stringify({
        users: {
          'user-invalid': {
            active: {
              source: 'mission',
              primary_goal_id: 'unknown_goal',
              secondary_goal_id: 'upsell_gift',
            },
            mission: {
              primary_goal_id: 'unknown_goal',
              secondary_goal_id: 'upsell_gift',
            },
            progress: {},
            audit_log: [],
          },
        },
      }, null, 2),
      'utf-8',
    );

    const store = new GoalRuntimeStore(tmpDir);
    const state = store.getUserState('user-invalid');

    expect(state.active.source).toBe('baseline');
    expect(state.active.primary_goal_id).toBe('school_crush');
    expect(state.mission).toBeUndefined();
    expect(state.last_audit?.reason).toBe('mission_invalid_reset_to_baseline');
    expect(String(state.last_audit?.details?.error ?? '')).toContain('unknown_goal');

    const audit = store.getUserAudit('user-invalid', {
      reason: 'mission_invalid_reset_to_baseline',
      limit: 5,
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.reason).toBe('mission_invalid_reset_to_baseline');
  });

  it('builds active proactive influence from primary and secondary goals', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-3', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });

    const influence = store.getActiveProactiveInfluence('user-3', 'en');
    expect(influence.user_id).toBe('user-3');
    expect(influence.source).toBe('mission');
    expect(influence.primary_goal_id).toBe('pet_bonding');
    expect(influence.secondary_goal_id).toBe('upsell_gift');
    expect(influence.primary_prompt_hint).toContain('kind pet interaction');
    expect(influence.secondary_prompt_hint).toContain('virtual gifts');
    expect(influence.priority_bias_by_type.emotion).toBe(1.5);
    expect(influence.priority_bias_by_type.idle).toBe(0.4);
    expect(influence.suppress_types).toContain('night_checkin');
  });

  it('resolves prompt guidance by configured language', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-4', {
      primary_goal_id: 'pet_bonding',
    });

    const zhInfluence = store.getActiveProactiveInfluence('user-4', 'zh');
    expect(zhInfluence.primary_prompt_hint).toBe('温和引导用户与宠物建立日常互动。');
  });

  it('falls back to default prompt guidance and truncates long hints', () => {
    const store = new GoalRuntimeStore(tmpDir);
    store.setMission('user-5', {
      primary_goal_id: 'default_only_goal',
      secondary_goal_id: 'long_hint_goal',
    });

    const influence = store.getActiveProactiveInfluence('user-5', 'ja');
    expect(influence.primary_prompt_hint).toBe(
      'Use companionship-first framing in every proactive message.',
    );
    expect(influence.secondary_prompt_hint).toBeDefined();
    expect(influence.secondary_prompt_hint?.length).toBe(280);
    expect(influence.secondary_prompt_hint).toBe('l'.repeat(280));
  });

  it('resolveGoalUserId prefers client_id and falls back to goal_user_id', () => {
    expect(resolveGoalUserId({
      client_id: 'client-007',
      goal_user_id: 'goal-fallback',
    })).toBe('client-007');
    expect(resolveGoalUserId({
      goal_user_id: 'goal-only',
    })).toBe('goal-only');
    expect(resolveGoalUserId({})).toBe('default');
  });
});
