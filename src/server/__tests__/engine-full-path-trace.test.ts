import { describe, expect, it } from 'vitest';
import { buildBehaviorTraceStageEnvelope } from '../behavior-trace-stage-envelope.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { ActionList, CoordinatorEvent } from '../../coordinator/types.js';
import type { FullPathEvidenceSnapshot } from '../../types/debug.js';

function makeMinimalResult(): ActionList {
  return {
    trace_id: 'trace-001',
    decision: 'reply',
    actions: [],
    metrics: { elapsed_ms: 100 },
    impulse: { fire: false, score: 0, narrative: '' },
    emotion: {
      current: { valence: 0.5, arousal: 0.3, dominance: 0.5 },
      baseline: { valence: 0.5, arousal: 0.3, dominance: 0.5 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      last_interaction: '2026-03-31T10:00:00.000Z',
      session_start: '2026-03-31T09:00:00.000Z',
    },
    system1: {
      emotional_interpretation: '',
      impulse_narrative: '',
      wi_expansion: [],
      memory_consolidation: null,
      social_actions: [],
      event_classification: { importance: 'normal' },
    },
    reply: 'hello',
  } as unknown as ActionList;
}

function makeMinimalEvent(): CoordinatorEvent {
  return {
    trigger: 'user_message',
    content: 'stay with me for a bit',
    timestamp: '2026-03-31T10:00:00.000Z',
    metadata: {
      client_id: 'user-a',
      session_id: 'session-a',
      domain_profile: 'companion_safe',
      request_behavior_overlay: {
        relationship: { effective_level: 4, warmth_boosted: true },
      },
    },
  };
}

describe('full-path trace evidence envelope', () => {
  it('includes full_path_evidence when provided', () => {
    const evidence: FullPathEvidenceSnapshot = {
      request_overlay: {
        relationship: { effective_level: 4, warmth_boosted: true },
      },
      behavior_state_pre: {
        schema_version: 1,
        identity: {
          tenant_id: 'test',
          character_id: 'char-1',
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
          cadence_baseline_hours: 6,
          interaction_momentum: 0,
        },
        relationship_profile: {
          familiarity_score: 50,
          trust_score: 50,
          attachment_score: 50,
          safety_score: 80,
          initiative_habit: 20,
          rupture_load: 0,
          power_dynamic: 50,
        },
        personality_profile: {
          initiative: 50,
          inhibition: 50,
          expressivity: 50,
          attachment_need: 50,
          boundary_sensitivity: 50,
          conflict_reactivity: 50,
        },
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: [] },
        current_emotion_state: { valence: 0.5, arousal: 0.3, sparse_tags: {} },
        cognitive_modifiers: [],
        threshold_overrides: {},
        await_contract: { status: 'none' },
      },
      behavior_state_post: null,
      delivery_projection: {
        segment_source: 'explicit',
        display_segments: [{ type: 'dialogue', content: 'hello' }],
      },
    };

    const envelope = buildBehaviorTraceStageEnvelope({
      result: makeMinimalResult(),
      enrichedEvent: makeMinimalEvent(),
      limitedPlan: null,
      fullPathEvidence: evidence,
    });

    expect(envelope.full_path_evidence).toBeDefined();
    expect(envelope.full_path_evidence?.request_overlay).toEqual(
      expect.objectContaining({
        relationship: expect.objectContaining({ effective_level: 4 }),
      }),
    );
    expect(envelope.full_path_evidence?.behavior_state_pre?.relationship_profile.trust_score).toBe(50);
    expect(envelope.full_path_evidence?.delivery_projection?.segment_source).toBe('explicit');
  });

  it('omits full_path_evidence when not provided', () => {
    const envelope = buildBehaviorTraceStageEnvelope({
      result: makeMinimalResult(),
      enrichedEvent: makeMinimalEvent(),
      limitedPlan: null,
    });

    expect(envelope.full_path_evidence).toBeUndefined();
  });
});
