import { describe, expect, it } from 'vitest';
import {
  collectiveSnapshotLeaksRawChatPayload,
  evaluateProfileInjectionGate,
  parseProfileInjectionGateArgs,
} from '../soulvai2-profile-injection-gate.js';

describe('soulvai2 profile injection gate', () => {
  it('parses gate flags for latest count and report path', () => {
    expect(parseProfileInjectionGateArgs(['--latest=10', '--report=/tmp/report.json'])).toEqual({
      latestCount: 10,
      reportPath: '/tmp/report.json',
    });
  });

  it('fails when any drilled row is incomplete', () => {
    const verdict = evaluateProfileInjectionGate({
      count: 2,
      results: [
        {
          workspace_key: 'ws-1',
          agent_id: 'a-1',
          materialized: {
            preparedNull: false,
            resolvedDomainProfile: 'companion_safe',
            presetExists: true,
            identityPrefix: '# ok',
            soulPrefix: '# ok',
            cardDataKeys: ['character_name'],
            characterName: 'A',
          },
          private_state: {
            user_scoped_counts: {
              alan_private_fault_state: 1,
            },
            shared_scope_leak_count: 0,
          },
          collective_state: {
            snapshot_exists: true,
            leaks_raw_chat_payload: false,
          },
        },
        {
          workspace_key: 'ws-2',
          agent_id: 'a-2',
          materialized: {
            preparedNull: false,
            resolvedDomainProfile: null,
            presetExists: false,
            identityPrefix: '',
            soulPrefix: '',
            cardDataKeys: [],
            characterName: null,
          },
          private_state: {
            user_scoped_counts: {
              alan_private_fault_state: 0,
            },
            shared_scope_leak_count: 2,
          },
          collective_state: {
            snapshot_exists: false,
            leaks_raw_chat_payload: true,
          },
        },
      ],
    }, 2);

    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('ws-2: resolvedDomainProfile missing');
    expect(verdict.failures).toContain('ws-2: preset.json missing');
    expect(verdict.failures).toContain('ws-2: shared private-state rows still exist');
    expect(verdict.failures).toContain('ws-2: collective snapshot missing');
    expect(verdict.failures).toContain('ws-2: collective snapshot leaks raw chat payload');
  });

  it('passes when all latest rows are fully materialized', () => {
    const verdict = evaluateProfileInjectionGate({
      count: 2,
      results: [
        {
          workspace_key: 'ws-1',
          agent_id: 'a-1',
          materialized: {
            preparedNull: false,
            resolvedDomainProfile: 'companion_safe',
            presetExists: true,
            identityPrefix: '# ok',
            soulPrefix: '# ok',
            cardDataKeys: ['character_name'],
            characterName: 'A',
          },
          private_state: {
            user_scoped_counts: {
              alan_private_fault_state: 1,
              alan_goal_user_state: 1,
            },
            shared_scope_leak_count: 0,
          },
          collective_state: {
            snapshot_exists: true,
            leaks_raw_chat_payload: false,
          },
        },
        {
          workspace_key: 'ws-2',
          agent_id: 'a-2',
          materialized: {
            preparedNull: false,
            resolvedDomainProfile: 'companion_safe',
            presetExists: true,
            identityPrefix: '# ok',
            soulPrefix: '# ok',
            cardDataKeys: ['character_name'],
            characterName: 'B',
          },
          private_state: {
            user_scoped_counts: {
              alan_private_fault_state: 2,
              alan_goal_user_state: 2,
            },
            shared_scope_leak_count: 0,
          },
          collective_state: {
            snapshot_exists: true,
            leaks_raw_chat_payload: false,
          },
        },
      ],
    }, 2);

    expect(verdict).toEqual({
      ok: true,
      failures: [],
    });
  });

  it('treats collective snapshots with message/transcript fields as raw payload leaks', () => {
    expect(collectiveSnapshotLeaksRawChatPayload({
      summary: 'safe',
      user_message: 'hello',
    })).toBe(true);
    expect(collectiveSnapshotLeaksRawChatPayload({
      summary: 'safe',
      assistant_message: 'hi',
    })).toBe(true);
    expect(collectiveSnapshotLeaksRawChatPayload({
      summary: 'safe',
      transcript: ['hello', 'hi'],
    })).toBe(true);
    expect(collectiveSnapshotLeaksRawChatPayload({
      summary: 'safe',
      safe_summary: 'no raw text',
    })).toBe(false);
  });
});
