import { describe, expect, it } from 'vitest';
import { buildS2SystemPrompt } from '../prompt.js';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import type { RuntimeState } from '../../state/types.js';
import type { EventInterpretationOutput } from '../../event-processor/index.js';
import type { ResolvedDomainPolicy } from '../../domain-policy/index.js';
import type { StructuredToolResultContext } from '../tool-result-context.js';
import type { RetellingContextSummary } from '../../../server/behavior-kernel-retelling-context.js';
import { buildOptionalExecutionContext } from '../tool-result-context.js';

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
      sparse_tags: {
        longing: 18,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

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
      must_include: ['lightly express remembering the user'],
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

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'steady',
      interaction_read: 'open',
      primary_meaning: 'gentle reconnection',
      significance: 0.62,
    },
    signals: {
      warmth: 3,
      engagement: 2,
      repair: 0,
      boundary: 1,
    },
    affect_delta_hint: {
      valence: 4,
      arousal: 8,
      tags: {},
    },
    relationship_delta_hint: {
      trust: 1,
      safety: 1,
      rupture_load: 0,
      interaction_momentum: 2,
      initiative_habit: 0,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 16,
      reply_pressure: 'low',
      delivery_bias: 'single',
      await_reply_from_user: true,
    },
  };
}

function makeDomainPolicy(): ResolvedDomainPolicy {
  return {
    domain_profile: 'creator_adult',
    capability_profile: {
      planner_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
      proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
      blocked_tone_tags: [],
      blocked_intimacy_modes: [],
      romantic_allowed: true,
      flirting_allowed: true,
      explicit_adult_allowed: false,
      roleplay_allowed: false,
      image_suggestion_allowed: false,
      voice_intimacy_allowed: true,
      allow_outing_offer: true,
      allow_media_payload: false,
      allow_tool_orchestration: false,
    },
    s1_policy: {
      interpretation_profile: 'creator_adult',
      boundary_bias: 'moderate',
      semantic_frame: 'creator_bounded',
    },
    goal_policy: {
      domain_goals: ['maintain_engagement'],
      character_goal_hints: ['preserve_connection'],
      allowed_turn_goal_tags: ['propose_public_dispatch'],
    },
    s2_route_policy: {
      route_family: 'adult',
      model_family_hint: 'adult_creator',
      blocked_routes: ['sfw_companion', 'therapeutic_guarded'],
    },
    await_contract_policy: {
      allowed_kinds: ['closure', 'low_pressure_checkin'],
      max_urgency: 1,
      allow_repeated_high_urgency: false,
      high_urgency_threshold: 1,
      repeated_high_urgency_cooldown_turns: 2,
    },
    boundary_policy: {
      block_proactive_intimacy: true,
      block_explicit_content: true,
      require_creator_consent: true,
      forbidden_tones: [],
      persona_fidelity_lock: false,
      escalation_signal_reserved: true,
    },
    creator_consent: null,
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

function makeRetellingContext(): RetellingContextSummary {
  return {
    anchor_kind: 'social_echo_return',
    anchor_summary: 'A small public moment to bring back.',
    retelling_pressure: 'medium',
    relationship_rendering: 'soft_personal_return',
    fact_stability_rule: 'Preserve hard public event anchors. Do not contradict already published facts.',
  };
}

describe('buildS2SystemPrompt', () => {
  it('renders hard MUST/MUST NOT constraint translations for planner limits', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan(),
      situation_summary: 'The user sent a short message after a calm gap.',
    });

    expect(prompt).toContain('You MUST ask zero questions.');
    expect(prompt).toContain('You MUST NOT disguise a question as a rhetorical question.');
    expect(prompt).toContain('You MUST NOT open a new topic.');
    expect(prompt).toContain('You MUST NOT add background information, future plans, or side threads beyond the approved message goal.');
    expect(prompt).toContain('You MUST NOT beg. You MUST NOT plead. You MUST NOT become clingy. You MUST NOT lower your dignity.');
    expect(prompt).toContain('You MUST NOT accuse. You MUST NOT assign blame. You MUST NOT imply moral failure.');
    expect(prompt).toContain('You MUST end softly.');
    expect(prompt).toContain('You MUST return only the final user-visible text.');
  });

  it('surfaces tool and media blueprint slots explicitly outside the raw planner JSON', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        tool_orchestration_blueprint: {
          tool_needed: true,
          tool_family: 'calendar',
          goal_alignment: 'schedule_reconnect',
          user_visible: false,
          blocking: false,
        },
        media_payload_blueprint: {
          enabled: true,
          artifact_type: 'image',
          delivery_presentation: 'in_character_message',
          source_mode: 'asset_library',
          artifact_intent: 'share_memory',
          caption_required: true,
        },
      }),
      situation_summary: 'The user came back after a soft silence.',
    });

    expect(prompt).toContain('Tool Orchestration Blueprint:');
    expect(prompt).toContain('"tool_family":"calendar"');
    expect(prompt).toContain('Media Payload Blueprint:');
    expect(prompt).toContain('"artifact_intent":"share_memory"');
    expect(prompt).toContain('You MUST NOT narrate imaginary tool completion.');
    expect(prompt).toContain('You MUST NOT emit attachment markup');
  });

  it('renders structured tool-result context as an explicit compact block', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan(),
      situation_summary: 'The user asked for a concrete next step.',
      tool_result_context: makeStructuredToolResultContext(),
    });

    expect(prompt).toContain('Tool Result Lifecycle Context:');
    expect(prompt).toContain('"tool_family":"calendar"');
    expect(prompt).toContain('"status":"success"');
    expect(prompt).toContain('"result_summary":"Found one suitable evening slot next week."');
  });

  it('renders a unified optional execution context bundle with media and outing summaries', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        tool_orchestration_blueprint: {
          tool_needed: true,
          tool_family: 'calendar',
          goal_alignment: 'schedule_reconnect',
          user_visible: false,
          blocking: false,
        },
        media_payload_blueprint: {
          enabled: true,
          artifact_type: 'image',
          delivery_presentation: 'in_character_message',
          source_mode: 'asset_library',
          artifact_intent: 'share_memory',
          caption_required: true,
        },
        outing_offer_blueprint: {
          enabled: true,
          offer_type: 'public_dispatch',
          dispatch_intent: 'gentle_public_presence',
          intent_summary: 'Bring back a small public-life update.',
          candidate_hubs: ['the_midnight_convenience_store'],
          tone_profile: 'share_not_beg',
          user_visible_pitch: 'I might wander a little and bring it back to you.',
          shadow_ref: 'shadow:alan',
          public_identity_handle: null,
        },
      }),
      situation_summary: 'A structured optional execution bundle is available.',
      optional_execution_context: buildOptionalExecutionContext({
        plan: makePlan({
          tool_orchestration_blueprint: {
            tool_needed: true,
            tool_family: 'calendar',
            goal_alignment: 'schedule_reconnect',
            user_visible: false,
            blocking: false,
          },
          media_payload_blueprint: {
            enabled: true,
            artifact_type: 'image',
            delivery_presentation: 'in_character_message',
            source_mode: 'asset_library',
            artifact_intent: 'share_memory',
            caption_required: true,
          },
          outing_offer_blueprint: {
            enabled: true,
            offer_type: 'public_dispatch',
            dispatch_intent: 'gentle_public_presence',
            intent_summary: 'Bring back a small public-life update.',
            candidate_hubs: ['the_midnight_convenience_store'],
            tone_profile: 'share_not_beg',
            user_visible_pitch: 'I might wander a little and bring it back to you.',
            shadow_ref: 'shadow:alan',
            public_identity_handle: null,
          },
        }),
      }),
    });

    expect(prompt).toContain('Optional Execution Context Bundle:');
    expect(prompt).toContain('Tool Result Lifecycle Context:');
    expect(prompt).toContain('"status":"planned_only"');
    expect(prompt).toContain('Media Execution Context Summary:');
    expect(prompt).toContain('"artifact_intent":"share_memory"');
    expect(prompt).toContain('Outing Execution Context Summary:');
    expect(prompt).toContain('"candidate_hubs":["the_midnight_convenience_store"]');
  });

  it('renders tool orchestration policy summary when domain policy blocks broker execution', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        tool_orchestration_blueprint: {
          tool_needed: true,
          tool_family: 'calendar',
          goal_alignment: 'schedule_reconnect',
          user_visible: false,
          blocking: true,
        },
      }),
      situation_summary: 'A blocked tool request should remain visible to S2 as policy context.',
      domain_policy: makeDomainPolicy(),
    });

    expect(prompt).toContain('Tool Orchestration Policy Summary:');
    expect(prompt).toContain('"allowed":false');
    expect(prompt).toContain('"reason":"domain_disabled"');
    expect(prompt).toContain('"broker_mode":"none"');
  });

  it('renders retelling context and staged cognitive modifier proposals when present', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        cognitive_modifier_proposals: [
          {
            tag: 'feeling_ignored',
            intensity: 62,
            ttl_hours: 24,
            rationale: 'Recent silence is still carrying weight.',
          },
        ],
      }),
      situation_summary: 'A soft retelling is appropriate here.',
      retelling_context: makeRetellingContext(),
    });

    expect(prompt).toContain('Retelling Context:');
    expect(prompt).toContain('"relationship_rendering":"soft_personal_return"');
    expect(prompt).toContain('Cognitive Modifier Proposals:');
    expect(prompt).toContain('"tag":"feeling_ignored"');
  });

  it('renders await-reply and single-question rules as hard constraints', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'open_question',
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
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'open_question',
          urgency: 1,
          response_weight: 0.3,
        },
      }),
      situation_summary: 'The user shared something that invites one grounded follow-up.',
    });

    expect(prompt).toContain('You MUST ask at most one question. You MUST NEVER exceed one.');
    expect(prompt).toContain('You MUST end in a way that clearly expects a response.');
    expect(prompt).toContain('You MUST NOT violate the question limit or the emotional-intensity cap.');
    expect(prompt).toContain('Delivery & Formatting Rule: SINGLE');
  });

  it('renders interpretation context and domain constraint summary when provided', () => {
    const prompt = buildS2SystemPrompt({
      state: {
        ...makeState(),
        identity: {
          ...makeState().identity,
          domain_profile: 'creator_adult',
        },
      },
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['bring back one small thing'],
          must_avoid: ['pressure'],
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
      }),
      situation_summary: 'A pending retelling hook is being answered.',
      interpretation: makeInterpretation(),
      domain_policy: makeDomainPolicy(),
    });

    expect(prompt).toContain('Character Identity & Domain:');
    expect(prompt).toContain('"domain_profile":"creator_adult"');
    expect(prompt).toContain('Interpretation Context:');
    expect(prompt).toContain('"interaction_read":"open"');
    expect(prompt).toContain('"primary_meaning":"gentle reconnection"');
    expect(prompt).toContain('Domain Constraint Summary:');
    expect(prompt).toContain('"outing_allowed":true');
    expect(prompt).toContain('"await_contract_max_urgency":1');
    expect(prompt).toContain('"proactive_intimacy_blocked":true');
    expect(prompt).toContain('"persona_fidelity_lock":false');
    expect(prompt).toContain('"semantic_frame":"creator_bounded"');
    expect(prompt).toContain('"route_family":"adult"');
    expect(prompt).toContain('"model_family_hint":"adult_creator"');
    expect(prompt).toContain('"romantic_allowed":true');
    expect(prompt).toContain('"flirting_allowed":true');
    expect(prompt).toContain('"explicit_adult_allowed":false');
    expect(prompt).toContain('"voice_intimacy_allowed":true');
  });

  it('renders relationship trajectory and recent interaction pattern summaries', () => {
    const prompt = buildS2SystemPrompt({
      state: {
        ...makeState(),
        temporal_context: {
          ...makeState().temporal_context,
          last_user_message_at: '2026-03-12T08:00:00.000Z',
          last_character_message_at: '2026-03-12T07:30:00.000Z',
          cadence_baseline_hours: 6,
          interaction_momentum: 72,
        },
        relationship_profile: {
          ...makeState().relationship_profile,
          trust_score: 86,
          familiarity_score: 83,
          safety_score: 82,
          attachment_score: 80,
        },
      },
      plan: makePlan(),
      situation_summary: 'The user came back faster than usual.',
    });

    expect(prompt).toContain('Relationship Trajectory Context:');
    expect(prompt).toContain('"trajectory":"warming"');
    expect(prompt).toContain('"relationship_depth":"deep"');
    expect(prompt).toContain('Recent Interaction Pattern Summary:');
    expect(prompt).toContain('"cadence_baseline_hours":6');
    expect(prompt).toContain('"last_gap_hours":0.5');
    expect(prompt).toContain('"cadence_deviation_hours":-5.5');
  });

  it('renders cooling trajectory and active threshold overrides when present', () => {
    const prompt = buildS2SystemPrompt({
      state: {
        ...makeState(),
        temporal_context: {
          ...makeState().temporal_context,
          last_user_message_at: '2026-03-11T00:00:00.000Z',
          last_character_message_at: '2026-03-10T18:00:00.000Z',
          cadence_baseline_hours: 4,
          interaction_momentum: 12,
        },
        relationship_profile: {
          ...makeState().relationship_profile,
          trust_score: 62,
          familiarity_score: 58,
          safety_score: 60,
          attachment_score: 55,
        },
        threshold_overrides: {
          trigger_initiative: 10,
          trigger_protest: -4,
        },
      },
      plan: makePlan(),
      situation_summary: 'The rhythm has cooled and initiative thresholds are being adjusted.',
    });

    expect(prompt).toContain('Relationship Trajectory Context:');
    expect(prompt).toContain('"trajectory":"cooling"');
    expect(prompt).toContain('"relationship_depth":"mid"');
    expect(prompt).toContain('Threshold Override Summary:');
    expect(prompt).toContain('"trigger_initiative":10');
    expect(prompt).toContain('"trigger_protest":-4');
    expect(prompt).toContain('"has_active_overrides":true');
  });

  it('renders highlighted planner sub-blocks and explicit content-frame declaration', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_bid',
          delivery_style: 'short_split',
        },
        content_strategy: {
          core_message: 'offer_a_small_repairing_reach_without_pressure',
          emotional_tone: 'careful_repair',
          must_include: ['small repairing move'],
          must_avoid: ['accusation'],
        },
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'repair_bid',
          urgency: 1,
          response_weight: 0.2,
        },
      }),
      situation_summary: 'The user made a small move back toward repair.',
      interpretation: makeInterpretation(),
    });

    expect(prompt).toContain('Highlighted Planner Sub-blocks:');
    expect(prompt).toContain('Speech Act Blueprint:');
    expect(prompt).toContain('Content Strategy:');
    expect(prompt).toContain('Interaction Constraints:');
    expect(prompt).toContain('Await Contract Blueprint:');
    expect(prompt).toContain('Target Content Frame:');
    expect(prompt).toContain('"act_type":"repair_bid"');
    expect(prompt).toContain('"emotional_tone":"careful_repair"');
    expect(prompt).toContain('You MUST produce output that clearly matches the repair content frame.');
    expect(prompt).toContain('You MUST NOT drift into a different act frame than the target content frame.');
    expect(prompt).toContain('You MUST NOT produce content matching these alternative frames:');
    expect(prompt).toContain('Optional Execution Blocks:');
    expect(prompt).toContain('Outing Offer Blueprint:');
  });

  it('adds dry-builder voice guidance for repair and retelling turns', () => {
    const repairPrompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'repair_acknowledgement',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
          emotional_tone: 'restrained_hurt_with_relief',
          must_include: ['acknowledge the explanation'],
          must_avoid: ['accusation'],
        },
      }),
      situation_summary: 'The user apologized after a delay.',
    });

    expect(repairPrompt).toContain('Voice Execution Priorities:');
    expect(repairPrompt).toContain(
      'Prefer compact, concrete phrasing over generic companion-bot softness.',
    );
    expect(repairPrompt).toContain(
      'For repair turns, sound like a dry builder: direct, slightly awkward, and grounded in impact, reset, or stability.',
    );
    expect(repairPrompt).toContain(
      'You MUST avoid polished therapeutic repair language or over-explaining the feeling.',
    );

    const retellingPrompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'warm_reflective',
          must_include: ['share one small recent thing'],
          must_avoid: ['pressure'],
        },
      }),
      situation_summary: 'A small public-life thing is worth bringing back.',
    });

    expect(retellingPrompt).toContain(
      'For retelling turns, bring back one observed thing with a crisp hook instead of narrating longing.',
    );
  });

  it('renders a target content frame declaration for every current act type', () => {
    const actTypes: ReplyBehaviorPlan['speech_act_blueprint']['act_type'][] = [
      'low_pressure_checkin',
      'emotional_bid',
      'task_confirmation',
      'open_question',
      'reassurance_request',
      'closure',
      'repair_acknowledgement',
      'withdrawal_marker',
      'retelling_update',
      'repair_bid',
      'protest_bid',
    ];

    for (const actType of actTypes) {
      const prompt = buildS2SystemPrompt({
        state: makeState(),
        plan: makePlan({
          speech_act_blueprint: {
            act_type: actType,
            delivery_style: 'single',
          },
        }),
        situation_summary: `Exercise ${actType}.`,
      });

      expect(prompt).toContain('Target Content Frame:');
      expect(prompt).toContain(`"act_type":"${actType}"`);
      expect(prompt).toContain('You MUST NOT drift into a different act frame than the target content frame.');
    }
  });

  it('adds explicit Chinese reply guidance when the latest user message is Chinese', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan(),
      situation_summary: 'Latest user message: 你今天在忙什么？',
    });

    expect(prompt).toContain('Output Language Guidance:');
    expect(prompt).toContain('"preferred_reply_language":"zh"');
    expect(prompt).toContain('If the latest user message is in Chinese, you MUST reply in Chinese.');
    expect(prompt).toContain('Do NOT switch to English unless the user explicitly switches language.');
  });

  it('declares the explicit narration marker output contract', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan(),
      situation_summary: 'The user said hello.',
    });

    expect(prompt).toContain('Final Output Contract:');
    expect(prompt).toContain(
      'If you include narration or action beats, you MUST wrap each narration beat in **double asterisks**.',
    );
    expect(prompt).toContain(
      'Any user-visible text outside **double-asterisk narration beats** is treated as dialogue.',
    );
    expect(prompt).toContain(
      'You MUST NOT use single-asterisk actions, bullet lists, headings, code blocks, or any markup other than **double-asterisk narration beats**.',
    );
  });
});
