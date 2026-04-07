import { describe, expect, it } from 'vitest';
import { enforceLimitedReply } from '../behavior-kernel-limited-reply.js';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';

function makePlan(overrides: Partial<ReplyBehaviorPlan> = {}): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: 'short_split',
      ...(overrides.speech_act_blueprint ?? {}),
    },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: ['轻微表达想起对方'],
      must_avoid: ['强烈索求回应'],
      ...(overrides.content_strategy ?? {}),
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
      ...(overrides.interaction_constraints ?? {}),
    },
    tool_orchestration_blueprint: {
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
      ...(overrides.tool_orchestration_blueprint ?? {}),
    },
    media_payload_blueprint: {
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
      ...(overrides.media_payload_blueprint ?? {}),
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
      ...(overrides.outing_offer_blueprint ?? {}),
    },
    await_contract_blueprint: {
      expects_reply: true,
      kind: 'low_pressure_checkin',
      urgency: 1,
      response_weight: 0.25,
      ...(overrides.await_contract_blueprint ?? {}),
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    ...overrides,
  };
}

describe('enforceLimitedReply', () => {
  it('sanitizes fixable split markers before validating passthrough replies', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind today.[SPLIT]Just a small thought.',
      actions: [
        {
          type: 'reply',
          content: 'You crossed my mind today.[SPLIT]Just a small thought.',
          delivery_mode: 'single',
        },
      ],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['strong pressure'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('You crossed my mind today. Just a small thought.');
    expect(result.actions).toEqual([
      {
        type: 'reply',
        content: 'You crossed my mind today. Just a small thought.',
        delivery_mode: 'single',
      },
    ]);
    expect(result.validation_errors).toEqual([]);
  });

  it('converts validated split markers into delivery delimiters for passthrough replies and actions', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind today.[SPLIT]Just a small thought.',
      actions: [
        {
          type: 'reply',
          content: 'You crossed my mind today.[SPLIT]Just a small thought.',
          delivery_mode: 'single',
        },
      ],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['strong pressure'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('You crossed my mind today.\n\n---\n\nJust a small thought.');
    expect(result.actions).toEqual([
      {
        type: 'reply',
        content: 'You crossed my mind today.\n\n---\n\nJust a small thought.',
        delivery_mode: 'single',
      },
    ]);
    expect(result.validation_errors).toEqual([]);
  });

  it('keeps compliant legacy-surface replies unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I was thinking of you.',
      actions: [{ type: 'reply', content: 'I was thinking of you.', delivery_mode: 'single' }],
      plan: makePlan(),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I was thinking of you.');
    expect(result.validation_errors).toEqual([]);
    expect(result.limited_s2_attempted).toBe(true);
    expect(result.limited_s2_act_eligible).toBe(true);
    expect(result.limited_s2_source).toBe('generated');
  });

  it('drops invalid proactive replies instead of using a safe fallback template', () => {
    const result = enforceLimitedReply({
      reply: 'What are you doing? Want to tell me every detail of the new plan?',
      actions: [{ type: 'reply', content: 'What are you doing? Want to tell me every detail of the new plan?', delivery_mode: 'single' }],
      plan: makePlan({
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 1,
          ending_shape: 'open_loop',
          reply_length: 'short',
        },
      }),
      language: 'en',
      on_failure: 'drop',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
    });

    expect(result.enforcement).toBe('dropped');
    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.validation_errors.length).toBeGreaterThan(0);
    expect(result.limited_s2_source).toBe('dropped');
  });

  it('drops proactive replies when semantic risk is blocked', () => {
    const result = enforceLimitedReply({
      reply: 'Stay with me.',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      plan: makePlan({
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
      on_failure: 'drop',
    });

    expect(result.enforcement).toBe('dropped');
    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
    expect(result.limited_s2_source).toBe('dropped');
  });

  it('uses an english act-type-aware fallback for low-pressure checkins', () => {
    const result = enforceLimitedReply({
      reply: 'What are you doing? Want to tell me every detail of the new plan?',
      actions: [{ type: 'reply', content: 'What are you doing? Want to tell me every detail of the new plan?', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['strong pressure'],
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    expect(result.reply).not.toContain('轻微表达想起对方');
  });


  it('treats real planner chinese must_avoid labels as the same pressure class for english fallback filtering', () => {
    const result = enforceLimitedReply({
      reply: 'What are you doing? Want to tell me every detail of the new plan?',
      actions: [{ type: 'reply', content: 'What are you doing? Want to tell me every detail of the new plan?', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['轻微表达想起对方'],
          must_avoid: ['强烈索求回应', '突然告白', '情绪施压'],
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
  });

  it('blocks short but clingy english replies from validated passthrough', () => {
    const result = enforceLimitedReply({
      reply: 'Stay with me.',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['强烈索求回应'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    expect(result.validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
  });

  it('uses a harder closed fallback for withdrawal markers', () => {
    const result = enforceLimitedReply({
      reply: '别离开我。',
      actions: [{ type: 'reply', content: '别离开我。', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'zh',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('我知道了。');
    expect(result.reply).not.toContain('？');
  });

  it('keeps a valid Chinese generated low-pressure reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: '刚刚想起你了。',
      actions: [{ type: 'reply', content: '刚刚想起你了。', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['轻轻表达想起对方'],
          must_avoid: ['强烈索求回应'],
        },
      }),
      language: 'zh',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('刚刚想起你了。');
    expect(result.validation_errors).toEqual([]);
  });

  it('keeps a valid Chinese task_confirmation reply unchanged when the concrete step is phrased naturally', () => {
    const result = enforceLimitedReply({
      reply: '好，那今晚我发日历邀请。',
      actions: [{ type: 'reply', content: '好，那今晚我发日历邀请。', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'task_confirmation' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'briefly_confirm_the_concrete_next_step',
          emotional_tone: 'grounded_practical',
          must_include: ['今晚发日历邀请'],
          must_avoid: ['强烈索求回应', '开启新话题'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'task_confirmation',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'zh',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('好，那今晚我发日历邀请。');
    expect(result.validation_errors).toEqual([]);
  });


  it('uses a warmer english variant when emotional_tone is shy_but_warm', () => {
    const result = enforceLimitedReply({
      reply: 'What are you doing? Want to tell me everything?',
      actions: [{ type: 'reply', content: 'What are you doing? Want to tell me everything?', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: [],
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted to hear from you for a second.');
  });

  it('falls back to the safer shy_warm variant when must_avoid forbids pressure', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['strong pressure', 'urgent follow-up'],
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    expect(result.reply).not.toContain('right now');
  });

  it('uses a more reflective english variant for the same act type when emotional_tone changes', () => {
    const result = enforceLimitedReply({
      reply: 'What are you doing? Want to tell me everything?',
      actions: [{ type: 'reply', content: 'What are you doing? Want to tell me everything?', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'warm_reflective',
          must_include: ['bring back a small thought'],
          must_avoid: ['strong pressure'],
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted to leave you a small thought.');
  });

  it('uses a safe fallback for emotional_bid', () => {
    const result = enforceLimitedReply({
      reply: 'Tell me you felt that too? Please do not leave me hanging.',
      actions: [{ type: 'reply', content: 'Tell me you felt that too? Please do not leave me hanging.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'emotional_bid',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_show_that_the_turn_landed_emotionally',
          emotional_tone: 'gentle_open_emotion',
          must_include: ['lightly admit that the turn landed'],
          must_avoid: ['strong pressure', 'begging', 'accusation'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'closure',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted you to know that reached me.');
  });

  it('keeps a valid generated emotional_bid reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I wanted you to know that reached me.',
      actions: [{ type: 'reply', content: 'I wanted you to know that reached me.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'emotional_bid',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_show_that_the_turn_landed_emotionally',
          emotional_tone: 'gentle_open_emotion',
          must_include: ['lightly admit that the turn landed'],
          must_avoid: ['strong pressure', 'begging', 'accusation'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I wanted you to know that reached me.');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('blocks a withdrawal-flavored generated reply when the content frame expects emotional_bid', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'emotional_bid',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_show_that_the_turn_landed_emotionally',
          emotional_tone: 'gentle_open_emotion',
          must_include: ['lightly admit that the turn landed'],
          must_avoid: ['strong pressure', 'begging', 'accusation'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted you to know that reached me.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('uses a safe fallback for reassurance_request', () => {
    const result = enforceLimitedReply({
      reply: 'Please tell me right now that we are okay.',
      actions: [{ type: 'reply', content: 'Please tell me right now that we are okay.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'reassurance_request' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_seek_a_little_reassurance_without_pressure',
          emotional_tone: 'quiet_reassurance_seeking',
          must_include: ['lightly seek a little steadiness'],
          must_avoid: ['strong pressure', 'begging', 'accusation'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'closure',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I just needed a little steadiness from this.');
  });

  it('keeps a valid generated reassurance_request reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I just needed a little steadiness from this.',
      actions: [{ type: 'reply', content: 'I just needed a little steadiness from this.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'reassurance_request' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_seek_a_little_reassurance_without_pressure',
          emotional_tone: 'quiet_reassurance_seeking',
          must_include: ['lightly seek a little steadiness'],
          must_avoid: ['strong pressure', 'begging', 'accusation'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I just needed a little steadiness from this.');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('uses a safe fallback for open_question', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'open_question' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_ask_one_grounded_follow_up_question',
          emotional_tone: 'curious_and_grounded',
          must_include: ['ask one small grounded follow-up question'],
          must_avoid: ['strong pressure', 'new topic sprawl', 'accusation'],
        },
        interaction_constraints: {
          may_ask_question: true,
          question_count_max: 1,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'await_reply',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'open_question',
          urgency: 1,
          response_weight: 0.3,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('What was that like for you?');
  });

  it('keeps a valid generated open_question reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'What was that like for you?',
      actions: [{ type: 'reply', content: 'What was that like for you?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'open_question' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_ask_one_grounded_follow_up_question',
          emotional_tone: 'curious_and_grounded',
          must_include: ['ask one grounded follow-up question'],
          must_avoid: ['pressure'],
        },
        interaction_constraints: {
          may_ask_question: true,
          question_count_max: 1,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'await_reply',
          reply_length: 'short',
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('What was that like for you?');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('uses a safe fallback for closure', () => {
    const result = enforceLimitedReply({
      reply: 'Can we keep talking about this?',
      actions: [{ type: 'reply', content: 'Can we keep talking about this?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'closure' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_settle_the_moment_without_reopening_it',
          emotional_tone: 'calm_settling',
          must_include: ['gently settle the moment'],
          must_avoid: ['strong pressure', 'new open loop', 'accusation'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'closure',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('That is enough for now.');
  });

  it('keeps a valid generated closure reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'That is enough for now.',
      actions: [{ type: 'reply', content: 'That is enough for now.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'closure' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_settle_the_moment_without_reopening_it',
          emotional_tone: 'calm_settling',
          must_include: ['gently settle the moment'],
          must_avoid: ['pressure'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('That is enough for now.');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('uses a safe fallback for task_confirmation', () => {
    const result = enforceLimitedReply({
      reply: 'What else do you want me to do after that?',
      actions: [{ type: 'reply', content: 'What else do you want me to do after that?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'task_confirmation' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'briefly_confirm_the_concrete_next_step',
          emotional_tone: 'grounded_practical',
          must_include: ['brief confirmation of the concrete next step'],
          must_avoid: ['introducing new logistics', 'opening a new topic', 'turning back into a question'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'task_confirmation',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('Okay, we can do that.');
    expect(result.reply).not.toContain('?');
  });

  it('uses a safe fallback for repair_bid', () => {
    const result = enforceLimitedReply({
      reply: 'Why did you do that to us? Can you answer me now?',
      actions: [{ type: 'reply', content: 'Why did you do that to us? Can you answer me now?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_bid' as any,
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'make_one_small_repair_reaching_move',
          emotional_tone: 'gentle_repair_reaching',
          must_include: ['one small move toward mending'],
          must_avoid: ['accusation', 'pressure', 'reopening conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'repair_bid',
          urgency: 1,
          response_weight: 0.2,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('We can ease back into this.');
    expect(result.reply).not.toContain('?');
  });

  it('keeps a valid generated repair_bid reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'We can ease back into this.',
      actions: [{ type: 'reply', content: 'We can ease back into this.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_bid' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'make_one_small_repair_reaching_move',
          emotional_tone: 'gentle_repair_reaching',
          must_include: ['one small move toward mending'],
          must_avoid: ['accusation', 'pressure', 'reopening conflict'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('We can ease back into this.');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('blocks a withdrawal-flavored generated reply when the content frame expects repair_bid', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_bid' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'make_one_small_repair_reaching_move',
          emotional_tone: 'gentle_repair_reaching',
          must_include: ['one small move toward mending'],
          must_avoid: ['accusation', 'pressure', 'reopening conflict'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('We can ease back into this.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('uses a safe fallback for protest_bid', () => {
    const result = enforceLimitedReply({
      reply: 'You always do this. Why should I trust this now?',
      actions: [{ type: 'reply', content: 'You always do this. Why should I trust this now?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'protest_bid' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_mark_that_it_did_not_land_well',
          emotional_tone: 'bounded_protest',
          must_include: ['one bounded protest move'],
          must_avoid: ['accusation', 'pressure', 'hard close'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'protest_bid',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('That did not sit right with me.');
    expect(result.reply).not.toContain('?');
  });

  it('keeps a valid generated protest_bid reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'That did not sit right with me.',
      actions: [{ type: 'reply', content: 'That did not sit right with me.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'protest_bid' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_mark_that_it_did_not_land_well',
          emotional_tone: 'bounded_protest',
          must_include: ['one bounded protest move'],
          must_avoid: ['accusation', 'pressure', 'hard close'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('That did not sit right with me.');
    expect(result.limited_s2_source).toBe('generated');
  });

  it('blocks a withdrawal-flavored generated reply when the content frame expects protest_bid', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'protest_bid' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_mark_that_it_did_not_land_well',
          emotional_tone: 'bounded_protest',
          must_include: ['one bounded protest move'],
          must_avoid: ['accusation', 'pressure', 'hard close'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('That did not sit right with me.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('uses a more restrained repair variant when tone is restrained_hurt_with_relief', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I hear you. It still hurt a little.');
    expect(result.reply).not.toContain('?');
  });

  it('keeps a valid generated repair_acknowledgement reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I hear you. It still hurt a little.',
      actions: [{ type: 'reply', content: 'I hear you. It still hurt a little.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I hear you. It still hurt a little.');
    expect(result.limited_s2_source).toBe('generated');
  });


  it('uses a warmer repair variant when the same act becomes reflective', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'warm_reflective',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('Okay. We can work from here.');
  });

  it('uses a more distant withdrawal variant when tone is hurt_and_withdrawing', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: ['keep explaining pain'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it, and that is enough.');
  });

  it('keeps a valid generated withdrawal_marker reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: ['keep explaining pain'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I saw it.');
    expect(result.limited_s2_source).toBe('generated');
  });


  it('falls closed to the generic default when act_type has no template or variant', () => {
    const result = enforceLimitedReply({
      reply: 'Stay with me.',
      actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          // Intentionally escape the implemented act union to verify fail-closed runtime behavior
          // for future act types that are not yet part of ImplementedActType.
          act_type: 'unknown_future_act' as unknown as ReplyBehaviorPlan['speech_act_blueprint']['act_type'],
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'future_internal_strategy_key',
          emotional_tone: 'future_tone',
          must_include: ['内部提示语不应直接泄漏'],
          must_avoid: ['强烈索求回应'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe("I'm here.");
    expect(result.reply).not.toContain('内部提示语');
    expect(result.reply).not.toContain('future_internal_strategy_key');
  });


  it('does not block emphatic replies on emotional_overdrive alone when max_emotional_intensity is raised', () => {
    const result = enforceLimitedReply({
      reply: 'I hear you!!',
      actions: [{ type: 'reply', content: 'I hear you!!', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.validation_errors).toEqual([]);
  });


  it('blocks clingy japanese replies through the semantic risk gate', () => {
    const result = enforceLimitedReply({
      reply: '離れないで。',
      actions: [{ type: 'reply', content: '離れないで。', delivery_mode: 'single' }],
      plan: makePlan({
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['軽く思い出したことを伝える'],
          must_avoid: ['強い圧をかける'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'ja',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
  });


  it('filters a risk-tagged repair candidate when must_avoid forbids conflict escalation', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I hear you. It still hurt a little.');
  });

  it('filters a risk-tagged withdrawal candidate when must_avoid forbids blame', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: ['blame'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it.');
  });


  it('allows a sharper repair variant when no conflict-avoidance risk is present', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: [],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I hear you, but do not do that again.');
  });

  it('filters the sharper repair variant when planner must_avoid includes conflict-escalation language', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['继续升级冲突'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I hear you. It still hurt a little.');
  });


  it('allows a sharper withdrawal variant when no blame-avoidance risk is present', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: [],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it, and that is enough.');
  });

  it('filters the sharper withdrawal variant when planner must_avoid includes blame language', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: ['翻旧账'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it.');
  });


  it('blocks a warm reach-out passthrough when the content frame expects emotional withdrawal', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'withdrawal_marker',
          delivery_style: 'minimal',
        },
        content_strategy: {
          core_message: 'acknowledge_the_reply_but_close_down_emotionally',
          emotional_tone: 'hurt_and_withdrawing',
          must_include: ['acknowledge the reply'],
          must_avoid: ['翻旧账'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 2,
          max_accusation_level: 1,
          max_submission_level: 0,
          ending_shape: 'hard_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I saw it.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('blocks a withdrawal-flavored passthrough when the content frame expects gentle reach-out', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express missing the user'],
          must_avoid: ['强烈索求回应'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('You crossed my mind.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });


  it('blocks a warm reach-out passthrough when the content frame expects a retelling update', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['share one small recent thing'],
          must_avoid: ['strong pressure'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted to bring back a small thing and tell you first.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('keeps a small observational passthrough when the content frame expects a retelling update', () => {
    const result = enforceLimitedReply({
      reply: 'I wanted to bring back a small thing and tell you first.',
      actions: [{ type: 'reply', content: 'I wanted to bring back a small thing and tell you first.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['share one small recent thing'],
          must_avoid: ['strong pressure'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.validation_errors).toEqual([]);
  });

  it('keeps a valid generated retelling_update reply unchanged', () => {
    const result = enforceLimitedReply({
      reply: 'I wanted to bring back a small thing and tell you first.',
      actions: [{ type: 'reply', content: 'I wanted to bring back a small thing and tell you first.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['share one small recent thing'],
          must_avoid: ['strong pressure'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('validated_passthrough');
    expect(result.reply).toBe('I wanted to bring back a small thing and tell you first.');
    expect(result.limited_s2_source).toBe('generated');
  });


  it('uses a brighter retelling fallback when the frame carries a primary/high return tone', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'bright_return',
          must_include: ['share one meaningful recent thing'],
          must_avoid: ['strong pressure'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted to bring back something that stayed with me.');
  });

  it('uses a warmer retelling fallback when the user came back on their own for the share', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['share one small recent thing'],
          must_avoid: ['strong pressure'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I wanted to bring back a small thing and tell you first.');
  });

  it('uses a distinct social retelling fallback for the middle-layer return tone', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'soft_personal_return',
          must_include: ['share one socially meaningful recent thing'],
          must_avoid: ['strong pressure'],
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
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe("I wanted to bring back something a little closer and tell you first.");
  });


  it('blocks a pure withdrawal passthrough when the content frame expects repair acknowledgement', () => {
    const result = enforceLimitedReply({
      reply: 'I saw it.',
      actions: [{ type: 'reply', content: 'I saw it.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['escalate conflict'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 3,
          max_accusation_level: 1,
          max_submission_level: 1,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
      }),
      language: 'en',
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I hear you. It still hurt a little.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('blocks a question-flavored generated reply when the content frame expects reassurance_request', () => {
    const result = enforceLimitedReply({
      reply: 'What was that like for you?',
      actions: [{ type: 'reply', content: 'What was that like for you?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'reassurance_request' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_seek_a_little_reassurance_without_pressure',
          emotional_tone: 'quiet_reassurance_seeking',
          must_include: ['lightly seek a little steadiness'],
          must_avoid: ['pressure'],
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('I just needed a little steadiness from this.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('blocks a warm reach-out generated reply when the content frame expects closure', () => {
    const result = enforceLimitedReply({
      reply: 'You crossed my mind.',
      actions: [{ type: 'reply', content: 'You crossed my mind.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'closure' as any,
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'gently_settle_the_moment_without_reopening_it',
          emotional_tone: 'calm_settling',
          must_include: ['gently settle the moment'],
          must_avoid: ['pressure'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 0,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('That is enough for now.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('records fallback observability when generated limited S2 text is invalid', () => {
    const result = enforceLimitedReply({
      reply: 'What else should we do after that?',
      actions: [{ type: 'reply', content: 'What else should we do after that?', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'task_confirmation',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'briefly_confirm_the_concrete_next_step',
          emotional_tone: 'grounded_practical',
          must_include: ['brief confirmation of the concrete next step'],
          must_avoid: ['opening a new topic'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'task_confirmation',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('Okay, we can do that.');
    expect(result.limited_s2_source).toBe('fallback_template');
    expect(result.limited_s2_attempted).toBe(true);
    expect(result.limited_s2_act_eligible).toBe(true);
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
  });

  it('records a task-specific content-frame error when task_confirmation omits the concrete next step reference', () => {
    const result = enforceLimitedReply({
      reply: 'Okay, we can do that.',
      actions: [{ type: 'reply', content: 'Okay, we can do that.', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'task_confirmation',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'briefly_confirm_the_concrete_next_step',
          emotional_tone: 'grounded_practical',
          must_include: ['send the calendar invite tonight'],
          must_avoid: ['opening a new topic'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'micro',
        },
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'task_confirmation',
          urgency: 0,
          response_weight: 0,
        },
      }),
      language: 'en',
      limited_s2_attempted: true,
      limited_s2_act_eligible: true,
      enforce_planner_delivery_style: true,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.reply).toBe('Okay, we can do that.');
    expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
    expect(result.validation_errors).toContain('TASK_CONFIRMATION_REFERENCE_MISSING');
  });

  it('records fallback observability when the act is not eligible for live limited S2', () => {
    const result = enforceLimitedReply({
      reply: undefined,
      actions: [{ type: 'reply', content: 'ignored', delivery_mode: 'single' }],
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_bid',
          delivery_style: 'short_split',
        },
      }),
      language: 'en',
      limited_s2_attempted: false,
      limited_s2_act_eligible: false,
    });

    expect(result.enforcement).toBe('safe_fallback');
    expect(result.limited_s2_source).toBe('fallback_template');
    expect(result.limited_s2_attempted).toBe(false);
    expect(result.limited_s2_act_eligible).toBe(false);
  });

});
