import { describe, expect, it } from 'vitest';
import { buildFullPathContextSnapshot, buildBehaviorRuntimePromptContext } from '../full-path-context.js';

const validAwaitContract = {
  status: 'active' as const,
  target: 'user' as const,
  kind: 'open_question',
  urgency: 1,
  response_weight: 0.2,
  temporal_bounds: {
    created_at: '2026-03-31T10:00:00.000Z',
    soft_expires_at: '2026-03-31T16:00:00.000Z',
    hard_expires_at: '2026-04-01T10:00:00.000Z',
    sleep_pause_enabled: true,
  },
  breach_penalty: {
    rupture_weight: 'low' as const,
    safety_weight: 'low' as const,
  },
};

describe('buildFullPathContextSnapshot', () => {
  it('builds a minimal snapshot from request overlay and runtime state', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        relationship: { effective_level: 4, warmth_boosted: true },
        installed_skills: ['writing-assistant'],
        active_scenario: { slug: 'date-together', remaining_messages: 3 },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 12,
          awaiting_reply_from: 'user',
          cadence_baseline_hours: 6,
          interaction_momentum: 42,
        },
        relationship_profile: {
          trust_score: 82,
          rupture_load: 6,
          familiarity_score: 80,
          safety_score: 80,
          attachment_score: 70,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 71,
          inhibition: 29,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: ['repair_bid'] },
        current_emotion_state: { valence: 0.6, arousal: 0.4, sparse_tags: { hurt: 10 } },
        threshold_overrides: { reply_length_soft_cap: 2 },
        await_contract: validAwaitContract,
      },
    });

    expect(snapshot.temporal_context.turn_count).toBe(12);
    expect(snapshot.request_overlay.active_scenario?.slug).toBe('date-together');
    expect(snapshot.relationship_profile.trust_score).toBe(82);
    expect(snapshot.await_contract).toEqual(validAwaitContract);
  });

  it('uses defaults when runtime state is empty', () => {
    const snapshot = buildFullPathContextSnapshot({});

    expect(snapshot.temporal_context.turn_count).toBe(0);
    expect(snapshot.request_overlay.installed_skills).toEqual([]);
    expect(snapshot.request_overlay.emotion_dials_mode).toBe('none');
    expect(snapshot.await_contract).toEqual({ status: 'none' });
  });

  it('detects warmth boost bundle from emotion_dials presence', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        emotion_dials: { intensity: 75, resilience: 40, expressiveness: 80, restraint: 20 },
      },
    });

    expect(snapshot.request_overlay.emotion_dials_mode).toBe('warmth_boost_bundle');
  });

  it('preserves explicit emotion dials in the request overlay snapshot', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        emotion_dials: { intensity: 72, resilience: 35, expressiveness: 81, restraint: 24 },
      },
    });

    expect(snapshot.request_overlay.emotion_dials).toEqual({
      intensity: 72,
      resilience: 35,
      expressiveness: 81,
      restraint: 24,
    });
  });
});

describe('buildBehaviorRuntimePromptContext', () => {
  function makeSnapshot(overrides?: Partial<Parameters<typeof buildBehaviorRuntimePromptContext>[0]>) {
    return buildFullPathContextSnapshot({
      requestOverlay: {
        installed_skills: overrides?.request_overlay?.installed_skills ?? [],
        active_scenario: overrides?.request_overlay?.active_scenario ?? null,
      },
      runtimeState: {
        relationship_profile: overrides?.relationship_profile ?? {
          familiarity_score: 50, trust_score: 50, attachment_score: 50,
          safety_score: 80, initiative_habit: 20, rupture_load: 0, power_dynamic: 50,
        },
        personality_profile: overrides?.personality_profile ?? {
          initiative: 50, inhibition: 50, expressivity: 50,
          attachment_need: 50, boundary_sensitivity: 50, conflict_reactivity: 50,
        },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });
  }

  it('includes power_dynamic submissive guidance when pd < 35', () => {
    const snapshot = makeSnapshot({
      relationship_profile: {
        familiarity_score: 50, trust_score: 50, attachment_score: 50,
        safety_score: 80, initiative_habit: 20, rupture_load: 0, power_dynamic: 20,
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    const zh = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(en).toContain('submissive');
    expect(zh).toContain('从属');
  });

  it('includes initiative_habit guidance when initiative tendency is high', () => {
    const snapshot = makeSnapshot({
      relationship_profile: {
        familiarity_score: 50, trust_score: 50, attachment_score: 50,
        safety_score: 80, initiative_habit: 40, rupture_load: 0, power_dynamic: 50,
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    const zh = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(en).toContain('Initiative habit is high');
    expect(zh).toContain('主动习惯偏高');
  });

  it('includes power_dynamic dominant guidance when pd > 65', () => {
    const snapshot = makeSnapshot({
      relationship_profile: {
        familiarity_score: 50, trust_score: 50, attachment_score: 50,
        safety_score: 80, initiative_habit: 20, rupture_load: 0, power_dynamic: 80,
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(en).toContain('dominant');
  });

  it('includes high attachment_need guidance', () => {
    const snapshot = makeSnapshot({
      personality_profile: {
        initiative: 50, inhibition: 50, expressivity: 50,
        attachment_need: 80, boundary_sensitivity: 50, conflict_reactivity: 50,
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(en).toContain('attachment need');
  });

  it('includes conflict_reactivity guidance', () => {
    const snapshot = makeSnapshot({
      personality_profile: {
        initiative: 50, inhibition: 50, expressivity: 50,
        attachment_need: 50, boundary_sensitivity: 50, conflict_reactivity: 80,
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(en).toContain('conflict reactivity');
  });

  it('includes broader relationship, goal, emotion, and personality guidance when those fields are active', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        installed_skills: ['calendar'],
        active_scenario: { slug: 'rooftop-night' },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          awaiting_reply_from: 'user',
          turn_count: 8,
          cadence_baseline_hours: 6,
          interaction_momentum: 72,
        },
        relationship_profile: {
          familiarity_score: 82,
          trust_score: 78,
          attachment_score: 76,
          safety_score: 84,
          initiative_habit: 27,
          rupture_load: 3,
          power_dynamic: 61,
        },
        personality_profile: {
          initiative: 72,
          inhibition: 28,
          expressivity: 70,
          attachment_need: 74,
          boundary_sensitivity: 68,
          conflict_reactivity: 72,
        },
        goal_stack: {
          domain_goals: ['maintain_engagement'],
          character_goals: ['keep_thread_alive'],
          turn_goals: ['invite_small_follow_up'],
        },
        current_emotion_state: {
          valence: 0.7,
          arousal: 68,
          sparse_tags: { anxiety: 18 },
        },
        cognitive_modifiers: [{ tag: 'feeling_ignored', intensity: 42, ttl_hours: 12 }],
        threshold_overrides: { trigger_initiative: -4 },
        await_contract: validAwaitContract,
      },
    });
    const zh = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zh).toContain('熟悉度较高');
    expect(zh).toContain('情感投入较高');
    expect(zh).toContain('域目标');
    expect(zh).toContain('角色目标');
    expect(zh).toContain('当前整体情绪偏正向');
    expect(zh).toContain('当前唤醒度偏高');
    expect(zh).toContain('人格主动性较高');
    expect(zh).toContain('人格抑制较低');
    expect(zh).toContain('边界敏感度较高');
  });

  it('includes installed_skills in prompt when present', () => {
    const snapshot = makeSnapshot({
      request_overlay: {
        installed_skills: ['cooking', 'writing'],
        active_scenario: null,
        emotion_dials_mode: 'none',
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(en).toContain('cooking');
    expect(en).toContain('writing');
  });

  it('includes active_scenario in prompt when present', () => {
    const snapshot = makeSnapshot({
      request_overlay: {
        installed_skills: [],
        active_scenario: { slug: 'coffee-date' },
        emotion_dials_mode: 'none',
      },
    });
    const en = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(en).toContain('coffee-date');
  });
});
