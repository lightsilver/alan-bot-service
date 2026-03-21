import { describe, expect, it } from 'vitest';
import type { System1Output } from '../../types/index.js';
import { mapLegacySystem1ToBehaviorInterpretation } from '../behavior-kernel-limited-s1-adapter.js';
import { resolveDomainPolicy } from '../../behavior/domain-policy/index.js';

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
    expect((result.behavior_hint as any).task_confirmation_intent).toBe(false);
    expect((result.behavior_hint as any).repair_bid_intent).toBe(false);
    expect((result.behavior_hint as any).protest_bid_intent).toBe(false);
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

  it('surfaces task_confirmation_intent for explicit next-step acceptance language', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0.06,
          trust: 0.12,
          sadness: 0,
          anger: 0,
          anxiety: 0,
          longing: 0.06,
        },
        cognitive_projection: 'explicitly confirming the next step is okay and agreeing to proceed with that plan',
      }),
    });

    expect(result.behavior_hint.stance).toBe('soft_approach');
    expect((result.behavior_hint as any).task_confirmation_intent).toBe(true);
  });

  it('surfaces repair_bid_intent for active mending and reconnection language', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0.04,
          trust: 0.12,
          sadness: 0.01,
          anger: 0,
          anxiety: 0.01,
          longing: 0.08,
        },
        cognitive_projection: 'actively trying to reconnect and make this gentler again after a strain',
      }),
    });

    expect(result.behavior_hint.stance).toBe('soft_approach');
    expect((result.behavior_hint as any).repair_bid_intent).toBe(true);
  });

  it('treats common English apology cues in the raw user text as delayed repair', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0,
          trust: 0.04,
          sadness: 0.02,
          anger: 0.01,
          anxiety: 0.01,
          longing: 0,
        },
        cognitive_projection: 'gentle reconnection',
      }),
      eventContent: 'Sorry. I messed up. That was my fault.',
    } as any);

    expect(result.event_interpretation.interaction_read).toBe('delayed_repair');
    expect((result.behavior_hint as any).repair_bid_intent).toBe(true);
  });

  it('treats common Chinese apology cues in the raw user text as delayed repair', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0,
          trust: 0.04,
          sadness: 0.02,
          anger: 0.01,
          anxiety: 0.01,
          longing: 0,
        },
        cognitive_projection: 'gentle reconnection',
      }),
      eventContent: '对不起，是我的错，我刚刚处理得很差。',
    } as any);

    expect(result.event_interpretation.interaction_read).toBe('delayed_repair');
    expect((result.behavior_hint as any).repair_bid_intent).toBe(true);
  });

  it('lets leave-taking override upstream delayed_repair when the raw user text is departing', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'delayed_repair' as any,
          importance: 0.3,
        },
        emotional_interpretation: {
          trust: 0.04,
          sadness: 0.02,
          anger: 0.01,
          anxiety: 0.01,
        },
        cognitive_projection: 'apology after strain',
      }),
      eventContent: 'Sorry, talk later.',
    });

    expect(result.event_interpretation.interaction_read).toBe('neutral_reply');
    expect((result.behavior_hint as any).repair_bid_intent).toBe(false);
  });

  it('surfaces protest_bid_intent for bounded pushback language that does not withdraw', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        event_classification: {
          type: 'user_message',
          importance: 0.6,
        },
        emotional_interpretation: {
          joy: 0,
          trust: 0.08,
          sadness: 0.04,
          anger: 0.03,
          anxiety: 0.02,
          longing: 0.03,
        },
        cognitive_projection: 'quietly pushing back because this did not sit right, but staying in contact',
      }),
    });

    expect(result.behavior_hint.stance).toBe('soft_approach');
    expect((result.behavior_hint as any).protest_bid_intent).toBe(true);
  });

  it('does not mark proactive_authorized as explicitly awaiting a user reply', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'proactive_authorized',
      system1: makeSystem1({
        event_classification: {
          type: 'gentle_safe_reach_out' as any,
          importance: 0.58 as any,
        },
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

    expect(result.behavior_hint.await_reply_from_user).toBe(false);
  });

  it('lets therapeutic_support apply a stricter semantic frame to charged ambiguous language', () => {
    const result = mapLegacySystem1ToBehaviorInterpretation({
      trigger: 'user_message',
      system1: makeSystem1({
        emotional_interpretation: {
          joy: 0.04,
          trust: 0.04,
          sadness: 0.02,
          anger: 0,
          anxiety: 0.04,
          longing: 0.06,
        },
        cognitive_projection: 'flirtatious and intensely attached',
      }),
      domain_policy: resolveDomainPolicy({
        domain_profile: 'therapeutic_support',
      }),
    });

    expect(result.signals.boundary).toBeGreaterThan(0);
    expect(result.event_interpretation.primary_meaning).toContain('supportive_guarded');
  });
});
