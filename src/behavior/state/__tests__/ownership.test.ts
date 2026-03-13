import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../types.js';
import {
  assertEmotionStateRanges,
  assertInvariants,
  assertOwnership,
  type StateOwner,
} from '../ownership.js';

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
      last_character_message_at: '2026-03-07T10:05:00.000Z',
      last_state_settled_at: '2026-03-07T10:05:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 81,
      attachment_score: 78,
      safety_score: 58,
      initiative_habit: 57,
      rupture_load: 28,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 18,
      inhibition: 82,
      expressivity: 34,
      attachment_need: 68,
      boundary_sensitivity: 62,
      conflict_reactivity: 27,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -26,
      arousal: 68,
      sparse_tags: { anxiety: 61, hurt: 36 },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function expectValidProtectedTransition(
  owner: StateOwner,
  mutate: (next: RuntimeState) => void,
): void {
  const before = makeState();
  const after = structuredClone(before);
  mutate(after);

  expect(() => {
    assertOwnership(before, after, owner);
    assertInvariants(before, after, owner);
  }).not.toThrow();
}

function expectInvalidProtectedTransition(
  owner: StateOwner,
  mutate: (next: RuntimeState) => void,
  message: RegExp | string,
): void {
  const before = makeState();
  const after = structuredClone(before);
  mutate(after);

  expect(() => {
    assertOwnership(before, after, owner);
    assertInvariants(before, after, owner);
  }).toThrow(message);
}

describe('runtime state ownership assertions', () => {
  it('allows event ingestion to update only turn_count and last_user_message_at', () => {
    expectValidProtectedTransition('event_ingestion', (next) => {
      next.temporal_context.turn_count = 13;
      next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
    });
  });

  it('rejects event ingestion when it mutates relationship fields', () => {
    expectInvalidProtectedTransition(
      'event_ingestion',
      (next) => {
        next.relationship_profile.trust_score = 85;
      },
      /relationship_profile\.trust_score/,
    );
  });

  it('rejects time_sync when it mutates initiative_habit', () => {
    expectInvalidProtectedTransition(
      'time_sync',
      (next) => {
        next.relationship_profile.initiative_habit = 60;
      },
      /relationship_profile\.initiative_habit/,
    );
  });

  it('rejects event_processor when it mutates attachment_score or familiarity_score', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.relationship_profile.attachment_score = 80;
        next.relationship_profile.familiarity_score = 74;
      },
      /relationship_profile\.(attachment_score|familiarity_score)/,
    );
  });

  it('allows cadence learner to update cadence_baseline_hours and rejects other owners touching it', () => {
    expectValidProtectedTransition('cadence_learner', (next) => {
      next.temporal_context.cadence_baseline_hours = 6;
    });

    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.temporal_context.cadence_baseline_hours = 6;
      },
      /temporal_context\.cadence_baseline_hours/,
    );
  });

  it('allows goal manager to update turn_goals and rejects other owners touching them', () => {
    expectValidProtectedTransition('goal_manager', (next) => {
      next.goal_stack.turn_goals = ['propose_public_dispatch'];
    });

    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.goal_stack.turn_goals = ['propose_public_dispatch'];
      },
      /goal_stack\.turn_goals/,
    );
  });

  it('allows threshold manager to update threshold_overrides and rejects other owners touching them', () => {
    expectValidProtectedTransition('threshold_manager', (next) => {
      next.threshold_overrides = { trigger_initiative: 8 };
    });

    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.threshold_overrides = { trigger_initiative: 8 };
      },
      /threshold_overrides/,
    );
  });

  it('rejects delivery_commit when it mutates last_user_message_at or relationship fields', () => {
    expectInvalidProtectedTransition(
      'delivery_commit',
      (next) => {
        next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
        next.relationship_profile.safety_score = 62;
      },
      /(temporal_context\.last_user_message_at|relationship_profile\.safety_score)/,
    );
  });

  it('rejects await state divergence between await_contract and awaiting_reply_from', () => {
    expectInvalidProtectedTransition(
      'await_contract_manager',
      (next) => {
        next.await_contract = {
          status: 'active',
          target: 'user',
          kind: 'emotional_bid',
          urgency: 3,
          response_weight: 0.7,
          temporal_bounds: {
            created_at: '2026-03-07T10:10:00.000Z',
            soft_expires_at: '2026-03-07T12:10:00.000Z',
            hard_expires_at: '2026-03-07T14:10:00.000Z',
            sleep_pause_enabled: true,
          },
          breach_penalty: {
            rupture_weight: 'medium',
            safety_weight: 'medium',
          },
        };
      },
      /await.*awaiting_reply_from/i,
    );
  });

  it('rejects out-of-range relationship scores even for an allowed owner', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.relationship_profile.trust_score = 101;
      },
      /relationship_profile\.trust_score/,
    );
  });

  it('rejects interaction_momentum outside 0..100', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.temporal_context.interaction_momentum = 101;
      },
      /temporal_context\.interaction_momentum/,
    );
  });

  it('rejects emotion valence outside -100..100', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.current_emotion_state.valence = 101;
      },
      /current_emotion_state\.valence/,
    );
  });

  it('rejects emotion arousal outside 0..100', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.current_emotion_state.arousal = -1;
      },
      /current_emotion_state\.arousal/,
    );
  });

  it('rejects sparse emotion tags outside 0..100', () => {
    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.current_emotion_state.sparse_tags.hurt = 101;
      },
      /current_emotion_state\.sparse_tags\.hurt/,
    );
  });

  it('accepts valid bounded emotion state values', () => {
    const state = makeState();
    state.current_emotion_state.valence = -100;
    state.current_emotion_state.arousal = 100;
    state.current_emotion_state.sparse_tags = {
      calm: 0,
      longing: 100,
    };

    expect(() => assertEmotionStateRanges(state)).not.toThrow();
  });

  it('allows last_state_settled_at changes only for time_sync and event_settlement', () => {
    expectValidProtectedTransition('time_sync', (next) => {
      next.temporal_context.last_state_settled_at = '2026-03-07T11:00:00.000Z';
    });

    expectValidProtectedTransition('event_settlement', (next) => {
      next.temporal_context.last_state_settled_at = '2026-03-07T10:10:00.000Z';
    });

    expectInvalidProtectedTransition(
      'event_processor',
      (next) => {
        next.temporal_context.last_state_settled_at = '2026-03-07T10:10:00.000Z';
      },
      /temporal_context\.last_state_settled_at/,
    );
  });

  it('enforces turn_count monotonicity to same or plus one only', () => {
    expectValidProtectedTransition('time_sync', () => {});

    expectValidProtectedTransition('event_ingestion', (next) => {
      next.temporal_context.turn_count = 13;
      next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
    });

    expectInvalidProtectedTransition(
      'event_ingestion',
      (next) => {
        next.temporal_context.turn_count = 14;
        next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
      },
      /turn_count/i,
    );

    expectInvalidProtectedTransition(
      'event_ingestion',
      (next) => {
        next.temporal_context.turn_count = 11;
        next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
      },
      /turn_count/i,
    );
  });

  it('rejects proactive-path owners when turn_count or last_user_message_at changes', () => {
    expectInvalidProtectedTransition(
      'time_sync',
      (next) => {
        next.temporal_context.turn_count = 13;
      },
      /turn_count/i,
    );

    expectInvalidProtectedTransition(
      'time_sync',
      (next) => {
        next.temporal_context.last_user_message_at = '2026-03-07T10:10:00.000Z';
      },
      /last_user_message_at/i,
    );
  });
});
