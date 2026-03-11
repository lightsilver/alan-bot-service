import { describe, expect, it } from 'vitest';
import {
  buildOptionalExecutionContext,
  compactStructuredToolResultContext,
  type StructuredToolResultContext,
} from '../tool-result-context.js';

describe('tool-result optional execution context', () => {
  it('derives planned-only tool, media, and outing execution summaries from enabled blueprints', () => {
    const context = buildOptionalExecutionContext({
      plan: {
        tool_orchestration_blueprint: {
          tool_needed: true,
          tool_family: 'calendar',
          goal_alignment: 'schedule_reconnect',
          user_visible: false,
          blocking: true,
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
      },
    });

    expect(context).toEqual({
      tool_result_context: {
        tool_family: 'calendar',
        source: 'tool_broker',
        status: 'planned_only',
        goal_alignment: 'schedule_reconnect',
        user_visible: false,
        result_summary: 'Tool execution has not run yet in this runtime.',
        provenance_label: null,
        broker_id: null,
        failure_node: null,
        failure_summary: null,
        requested_at: null,
        resolved_at: null,
      },
      media_execution_context: {
        status: 'planned_only',
        artifact_type: 'image',
        source_mode: 'asset_library',
        artifact_intent: 'share_memory',
        caption_required: true,
        summary: 'Media payload planned but not executed.',
      },
      outing_execution_context: {
        status: 'planned_only',
        offer_type: 'public_dispatch',
        dispatch_intent: 'gentle_public_presence',
        tone_profile: 'share_not_beg',
        candidate_hubs: ['the_midnight_convenience_store'],
        summary: 'Outing offer planned but not materialized.',
      },
    });
  });

  it('compacts failed tool-result context with broker lifecycle metadata', () => {
    const context: StructuredToolResultContext = {
      tool_family: 'calendar',
      source: 'tool_broker',
      status: 'failed',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      result_summary: 'No usable result was produced.',
      provenance_label: 'calendar.lookup',
      broker_id: 'broker-alpha',
      failure_node: 'TOOL_RESULT_SCHEMA_INVALID',
      failure_summary: 'Broker returned malformed structured output.',
      requested_at: '2026-03-12T09:00:00.000Z',
      resolved_at: '2026-03-12T09:00:03.000Z',
    };

    expect(compactStructuredToolResultContext(context)).toBe(
      JSON.stringify({
        tool_family: 'calendar',
        source: 'tool_broker',
        status: 'failed',
        goal_alignment: 'schedule_reconnect',
        user_visible: false,
        result_summary: 'No usable result was produced.',
        provenance_label: 'calendar.lookup',
        broker_id: 'broker-alpha',
        failure_node: 'TOOL_RESULT_SCHEMA_INVALID',
        failure_summary: 'Broker returned malformed structured output.',
        requested_at: '2026-03-12T09:00:00.000Z',
        resolved_at: '2026-03-12T09:00:03.000Z',
      }),
    );
  });
});
