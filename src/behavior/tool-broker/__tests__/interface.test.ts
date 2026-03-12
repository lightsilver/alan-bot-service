import { describe, expect, it } from 'vitest';
import {
  TOOL_BROKER_PROTOCOL_VERSION,
  buildToolBrokerRequest,
  isTerminalToolBrokerResultStatus,
} from '../interface.js';

describe('tool broker interface contract', () => {
  it('builds a contract-only broker request with planner and execution context snapshots', () => {
    const request = buildToolBrokerRequest({
      request_id: 'broker-req-1',
      requested_at: '2026-03-12T09:00:00.000Z',
      execution_context: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-a',
        domain_profile: 'companion_safe',
      },
      tool_blueprint: {
        tool_needed: true,
        tool_family: 'calendar',
        goal_alignment: 'schedule_reconnect',
        user_visible: false,
        blocking: true,
      },
      optional_execution_context: {
        tool_result_context: null,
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
      },
    });

    expect(request).toEqual({
      protocol_version: TOOL_BROKER_PROTOCOL_VERSION,
      request_id: 'broker-req-1',
      requested_at: '2026-03-12T09:00:00.000Z',
      execution_context: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-a',
        domain_profile: 'companion_safe',
      },
      tool_blueprint: {
        tool_needed: true,
        tool_family: 'calendar',
        goal_alignment: 'schedule_reconnect',
        user_visible: false,
        blocking: true,
      },
      optional_execution_context: {
        tool_result_context: null,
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
      },
    });
  });

  it('marks success, absent, and failed broker results as terminal statuses', () => {
    expect(isTerminalToolBrokerResultStatus('success')).toBe(true);
    expect(isTerminalToolBrokerResultStatus('absent')).toBe(true);
    expect(isTerminalToolBrokerResultStatus('failed')).toBe(true);
  });
});
