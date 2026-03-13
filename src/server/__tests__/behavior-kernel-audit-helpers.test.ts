import { describe, expect, it } from 'vitest';
import {
  buildKernelCognitiveModifierAudit,
  buildKernelDeliveryAudit,
  buildKernelFailurePolicyAudit,
  buildKernelMediaBlueprintAudit,
  buildKernelOwnershipAudit,
  buildKernelRetellingAudit,
  buildKernelS1Audit,
  buildKernelToolBlueprintAudit,
} from '../behavior-kernel-audit-helpers.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import type { RetellingContextSummary } from '../behavior-kernel-retelling-context.js';

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'recent_reply',
      interaction_read: 'user_message',
      primary_meaning: 'gentle reconnection',
      significance: 0.6,
    },
    signals: {
      warmth: 2,
      engagement: 3,
      repair: 0,
      boundary: 0,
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
      interaction_momentum: 1,
      initiative_habit: 0,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 60,
      reply_pressure: 'low',
      delivery_bias: 'minimal',
      await_reply_from_user: true,
    },
  };
}

describe('behavior kernel audit helpers', () => {
  it('builds a compact S1 audit summary from interpretation', () => {
    const audit = buildKernelS1Audit(makeInterpretation(), false);

    expect(audit).toEqual({
      degraded: false,
      interaction_read: 'user_message',
      primary_meaning: 'gentle reconnection',
      significance: 0.6,
      signals: {
        warmth: 2,
        engagement: 3,
        repair: 0,
        boundary: 0,
      },
    });
  });

  it('maps failure policy decisions into a compact audit block', () => {
    const audit = buildKernelFailurePolicyAudit('S2_CONSTRAINT_VIOLATION', {
      strategy: 'FALLBACK_SAFE_TEMPLATE',
      surface_structured_error: false,
      mark_degraded: true,
      continue_without_tool_result: false,
      audit_reason: null,
      allow_safe_template_fallback: true,
      allow_graceful_degraded_continue: false,
      cleanup: {
        prevent_ghost_await_contract: true,
        prevent_false_last_character_message_at: true,
        prevent_normal_s2_path: false,
        discard_staged_tool_result_context: false,
      },
    }, 's2');

    expect(audit).toEqual({
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      strategy: 'FALLBACK_SAFE_TEMPLATE',
      origin_stage: 's2',
      audit_reason: null,
      mark_degraded: true,
      allow_safe_template_fallback: true,
      allow_graceful_degraded_continue: false,
    });
  });

  it('builds delivery and ownership audit summaries', () => {
    expect(buildKernelDeliveryAudit('committed')).toEqual({
      attempted: true,
      committed: true,
      outcome: 'committed',
    });

    expect(buildKernelOwnershipAudit(['event_ingestion', 'event_processor'], true)).toEqual({
      asserted: true,
      passed: true,
      stages: ['event_ingestion', 'event_processor'],
    });
  });

  it('builds compact tool and media blueprint audit summaries', () => {
    expect(buildKernelToolBlueprintAudit({
      tool_orchestration_blueprint: {
        tool_needed: true,
        tool_family: 'calendar',
        goal_alignment: 'schedule_reconnect',
        user_visible: false,
        blocking: false,
      },
    })).toEqual({
      requested: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      blocking: false,
      execution_status: 'planned_only_unsupported',
    });

    expect(buildKernelMediaBlueprintAudit({
      media_payload_blueprint: {
        enabled: true,
        artifact_type: 'image',
        delivery_presentation: 'in_character_message',
        source_mode: 'asset_library',
        artifact_intent: 'share_memory',
        caption_required: true,
      },
    }, false)).toEqual({
      enabled: true,
      artifact_type: 'image',
      source_mode: 'asset_library',
      artifact_intent: 'share_memory',
      caption_required: true,
      execution_status: 'planned_only',
    });
  });

  it('builds cognitive modifier and retelling audit summaries', () => {
    expect(buildKernelCognitiveModifierAudit({
      accepted: [
        {
          tag: 'feeling_ignored',
          intensity: 62,
          ttl_hours: 25.2,
          rationale: 'Recent silence is still carrying weight.',
          accepted: true,
        },
      ],
      rejected: [
        {
          tag: 'bad_tag',
          intensity: 20,
          ttl_hours: 10,
          rationale: 'bad',
          accepted: false,
          rejection_reason: 'invalid_tag',
        },
      ],
    })).toEqual({
      proposed_count: 2,
      accepted_count: 1,
      accepted_tags: ['feeling_ignored'],
      rejected: [{ tag: 'bad_tag', rejection_reason: 'invalid_tag' }],
    });

    const retellingContext: RetellingContextSummary = {
      anchor_kind: 'social_echo_return',
      anchor_summary: 'A small public moment to bring back.',
      retelling_pressure: 'medium',
      relationship_rendering: 'soft_personal_return',
      fact_stability_rule: 'Preserve hard public event anchors. Do not contradict already published facts.',
    };

    expect(buildKernelRetellingAudit(retellingContext)).toEqual(retellingContext);
  });
});
