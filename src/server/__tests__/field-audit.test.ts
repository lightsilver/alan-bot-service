import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../../behavior/state/types.js';
import {
  buildFieldAuditReport,
  formatFieldAuditLogLines,
} from '../field-audit.js';

function makeState(overrides?: Partial<RuntimeState>): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'ws-a',
      character_id: 'char-a',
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
      interaction_momentum: 74,
    },
    relationship_profile: {
      familiarity_score: 0,
      trust_score: 55,
      attachment_score: 0,
      safety_score: 61,
      initiative_habit: 22,
      rupture_load: 0,
      power_dynamic: 37,
    },
    personality_profile: {
      initiative: 54,
      inhibition: 80,
      expressivity: 58,
      attachment_need: 66,
      boundary_sensitivity: 66,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 3,
      arousal: 22,
      sparse_tags: {
        joy: 5,
        trust: 3,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
    ...overrides,
  };
}

describe('field audit witnesses', () => {
  it('marks runtime-derived empty fields as expected_empty when compute path is proven', () => {
    const report = buildFieldAuditReport({
      mode: 'verbose',
      eventTimestamp: '2026-04-02T04:00:00.000Z',
      behaviorStatePre: makeState(),
      behaviorStatePost: makeState(),
      requestOverlay: {
        relationship: {
          xp: 120,
          effective_level: 4,
        },
      },
      promptContext: {
        behavior_runtime_context: [
          'Behavior runtime supplement (alongside the above contract, not overriding):',
          '- Power dynamic leans submissive: soften assertiveness, avoid confrontation.',
          '- Personality inhibition is high: keep expression more restrained and measured.',
        ].join('\n'),
      },
      system1: {
        cognitive_projection: '我的嘴角微微上扬...',
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.2, trust: 0.2 },
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      } as Record<string, unknown>,
      cardData: {
        behavior_profile: {
          speech_style: 'tender',
        },
      },
      displaySegments: [{ type: 'text', text: 'hello' }],
      displaySegmentSource: 'explicit',
    });

    const closureWitness = report.witnesses.find(
      (w) => w.field === 'threshold_overrides.trigger_closure',
    );
    const modifiersWitness = report.witnesses.find(
      (w) => w.field === 'cognitive_modifiers[*]',
    );

    expect(closureWitness?.verdict).toBe('expected_empty');
    expect(closureWitness?.computed_value).toBe(0);
    expect(closureWitness?.observations.some((obs) => obs.phase === 'compute')).toBe(true);
    expect(modifiersWitness?.verdict).toBe('expected_empty');
    expect(modifiersWitness?.post_value).toEqual([]);
  });

  it('captures prompt/runtime consumption and emits verbose field log lines', () => {
    const report = buildFieldAuditReport({
      mode: 'verbose',
      eventTimestamp: '2026-04-02T04:00:00.000Z',
      behaviorStatePre: makeState(),
      behaviorStatePost: makeState(),
      requestOverlay: {
        relationship: {
          xp: 120,
          effective_level: 4,
        },
      },
      promptContext: {
        behavior_runtime_context: [
          'Behavior runtime supplement (alongside the above contract, not overriding):',
          '- Power dynamic leans submissive: soften assertiveness, avoid confrontation.',
          '- Personality inhibition is high: keep expression more restrained and measured.',
        ].join('\n'),
      },
      system1: {
        cognitive_projection: '我的嘴角微微上扬...',
      } as Record<string, unknown>,
      cardData: {
        behavior_profile: {
          speech_style: 'tender',
        },
      },
      displaySegments: [{ type: 'text', text: 'hello' }],
      displaySegmentSource: 'explicit',
    });

    const powerDynamicWitness = report.witnesses.find(
      (w) => w.field === 'relationship_profile.power_dynamic',
    );
    const logs = formatFieldAuditLogLines(report);

    expect(powerDynamicWitness?.verdict).toBe('verified');
    expect(powerDynamicWitness?.consumed_by).toContain('prompt_context.behavior_runtime_context');
    expect(powerDynamicWitness?.computed_value).toEqual(
      expect.objectContaining({
        planner_band: 'submissive',
      }),
    );
    expect(logs.some((line) => line.includes('relationship_profile.power_dynamic'))).toBe(true);
    expect(logs.some((line) => line.includes('threshold_overrides.trigger_closure'))).toBe(true);
  });

  it('does not over-report undefined optional fields as verified', () => {
    const report = buildFieldAuditReport({
      mode: 'verbose',
      eventTimestamp: '2026-04-02T04:00:00.000Z',
      behaviorStatePre: makeState(),
      behaviorStatePost: makeState(),
      requestOverlay: {
        relationship: {
          xp: 120,
          effective_level: 4,
        },
      },
      promptContext: {
        behavior_runtime_context: 'Behavior runtime supplement',
      },
      system1: {
        cognitive_projection: 'inner monologue',
      } as Record<string, unknown>,
      cardData: {},
      displaySegments: [{ type: 'text', text: 'hello' }],
      displaySegmentSource: 'explicit',
      metrics: {},
    });

    expect(report.witnesses.find((w) => w.field === 'card_data.custom_emotions')?.verdict).toBe('expected_empty');
    expect(report.witnesses.find((w) => w.field === 's1.custom_deltas')?.verdict).toBe('expected_empty');
    expect(report.witnesses.find((w) => w.field === 's1.social_actions')?.verdict).toBe('expected_empty');
    expect(report.witnesses.find((w) => w.field === 'transport.first_visible_token')?.verdict).toBe('missing_evidence');
  });
});
