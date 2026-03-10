import { describe, expect, it } from 'vitest';
import {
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
        },
      ],
    }, 2);

    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toContain('ws-2: resolvedDomainProfile missing');
    expect(verdict.failures).toContain('ws-2: preset.json missing');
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
        },
      ],
    }, 2);

    expect(verdict).toEqual({
      ok: true,
      failures: [],
    });
  });
});
