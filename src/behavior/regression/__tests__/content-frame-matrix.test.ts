import { describe, expect, it } from 'vitest';
import { enforceLimitedReply } from '../../../server/behavior-kernel-limited-reply.js';
import type { ReplyBehaviorPlan } from '../../planner/index.js';

function makePlan(overrides: Partial<ReplyBehaviorPlan> = {}): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: 'single',
      ...(overrides.speech_act_blueprint ?? {}),
    },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: ['lightly express missing the user'],
      must_avoid: ['strong pressure'],
      ...(overrides.content_strategy ?? {}),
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
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
      ...(overrides.await_contract_blueprint ?? {}),
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    ...overrides,
  };
}

const VALID_CASES: Array<{
  id: string;
  reply: string;
  plan: ReplyBehaviorPlan;
}> = [
  {
    id: 'AF-001',
    reply: 'You crossed my mind.',
    plan: makePlan(),
  },
  {
    id: 'AF-002',
    reply: 'I wanted you to know that reached me.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'emotional_bid', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_show_that_the_turn_landed_emotionally',
        emotional_tone: 'gentle_open_emotion',
        must_include: ['lightly admit that the turn landed'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
    }),
  },
  {
    id: 'AF-003',
    reply: 'That did not sit right with me.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'protest_bid', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_mark_that_it_did_not_land_well',
        emotional_tone: 'bounded_protest',
        must_include: ['lightly mark that it did not land well'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
    }),
  },
  {
    id: 'AF-004',
    reply: 'We can ease back into this.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'repair_bid', delivery_style: 'single' },
      content_strategy: {
        core_message: 'make_one_small_repair_reaching_move',
        emotional_tone: 'gentle_repair_reaching',
        must_include: ['make one small repair-reaching move'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
      await_contract_blueprint: {
        expects_reply: true,
        kind: 'repair_bid',
        urgency: 1,
        response_weight: 0.2,
      },
    }),
  },
  {
    id: 'AF-005',
    reply: 'That works.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'task_confirmation', delivery_style: 'single' },
      content_strategy: {
        core_message: 'briefly_confirm_the_concrete_next_step',
        emotional_tone: 'grounded_practical',
        must_include: ['confirm the next concrete step'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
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
  },
  {
    id: 'AF-006',
    reply: 'What was that like for you?',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'open_question', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_ask_one_grounded_follow_up_question',
        emotional_tone: 'curious_and_grounded',
        must_include: ['one grounded follow-up question'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
      interaction_constraints: {
        may_ask_question: true,
        question_count_max: 1,
        may_open_new_topic: false,
        max_new_information_units: 1,
        max_emotional_intensity: 2,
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
  },
  {
    id: 'AF-007',
    reply: 'I just needed a little steadiness from this.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'reassurance_request', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_seek_a_little_reassurance_without_pressure',
        emotional_tone: 'quiet_reassurance_seeking',
        must_include: ['light reassurance seeking'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
    }),
  },
  {
    id: 'AF-008',
    reply: 'That is enough for now.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'closure', delivery_style: 'single' },
      content_strategy: {
        core_message: 'gently_settle_the_moment_without_reopening_it',
        emotional_tone: 'calm_settling',
        must_include: ['settle the moment'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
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
        reply_length: 'short',
      },
    }),
  },
  {
    id: 'AF-009',
    reply: 'I hear you. It still hurt a little.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'repair_acknowledgement', delivery_style: 'single' },
      content_strategy: {
        core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
        emotional_tone: 'restrained_hurt_with_relief',
        must_include: ['mark that the wait hurt'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
    }),
  },
  {
    id: 'AF-010',
    reply: 'I saw it.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'withdrawal_marker', delivery_style: 'single' },
      content_strategy: {
        core_message: 'acknowledge_the_reply_but_close_down_emotionally',
        emotional_tone: 'hurt_and_withdrawing',
        must_include: ['acknowledge and close down emotionally'],
        must_avoid: ['strong pressure', 'begging'],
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
  },
  {
    id: 'AF-011',
    reply: 'I wanted to bring back a small thing I noticed.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'retelling_update', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_share_a_recent_public_life_result',
        emotional_tone: 'quiet_observational',
        must_include: ['bring back a recent small thing'],
        must_avoid: ['strong pressure', 'fabrication'],
      },
    }),
  },
  {
    id: 'AF-012',
    reply: 'I wanted to bring back a small thing and tell you first.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'retelling_update', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_share_a_recent_public_life_result',
        emotional_tone: 'warm_reflective',
        must_include: ['bring back a recent small thing with medium warmth'],
        must_avoid: ['strong pressure', 'fabrication'],
      },
    }),
  },
  {
    id: 'AF-013',
    reply: 'I wanted to bring back something a little closer and tell you first.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'retelling_update', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_share_a_recent_public_life_result',
        emotional_tone: 'soft_personal_return',
        must_include: ['bring back something slightly closer without pressure'],
        must_avoid: ['strong pressure', 'fabrication'],
      },
    }),
  },
  {
    id: 'AF-014',
    reply: 'I wanted to bring back something that stayed with me.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'retelling_update', delivery_style: 'single' },
      content_strategy: {
        core_message: 'lightly_share_a_recent_public_life_result',
        emotional_tone: 'bright_return',
        must_include: ['bring back a vivid recent small thing'],
        must_avoid: ['strong pressure', 'fabrication'],
      },
    }),
  },
  {
    id: 'AF-015',
    reply: 'Thank you for the gift. You crossed my mind.',
    plan: makePlan({
      content_strategy: {
        core_message: 'gently_reach_out_without_pressure',
        emotional_tone: 'shy_but_warm',
        must_include: ['briefly acknowledge the gift without pressure'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
      },
    }),
  },
];

const MISMATCH_CASES: Array<{
  id: string;
  reply: string;
  plan: ReplyBehaviorPlan;
  expected_errors?: string[];
}> = [
  { id: 'AF-101', reply: 'I saw it.', plan: VALID_CASES[0]!.plan },
  { id: 'AF-102', reply: 'I saw it.', plan: VALID_CASES[1]!.plan },
  { id: 'AF-103', reply: 'I saw it.', plan: VALID_CASES[2]!.plan },
  { id: 'AF-104', reply: 'I saw it.', plan: VALID_CASES[3]!.plan },
  { id: 'AF-105', reply: 'I saw it.', plan: VALID_CASES[4]!.plan },
  { id: 'AF-106', reply: 'You crossed my mind.', plan: VALID_CASES[5]!.plan },
  { id: 'AF-107', reply: 'You crossed my mind.', plan: VALID_CASES[6]!.plan },
  { id: 'AF-108', reply: 'You crossed my mind.', plan: VALID_CASES[7]!.plan },
  { id: 'AF-109', reply: 'I saw it.', plan: VALID_CASES[8]!.plan },
  { id: 'AF-110', reply: 'You crossed my mind.', plan: VALID_CASES[9]!.plan },
  { id: 'AF-111', reply: 'You crossed my mind.', plan: VALID_CASES[10]!.plan },
  { id: 'AF-112', reply: 'We can ease back into this.', plan: VALID_CASES[7]!.plan },
  {
    id: 'AF-113',
    reply: 'Okay, we can do that.',
    plan: makePlan({
      speech_act_blueprint: { act_type: 'task_confirmation', delivery_style: 'single' },
      content_strategy: {
        core_message: 'briefly_confirm_the_concrete_next_step',
        emotional_tone: 'grounded_practical',
        must_include: ['send the calendar invite tonight'],
        must_avoid: ['strong pressure', 'begging', 'accusation'],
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
    expected_errors: ['CONTENT_FRAME_MISMATCH', 'TASK_CONFIRMATION_REFERENCE_MISSING'],
  },
];

describe('content-frame regression matrix', () => {
  for (const testCase of VALID_CASES) {
    it(`${testCase.id} passes the expected content frame`, () => {
      const result = enforceLimitedReply({
        reply: testCase.reply,
        actions: [{ type: 'reply', content: testCase.reply, delivery_mode: 'single' }],
        plan: testCase.plan,
        language: 'en',
        limited_s2_attempted: true,
        limited_s2_act_eligible: true,
        enforce_planner_delivery_style: true,
      });

      expect(result.enforcement).toBe('validated_passthrough');
      expect(result.validation_errors).toEqual([]);
      expect(result.reply).toBe(testCase.reply);
    });
  }

  for (const testCase of MISMATCH_CASES) {
    it(`${testCase.id} fails on content-frame mismatch`, () => {
      const result = enforceLimitedReply({
        reply: testCase.reply,
        actions: [{ type: 'reply', content: testCase.reply, delivery_mode: 'single' }],
        plan: testCase.plan,
        language: 'en',
        limited_s2_attempted: true,
        limited_s2_act_eligible: true,
        enforce_planner_delivery_style: true,
      });

      expect(result.enforcement).toBe('safe_fallback');
      expect(result.validation_errors).toContain('CONTENT_FRAME_MISMATCH');
      for (const error of testCase.expected_errors ?? []) {
        expect(result.validation_errors).toContain(error);
      }
    });
  }
});
