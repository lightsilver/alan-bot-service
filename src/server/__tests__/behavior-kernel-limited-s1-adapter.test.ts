import { describe, expect, it } from 'vitest';
import type { System1Output } from '../../types/index.js';
import { mapLegacySystem1ToBehaviorInterpretation } from '../behavior-kernel-limited-s1-adapter.js';

function makeSystem1(overrides: Partial<System1Output> = {}): System1Output {
  return {
    event_classification: {
      type: 'user_message',
      importance: 0.6,
      ...(overrides.event_classification ?? {}),
    },
    emotional_interpretation: {
      joy: 0,
      sadness: 0,
      anger: 0,
      anxiety: 0,
      longing: 0,
      trust: 0,
      ...(overrides.emotional_interpretation ?? {}),
    },
    cognitive_projection: 'gentle reconnection',
    wi_expansion: [],
    impulse_narrative: 'warm',
    memory_consolidation: {
      should_save: false,
      summary: '',
      ...(overrides.memory_consolidation ?? {}),
    },
    ...overrides,
  };
}

describe('behavior-kernel limited s1 adapter', () => {
  it('keeps soft_approach for warm low-conflict messages', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.2,
          trust: 0.2,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('soft_approach');
  });

  it('maps trust+hurt mixes to accept_repair_but_mark_hurt', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0.18,
          sadness: 0.18,
          anger: 0.08,
          anxiety: 0.05,
          longing: 0,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('accept_repair_but_mark_hurt');
  });

  it('maps low-trust hurt signals to hurt_and_withdrawing', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0,
          trust: 0.02,
          sadness: 0.16,
          anger: 0.18,
          anxiety: 0.14,
          longing: 0,
        },
      }),
    });

    expect(result.behavior_hint.stance).toBe('hurt_and_withdrawing');
  });
});
