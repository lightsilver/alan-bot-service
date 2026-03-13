import { describe, expect, it } from 'vitest';
import { buildArtifactBundle } from '../types.js';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import type { RuntimeState } from '../../state/types.js';
import { beginDeliveryAttempt, commitDeliveryAttempt } from '../../delivery/commit.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    },
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: null,
      last_state_settled_at: null,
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
    goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
    current_emotion_state: { valence: 0, arousal: 20, sparse_tags: {} },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makePlan(artifact_type: 'image' | 'voice_note' | 'link'): ReplyBehaviorPlan {
  return {
    action_decision: { suggest_will_reply: true, suggest_delay_seconds: 8 },
    speech_act_blueprint: { act_type: 'low_pressure_checkin', delivery_style: 'single' },
    content_strategy: {
      core_message: 'share_artifact_gently',
      emotional_tone: 'warm',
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
      enabled: true,
      artifact_type,
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: artifact_type === 'image' ? 'intimate_selfie' : artifact_type === 'voice_note' ? 'voice_reassurance' : 'share_link',
      caption_required: true,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
  };
}

describe('artifact delivery contract', () => {
  it('builds system-managed bundles for image, voice_note, and link without asking S2 to invent attachment markup', () => {
    for (const type of ['image', 'voice_note', 'link'] as const) {
      const bundle = buildArtifactBundle(makePlan(type));
      expect(bundle).not.toBeNull();
      if (!bundle) throw new Error('expected artifact bundle');
      expect(bundle.artifacts[0].type).toBe(type);
      expect(bundle.presentation).toBe('in_character_message');
    }
  });

  it('keeps S2 text-only while delivery carries the artifact bundle separately and commits it as a user-visible payload', () => {
    const attempt = beginDeliveryAttempt({
      state: makeState(),
      plan: makePlan('image'),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '给你看一张。',
    });

    expect(attempt.staged.artifact_bundle?.artifacts[0].type).toBe('image');
    expect(attempt.next_state.await_contract.status).toBe('none');

    const committed = commitDeliveryAttempt(attempt, {
      committed_at: '2026-03-07T12:00:09.000Z',
    });
    expect(committed.committed_delivery.message_text).toBe('给你看一张。');
    expect(committed.committed_delivery.artifact_bundle?.artifacts[0].type).toBe('image');
  });
});
