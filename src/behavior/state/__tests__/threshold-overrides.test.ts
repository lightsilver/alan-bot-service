import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../types.js';
import { deriveThresholdOverrides, refreshThresholdOverrides } from '../threshold-overrides.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T10:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 6,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 50,
      trust_score: 60,
      attachment_score: 40,
      safety_score: 60,
      initiative_habit: 20,
      rupture_load: 10,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 50,
      inhibition: 50,
      expressivity: 50,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 0,
      arousal: 20,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

describe('threshold override manager', () => {
  it('derives sparse higher-friction initiative thresholds for strained state', () => {
    const state = makeState();
    state.relationship_profile.safety_score = 34;
    state.relationship_profile.rupture_load = 48;
    state.temporal_context.interaction_momentum = 12;
    state.current_emotion_state.sparse_tags.anxiety = 42;

    const overrides = deriveThresholdOverrides(state);

    expect(overrides.trigger_initiative).toBeGreaterThan(0);
    expect(overrides.trigger_protest).toBeLessThan(0);
    expect(overrides.trigger_closure).toBeLessThan(0);
  });

  it('derives a warmer initiative override for steady high-trust momentum', () => {
    const state = makeState();
    state.relationship_profile.trust_score = 88;
    state.relationship_profile.safety_score = 84;
    state.temporal_context.interaction_momentum = 72;

    const overrides = deriveThresholdOverrides(state);

    expect(overrides.trigger_initiative).toBeLessThan(0);
    expect(overrides.trigger_protest ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('keeps the override map sparse and clamps values to the allowed range', () => {
    const state = makeState();
    state.relationship_profile.safety_score = 0;
    state.relationship_profile.rupture_load = 100;
    state.temporal_context.interaction_momentum = 0;
    state.current_emotion_state.sparse_tags.anxiety = 100;
    state.current_emotion_state.sparse_tags.hurt = 100;

    const overrides = deriveThresholdOverrides(state);

    expect(Object.values(overrides).every((value) => value >= -30 && value <= 30)).toBe(true);
    expect(Object.keys(overrides).length).toBeGreaterThan(0);
  });

  it('high attachment_need lowers trigger_protest threshold (easier to protest)', () => {
    const base = makeState();
    base.relationship_profile.rupture_load = 30;
    base.current_emotion_state.sparse_tags.hurt = 30;
    const baseOverrides = deriveThresholdOverrides(base);

    const highAttachment = makeState();
    highAttachment.relationship_profile.rupture_load = 30;
    highAttachment.current_emotion_state.sparse_tags.hurt = 30;
    highAttachment.personality_profile.attachment_need = 80;
    const highOverrides = deriveThresholdOverrides(highAttachment);

    expect(highOverrides.trigger_protest ?? 0).toBeLessThan(baseOverrides.trigger_protest ?? 0);
  });

  it('high conflict_reactivity lowers trigger_protest and raises trigger_closure', () => {
    const base = makeState();
    base.relationship_profile.rupture_load = 30;
    base.current_emotion_state.sparse_tags.hurt = 30;
    const baseOverrides = deriveThresholdOverrides(base);

    const highReactivity = makeState();
    highReactivity.relationship_profile.rupture_load = 30;
    highReactivity.current_emotion_state.sparse_tags.hurt = 30;
    highReactivity.personality_profile.conflict_reactivity = 80;
    const highOverrides = deriveThresholdOverrides(highReactivity);

    expect(highOverrides.trigger_protest ?? 0).toBeLessThan(baseOverrides.trigger_protest ?? 0);
    expect(highOverrides.trigger_closure ?? 0).toBeGreaterThan(baseOverrides.trigger_closure ?? 0);
  });

  it('low conflict_reactivity raises trigger_protest and lowers trigger_closure', () => {
    const base = makeState();
    base.relationship_profile.rupture_load = 30;
    base.current_emotion_state.sparse_tags.hurt = 30;
    const baseOverrides = deriveThresholdOverrides(base);

    const lowReactivity = makeState();
    lowReactivity.relationship_profile.rupture_load = 30;
    lowReactivity.current_emotion_state.sparse_tags.hurt = 30;
    lowReactivity.personality_profile.conflict_reactivity = 20;
    const lowOverrides = deriveThresholdOverrides(lowReactivity);

    expect(lowOverrides.trigger_protest ?? 0).toBeGreaterThan(baseOverrides.trigger_protest ?? 0);
    expect(lowOverrides.trigger_closure ?? 0).toBeLessThan(baseOverrides.trigger_closure ?? 0);
  });

  it('writes the derived sparse map back into runtime state', () => {
    const state = makeState();
    state.relationship_profile.safety_score = 34;
    state.relationship_profile.rupture_load = 48;

    const result = refreshThresholdOverrides(state);

    expect(result.next_state.threshold_overrides).toEqual(deriveThresholdOverrides(state));
    expect(result.debug.keys.length).toBeGreaterThan(0);
  });
});
