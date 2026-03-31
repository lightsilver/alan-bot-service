import { describe, expect, it } from 'vitest';
import { assemble } from '../prompt-assembler.js';
import { buildBehaviorRuntimePromptContext, buildFullPathContextSnapshot } from '../full-path-context.js';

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

function makeParams(overrides: Record<string, unknown> = {}) {
  return {
    systemPrompt: 'You are a test character.',
    soulMd: '',
    mesExample: '',
    constantWI: [],
    impulseMd: '',
    emotionNarrative: 'Feeling quiet happiness.',
    activatedWI: [],
    chatHistory: [{ role: 'user', content: 'hello' }],
    postHistoryInstructions: '',
    language: 'en' as const,
    ...overrides,
  };
}

describe('buildBehaviorRuntimePromptContext', () => {
  it('emits conditional prose lines based on noteworthy values', () => {
    const snapshot = buildFullPathContextSnapshot({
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
          rupture_load: 18,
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

    const block = buildBehaviorRuntimePromptContext(snapshot, 'en');

    expect(block).toContain('Behavior runtime supplement');
    expect(block).toContain('rupture_load=18');
    expect(block).toContain('prioritize repair');
    expect(block).toContain('Turn goals: repair_bid');
    expect(block).toContain('Await contract active (open_question)');
    expect(block).toContain('reply_length_soft_cap=2');
    expect(block).toContain('Personality leans expressive');
    expect(block).toContain('turn 12');
  });

  it('emits effective_level when request overlay relationship has it', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        relationship: { effective_level: 3, warmth_boosted: true },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 0,
          awaiting_reply_from: 'none',
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Effective relationship level: 3');

    const zhBlock = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zhBlock).toContain('有效关系等级：3');
  });

  it('emits explicit emotion dial values when request overlay carries them', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        relationship: { effective_level: 3, warmth_boosted: true },
        emotion_dials: { intensity: 72, resilience: 35, expressiveness: 81, restraint: 24 },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 0,
          awaiting_reply_from: 'none',
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        cognitive_modifiers: [],
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Emotion dials: intensity=72, resilience=35, expressiveness=81, restraint=24');

    const zhBlock = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zhBlock).toContain('情绪旋钮：intensity=72、resilience=35、expressiveness=81、restraint=24');
  });

  it('emits installed skills and active scenario when request overlay carries them', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        relationship: { effective_level: 3, warmth_boosted: true },
        installed_skills: ['writing-assistant', 'cooking'],
        active_scenario: { id: 'date-together', name: 'date-together' },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 2,
          awaiting_reply_from: 'user',
          cadence_baseline_hours: 6,
          interaction_momentum: 35,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Installed skills: writing-assistant, cooking');
    expect(enBlock).toContain('Active scenario: date-together');

    const zhBlock = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zhBlock).toContain('已安装技能：writing-assistant、cooking');
    expect(zhBlock).toContain('当前场景：date-together');
  });

  it('emits temporal pacing hints when awaiting reply and momentum are active', () => {
    const snapshot = buildFullPathContextSnapshot({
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
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Awaiting reply from: user');
    expect(enBlock).toContain('Interaction momentum: 42');
  });

  it('emits cognitive modifiers when runtime state carries them', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 1,
          awaiting_reply_from: 'none',
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        cognitive_modifiers: [
          { tag: 'honeymoon_phase', intensity: 65, ttl_hours: 12 },
          { tag: 'feeling_ignored', intensity: 40, ttl_hours: 6 },
        ],
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Cognitive modifiers: honeymoon_phase(65), feeling_ignored(40)');

    const zhBlock = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zhBlock).toContain('认知修饰器：honeymoon_phase(65)、feeling_ignored(40)');
  });

  it('emits creator_adult domain extensions when present', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 1,
          awaiting_reply_from: 'none',
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        domain_extensions: {
          creator_adult: {
            intimacy_score: 45,
            sexual_tension: 38,
            intimate_openness: 52,
            erotic_confidence: 34,
          },
        },
        cognitive_modifiers: [],
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const enBlock = buildBehaviorRuntimePromptContext(snapshot, 'en');
    expect(enBlock).toContain('Adult domain state: intimacy=45, tension=38, openness=52, confidence=34');

    const zhBlock = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(zhBlock).toContain('成人域状态：亲密度=45、张力=38、开放度=52、自信=34');
  });

  it('omits lines when values are below thresholds', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 0,
          awaiting_reply_from: 'none',
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          trust_score: 60,
          rupture_load: 5,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const block = buildBehaviorRuntimePromptContext(snapshot, 'en');

    expect(block).toContain('Behavior runtime supplement');
    expect(block).not.toContain('rupture');
    expect(block).not.toContain('trust');
    expect(block).not.toContain('Await');
    expect(block).not.toContain('Turn goals');
    expect(block).not.toContain('expressive');
    expect(block).not.toContain('Installed skills');
    expect(block).not.toContain('Active scenario');
    expect(block).not.toContain('Awaiting reply from');
    expect(block).not.toContain('Interaction momentum');
    expect(block).not.toContain('Cognitive modifiers');
    expect(block).not.toContain('Adult domain state');
  });

  it('emits zh locale output', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 5,
          awaiting_reply_from: 'user',
          cadence_baseline_hours: 6,
          interaction_momentum: 10,
        },
        relationship_profile: {
          trust_score: 30,
          rupture_load: 15,
          familiarity_score: 50,
          safety_score: 80,
          attachment_score: 50,
          initiative_habit: 20,
          power_dynamic: 50,
        },
        personality_profile: {
          expressivity: 50,
          inhibition: 50,
          initiative: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
    });

    const block = buildBehaviorRuntimePromptContext(snapshot, 'zh');

    expect(block).toContain('行为运行时补充');
    expect(block).toContain('rupture_load=15');
    expect(block).toContain('trust=30');
  });
});

describe('assemble with behaviorRuntimeContext', () => {
  it('includes the behavior runtime context block in the system prompt L3', () => {
    const snapshot = buildFullPathContextSnapshot({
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
          rupture_load: 18,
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

    const behaviorRuntimeContext = buildBehaviorRuntimePromptContext(snapshot, 'en');
    const result = assemble(makeParams({ behaviorRuntimeContext }));

    expect(result.system).toContain('Behavior runtime supplement');
    expect(result.system).toContain('rupture_load=18');
    expect(result.system).toContain('Await contract active');
  });
});
