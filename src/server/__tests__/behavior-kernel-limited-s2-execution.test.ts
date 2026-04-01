import { describe, expect, it, vi } from 'vitest';
import { runLimitedS2Execution } from '../behavior-kernel-limited-s2-execution.js';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { StructuredToolResultContext } from '../../behavior/s2-execution/tool-result-context.js';
import { buildOptionalExecutionContext } from '../../behavior/s2-execution/tool-result-context.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'alan-test',
      user_id: 'user-a',
      session_id: 'session-a',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 70,
      trust_score: 82,
      attachment_score: 68,
      safety_score: 79,
      initiative_habit: 32,
      rupture_load: 4,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 35,
      inhibition: 70,
      expressivity: 40,
      attachment_need: 60,
      boundary_sensitivity: 55,
      conflict_reactivity: 30,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 8,
      arousal: 22,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makePlan(actType: ReplyBehaviorPlan['speech_act_blueprint']['act_type']): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: actType,
      delivery_style: actType === 'task_confirmation' ? 'single' : 'short_split',
    },
    content_strategy: {
      core_message: actType === 'task_confirmation'
        ? 'briefly_confirm_the_concrete_next_step'
        : 'gently_reach_out_without_pressure',
      emotional_tone: actType === 'task_confirmation' ? 'grounded_practical' : 'shy_but_warm',
      must_include: ['one allowed move'],
      must_avoid: ['pressure'],
    },
    interaction_constraints: {
      may_ask_question: actType === 'low_pressure_checkin',
      question_count_max: actType === 'low_pressure_checkin' ? 1 : 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 0,
      ending_shape: actType === 'low_pressure_checkin' ? 'open_loop' : 'soft_close',
      reply_length: actType === 'task_confirmation' ? 'micro' : 'short',
    },
    tool_orchestration_blueprint: {
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
    },
    media_payload_blueprint: {
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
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
    await_contract_blueprint: {
      expects_reply: actType === 'low_pressure_checkin',
      kind: actType === 'task_confirmation' ? 'task_confirmation' : 'low_pressure_checkin',
      urgency: actType === 'task_confirmation' ? 0 : 1,
      response_weight: actType === 'task_confirmation' ? 0 : 0.25,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

function makeStructuredToolResultContext(): StructuredToolResultContext {
  return {
    tool_family: 'calendar',
    source: 'tool_result',
    status: 'success',
    goal_alignment: 'schedule_reconnect',
    user_visible: false,
    result_summary: 'Found one suitable evening slot next week.',
    provenance_label: 'calendar.lookup',
    broker_id: null,
    failure_node: null,
    failure_summary: null,
    requested_at: null,
    resolved_at: null,
  };
}

describe('runLimitedS2Execution', () => {
  it('skips live S2 for acts outside the first-cut allowlist', async () => {
    const executePrompt = vi.fn();
    const futurePlan: ReplyBehaviorPlan = {
      ...makePlan('withdrawal_marker'),
      speech_act_blueprint: {
        act_type: 'unknown_future_act' as any,
        delivery_style: 'single' as ReplyBehaviorPlan['speech_act_blueprint']['delivery_style'],
      },
    };

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: futurePlan,
      situation_summary: 'The user replied dismissively.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(false);
    expect(result.attempted).toBe(false);
    expect(result.reply).toBeUndefined();
    expect(executePrompt).not.toHaveBeenCalled();
  });

  it('runs live S2 for low_pressure_checkin and returns the generated reply', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'You crossed my mind.' }));

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('low_pressure_checkin'),
      situation_summary: 'The user sent a small reconnection message.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toBe('You crossed my mind.');
    expect(executePrompt).toHaveBeenCalledTimes(1);
  });

  it('converts validated split markers into delivery delimiters before returning the reply', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'You crossed my mind.[SPLIT]Just a small thought.' }));

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('low_pressure_checkin'),
      situation_summary: 'The user sent a small reconnection message.',
      language: 'en',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toContain('[SPLIT]');
    expect(executePrompt).toHaveBeenCalledTimes(1);
  });

  it('passes structured tool-result context into the assembled S2 prompt', async () => {
    const executePrompt = vi.fn(async (prompt) => {
      expect(prompt.system).toContain('Tool Result Lifecycle Context:');
      expect(prompt.system).toContain('"tool_family":"calendar"');
      return { text: 'You crossed my mind.' };
    });

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('low_pressure_checkin'),
      situation_summary: 'The user asked for a concrete next step.',
      tool_result_context: makeStructuredToolResultContext(),
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.reply).toBe('You crossed my mind.');
    expect(executePrompt).toHaveBeenCalledTimes(1);
  });

  it('passes the unified optional execution context bundle into the assembled S2 prompt', async () => {
    const plan = makePlan('low_pressure_checkin');
    plan.tool_orchestration_blueprint = {
      tool_needed: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      blocking: false,
    };
    plan.media_payload_blueprint = {
      enabled: true,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'share_memory',
      caption_required: true,
    };
    plan.outing_offer_blueprint = {
      enabled: true,
      offer_type: 'public_dispatch',
      dispatch_intent: 'gentle_public_presence',
      intent_summary: 'Bring back a small public-life update.',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      user_visible_pitch: 'I might wander a little and bring it back to you.',
      shadow_ref: 'shadow:alan',
      public_identity_handle: null,
    };

    const executePrompt = vi.fn(async (prompt) => {
      expect(prompt.system).toContain('Optional Execution Context Bundle:');
      expect(prompt.system).toContain('Media Execution Context Summary:');
      expect(prompt.system).toContain('Outing Execution Context Summary:');
      return { text: 'You crossed my mind.' };
    });

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan,
      situation_summary: 'The user asked for a concrete next step.',
      optional_execution_context: buildOptionalExecutionContext({ plan }),
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.reply).toBe('You crossed my mind.');
    expect(executePrompt).toHaveBeenCalledTimes(1);
  });

  it('threads behavior_profile and cognitive_projection into the assembled S2 prompt', async () => {
    const executePrompt = vi.fn(async (prompt) => {
      expect(prompt.system).toContain('Character Behavior Profile (from card):');
      expect(prompt.system).toContain('"speech_style":"dry_builder"');
      expect(prompt.system).toContain('Character Inner Monologue (from cognitive processing):');
      expect(prompt.system).toContain('"I should keep this light but not distant."');
      return { text: 'You crossed my mind.' };
    });

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('low_pressure_checkin'),
      situation_summary: 'The user sent a small reconnection message.',
      behavior_profile: {
        speech_style: 'dry_builder',
        attachment_style: 'steady_guarded',
        boundary_style: 'firm_soft',
        need_excavation_style: 'light_probe',
      },
      cognitive_projection: 'I should keep this light but not distant.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.reply).toBe('You crossed my mind.');
    expect(executePrompt).toHaveBeenCalledTimes(1);
  });

  it('treats open_question, closure, and reassurance_request as eligible live S2 acts', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'stub reply' }));

    const openQuestion = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('open_question'),
      situation_summary: 'The user invited one grounded follow-up.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const closure = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('closure'),
      situation_summary: 'The moment should settle calmly.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const reassurance = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('reassurance_request'),
      situation_summary: 'The user is quietly looking for steadiness.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(openQuestion.eligible).toBe(true);
    expect(closure.eligible).toBe(true);
    expect(reassurance.eligible).toBe(true);
    expect(executePrompt).toHaveBeenCalledTimes(3);
  });

  it('treats the remaining V1 acts as eligible live S2 acts', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'stub reply' }));

    const emotionalBid = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('emotional_bid'),
      situation_summary: 'The user shared a moment that landed emotionally.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const repairBid = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('repair_bid'),
      situation_summary: 'The user is making a small move toward repair.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const repairAck = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('repair_acknowledgement'),
      situation_summary: 'The user explained a painful delay.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const protestBid = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('protest_bid'),
      situation_summary: 'The user pushed on something that did not land well.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const withdrawal = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('withdrawal_marker'),
      situation_summary: 'The user replied dismissively.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });
    const retelling = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('retelling_update'),
      situation_summary: 'The user came back while a retelling hook is pending.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(emotionalBid.eligible).toBe(true);
    expect(repairBid.eligible).toBe(true);
    expect(repairAck.eligible).toBe(true);
    expect(protestBid.eligible).toBe(true);
    expect(withdrawal.eligible).toBe(true);
    expect(retelling.eligible).toBe(true);
    expect(executePrompt).toHaveBeenCalledTimes(6);
  });

  it('captures provider failure as a non-throwing attempted execution', async () => {
    const executePrompt = vi.fn(async () => {
      throw new Error('provider unavailable');
    });

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('task_confirmation'),
      situation_summary: 'The user confirmed the next step.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toBeUndefined();
    expect(result.failure_reason).toBe('S2_TRANSPORT_FAILED');
  });

  it('treats degraded placeholder output as an execution failure', async () => {
    const executePrompt = vi.fn(async () => ({ text: '...' }));

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('retelling_update'),
      situation_summary: 'A retelling hook is pending.',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toBeUndefined();
    expect(result.failure_reason).toBe('S2_CONSTRAINT_VIOLATION');
  });

  it('rejects a low-pressure live S2 reply that drifts into emotional_bid framing', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'I wanted you to know that reached me.' }));

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: makePlan('low_pressure_checkin'),
      situation_summary: 'The user sent a small reconnection message.',
      language: 'en',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toBeUndefined();
    expect(result.failure_reason).toBe('S2_CONSTRAINT_VIOLATION');
  });

  it('rejects a task_confirmation live S2 reply that omits the concrete next step reference', async () => {
    const executePrompt = vi.fn(async () => ({ text: 'Okay, we can do that.' }));

    const result = await runLimitedS2Execution({
      state: makeState(),
      plan: {
        ...makePlan('task_confirmation'),
        content_strategy: {
          core_message: 'briefly_confirm_the_concrete_next_step',
          emotional_tone: 'grounded_practical',
          must_include: ['send the calendar invite tonight'],
          must_avoid: ['opening a new topic'],
        },
      },
      situation_summary: 'The user confirmed that the invite should go out tonight.',
      language: 'en',
      system2Config: {
        baseUrl: 'http://example.invalid',
        model: 'test-s2',
        maxTokens: 64,
      },
      executePrompt,
    });

    expect(result.eligible).toBe(true);
    expect(result.attempted).toBe(true);
    expect(result.reply).toBeUndefined();
    expect(result.failure_reason).toBe('S2_CONSTRAINT_VIOLATION');
  });
});
