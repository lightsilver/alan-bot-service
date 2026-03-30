import { describe, expect, it } from 'vitest';

import { applyEarlyContactRuntimeAdjustments } from '../behavior-kernel-limited-plan-adjustments.js';

describe('behavior-kernel limited plan adjustments', () => {
  it('compresses early-contact turns into a single short reply shape', () => {
    const adjusted = applyEarlyContactRuntimeAdjustments({
      plan: {
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'short_split',
        },
        interaction_constraints: {
          reply_length: 'medium',
          may_open_new_topic: true,
          max_new_information_units: 3,
          may_ask_question: true,
          question_count_max: 2,
          ending_shape: 'open_loop',
        },
      } as any,
      relationshipContext: {
        level: 1,
        effective_level: 1,
        warmth_boosted: false,
      },
    });

    expect(adjusted.speech_act_blueprint.delivery_style).toBe('single');
    expect(adjusted.interaction_constraints.reply_length).toBe('short');
    expect(adjusted.interaction_constraints.max_new_information_units).toBe(1);
    expect(adjusted.interaction_constraints.question_count_max).toBe(0);
    expect(adjusted.interaction_constraints.ending_shape).toBe('soft_close');
  });

  it('does not clamp turns when warmth boost is active', () => {
    const adjusted = applyEarlyContactRuntimeAdjustments({
      plan: {
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'short_split',
        },
        interaction_constraints: {
          reply_length: 'medium',
          may_open_new_topic: true,
          max_new_information_units: 3,
          may_ask_question: true,
          question_count_max: 2,
          ending_shape: 'open_loop',
        },
      } as any,
      relationshipContext: {
        level: 1,
        effective_level: 4,
        warmth_boosted: true,
      },
    });

    expect(adjusted.speech_act_blueprint.delivery_style).toBe('short_split');
    expect(adjusted.interaction_constraints.reply_length).toBe('medium');
    expect(adjusted.interaction_constraints.max_new_information_units).toBe(3);
    expect(adjusted.interaction_constraints.question_count_max).toBe(2);
  });
});
