import { describe, expect, it } from 'vitest';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import { convertSplitDelimiters, validateS2Output, sanitizeS2Output } from '../validator.js';

function makePlan(overrides?: Partial<ReplyBehaviorPlan>): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: 'single',
    },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: [],
      must_avoid: [],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 1,
      ending_shape: 'soft_close',
      reply_length: 'short',
    },
    tool_orchestration_blueprint: {
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
    },
    outing_offer_blueprint: {
      enabled: false,
      offer_type: 'public_dispatch',
      dispatch_intent: 'none',
      intent_summary: '',
      candidate_hubs: [],
      tone_profile: 'share_not_beg',
      user_visible_pitch: '',
      shadow_ref: null,
      public_identity_handle: null,
    },
    media_payload_blueprint: {
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
    ...overrides,
  };
}

describe('validateS2Output', () => {
  it('rejects outputs that exceed the question budget', () => {
    const plan = makePlan();
    const result = validateS2Output(plan, '今天还好吗？');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject questions');
    expect(result.errors).toContain('QUESTION_BUDGET_EXCEEDED');
  });

  it('rejects outputs whose split count is incompatible with delivery style', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'short_split',
      },
    });
    const result = validateS2Output(plan, '今天有点安静。');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject split mismatch');
    expect(result.errors).toContain('SPLIT_COUNT_MISMATCH');
  });

  it('rejects outputs that violate hard_close ending shape by reopening the conversation', () => {
    const plan = makePlan({
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        ending_shape: 'hard_close',
      },
    });
    const result = validateS2Output(plan, '知道了，你忙吧。那你晚点再跟我说？');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject hard close violation');
    expect(result.errors).toContain('ENDING_SHAPE_VIOLATION');
  });

  it('rejects semantic budget growth that exceeds the allowed information shape', () => {
    const plan = makePlan({
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'micro',
      },
    });
    const result = validateS2Output(plan, '我知道了，不过其实我刚才很难受，而且我一直在想你为什么现在才回我。');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject overgrown output');
    expect(result.errors).toContain('INFORMATION_BUDGET_EXCEEDED');
  });

  it('rejects malformed outputs that leak JSON or markdown wrappers', () => {
    const plan = makePlan();
    const result = validateS2Output(plan, '```json\n{"text":"你好"}\n```');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject malformed output');
    expect(result.errors).toContain('MALFORMED_OUTPUT');
  });

  it('rejects degenerate ellipsis-only replies as malformed output', () => {
    const plan = makePlan();
    const result = validateS2Output(plan, '...');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject ellipsis-only reply');
    expect(result.errors).toContain('MALFORMED_OUTPUT');
  });

  it('rejects emotionally confessional replies when low_pressure_checkin needs a cleaner frame match', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'gently_reach_out_without_pressure',
        emotional_tone: 'shy_but_warm',
        must_include: ['lightly express remembering the user'],
        must_avoid: [],
      },
    });
    const result = validateS2Output(plan, 'I wanted you to know that reached me.', 'en');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject emotional_bid drift');
    expect(result.errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('rejects task_confirmation replies that omit the concrete next step reference', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'task_confirmation',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'briefly_confirm_the_concrete_next_step',
        emotional_tone: 'grounded_practical',
        must_include: ['send the calendar invite tonight'],
        must_avoid: [],
      },
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'micro',
      },
    });
    const result = validateS2Output(plan, 'Okay, we can do that.', 'en');

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected validator to reject missing task reference');
    expect(result.errors).toContain('CONTENT_FRAME_MISMATCH');
    expect(result.errors).toContain('TASK_CONFIRMATION_REFERENCE_MISSING');
  });

  it('accepts a Chinese low-pressure reply without penalizing the non-English surface pattern', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'gently_reach_out_without_pressure',
        emotional_tone: 'shy_but_warm',
        must_include: ['轻轻表达想起对方'],
        must_avoid: [],
      },
    });
    const result = validateS2Output(plan, '刚刚想起你了。', 'zh');

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('accepts a Chinese task_confirmation reply when it keeps the concrete step reference with natural Chinese phrasing', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'task_confirmation',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'briefly_confirm_the_concrete_next_step',
        emotional_tone: 'grounded_practical',
        must_include: ['今晚发日历邀请'],
        must_avoid: [],
      },
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'micro',
      },
    });
    const result = validateS2Output(plan, '好，那今晚我发日历邀请。', 'zh');

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

describe('sanitizeS2Output', () => {
  it('strips [SPLIT] markers when delivery_style is single', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'single',
      },
    });
    const result = sanitizeS2Output(
      'You crossed my mind today.[SPLIT]Just a small thought.',
      plan,
    );
    expect(result).toBe('You crossed my mind today. Just a small thought.');
  });

  it('strips [SPLIT] markers when delivery_style is minimal', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'minimal',
      },
    });
    const result = sanitizeS2Output(
      'Part one.[SPLIT]Part two.[SPLIT]Part three.',
      plan,
    );
    expect(result).toBe('Part one. Part two. Part three.');
  });

  it('preserves [SPLIT] markers when delivery_style is short_split', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'short_split',
      },
    });
    const result = sanitizeS2Output('Part one.[SPLIT]Part two.', plan);
    expect(result).toBe('Part one. [SPLIT] Part two.');
  });

  it('unwraps JSON with text field', () => {
    const plan = makePlan();
    const result = sanitizeS2Output('{ "text": "Hello there" }', plan);
    expect(result).toBe('Hello there');
  });

  it('unwraps JSON with reply field', () => {
    const plan = makePlan();
    const result = sanitizeS2Output('{ "reply": "Hello there" }', plan);
    expect(result).toBe('Hello there');
  });

  it('unwraps markdown code blocks', () => {
    const plan = makePlan();
    const result = sanitizeS2Output('```\nHello there\n```', plan);
    expect(result).toBe('Hello there');
  });

  it('unwraps markdown code blocks with language tag', () => {
    const plan = makePlan();
    const result = sanitizeS2Output('```text\nHello there\n```', plan);
    expect(result).toBe('Hello there');
  });

  it('returns clean text unchanged', () => {
    const plan = makePlan();
    const result = sanitizeS2Output('Just thinking of you.', plan);
    expect(result).toBe('Just thinking of you.');
  });

  it('handles combined issues: JSON wrap + [SPLIT] in single mode', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'single',
      },
    });
    const input = '{ "text": "Part one.[SPLIT]Part two." }';
    const result = sanitizeS2Output(input, plan);
    expect(result).toBe('Part one. Part two.');
  });

  it('truncates single delivery replies to the reply-length sentence budget', () => {
    const plan = makePlan({
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'short',
      },
    });

    const result = sanitizeS2Output('第一句。第二句。第三句。', plan);

    expect(result).toBe('第一句。第二句。');
  });

  it('removes question sentences when the question budget is zero', () => {
    const plan = makePlan({
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        may_ask_question: false,
        question_count_max: 0,
      },
    });

    const result = sanitizeS2Output('先跟你说一句。你现在还好吗？', plan);

    expect(result).toBe('先跟你说一句。');
  });

  it('repairs missing split delimiters for short_split delivery', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'short_split',
      },
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'short',
      },
    });

    const result = sanitizeS2Output('第一句。第二句。第三句。第四句。', plan);

    expect(result).toBe('第一句。第二句。 [SPLIT] 第三句。第四句。');
  });

  it('truncates each split segment to the per-segment sentence budget', () => {
    const plan = makePlan({
      speech_act_blueprint: {
        act_type: 'low_pressure_checkin',
        delivery_style: 'burst_candidate',
      },
      interaction_constraints: {
        ...makePlan().interaction_constraints,
        reply_length: 'micro',
      },
    });

    const result = sanitizeS2Output('第一句。第二句。 [SPLIT] 第三句。第四句。', plan);

    expect(result).toBe('第一句。 [SPLIT] 第三句。');
  });
});

describe('convertSplitDelimiters', () => {
  it('converts [SPLIT] markers into markdown horizontal rules', () => {
    const result = convertSplitDelimiters('第一段 [SPLIT] 第二段[SPLIT]第三段');

    expect(result).toBe('第一段\n\n---\n\n第二段\n\n---\n\n第三段');
  });
});
