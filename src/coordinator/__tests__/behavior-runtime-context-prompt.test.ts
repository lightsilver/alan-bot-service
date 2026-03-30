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
  it('formats a concise human-readable block', () => {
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

    const block = buildBehaviorRuntimePromptContext(snapshot, 'en');

    expect(block).toContain('Behavior Runtime Context');
    expect(block).toContain('effective relationship level: 4');
    expect(block).toContain('installed skills: writing-assistant');
    expect(block).toContain('turn count: 12');
    expect(block).toContain('await contract: active open_question toward user');
    expect(block).toContain('rupture load: 6');
    expect(block).toContain('trust score: 82');
    expect(block).toContain('expressivity: 71');
    expect(block).toContain('active turn goals: repair_bid');
    expect(block).toContain('current emotion tags: hurt=10');
    expect(block).toContain('threshold overrides: reply_length_soft_cap=2');
  });
});

describe('assemble with behaviorRuntimeContext', () => {
  it('includes the behavior runtime context block in the system prompt', () => {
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

    const behaviorRuntimeContext = buildBehaviorRuntimePromptContext(snapshot, 'en');

    const result = assemble(makeParams({ behaviorRuntimeContext }));

    expect(result.system).toContain('Behavior Runtime Context');
    expect(result.system).toContain('effective relationship level: 4');
    expect(result.system).toContain('installed skills: writing-assistant');
    expect(result.system).toContain('turn count: 12');
    expect(result.system).toContain('await contract: active');
  });
});
