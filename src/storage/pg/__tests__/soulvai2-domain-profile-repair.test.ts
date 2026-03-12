import { describe, expect, it } from 'vitest';
import {
  buildRepairPlan,
  parseRepairArgs,
} from '../soulvai2-domain-profile-repair.js';

describe('soulvai2 domain profile repair helpers', () => {
  it('builds a latest-N repair plan using companion_safe by default', () => {
    const plan = buildRepairPlan([
      {
        agentId: 'agent-1',
        workspaceKey: 'ws-1',
        mode: 'enhanced',
        cardSource: 'import',
      },
      {
        agentId: 'agent-2',
        workspaceKey: 'ws-2',
        mode: 'classic',
        cardSource: 'simple',
      },
      {
        agentId: 'agent-3',
        workspaceKey: 'ws-3',
        mode: 'classic',
        cardSource: 'simple',
      },
    ], {
      latestCount: 2,
      defaultDomain: 'companion_safe',
    });

    expect(plan).toEqual([
      {
        agentId: 'agent-1',
        workspaceKey: 'ws-1',
        mode: 'enhanced',
        cardSource: 'import',
        domainProfile: 'companion_safe',
        reason: 'bulk_default',
      },
      {
        agentId: 'agent-2',
        workspaceKey: 'ws-2',
        mode: 'classic',
        cardSource: 'simple',
        domainProfile: 'companion_safe',
        reason: 'bulk_default',
      },
    ]);
  });

  it('applies per-agent overrides on top of the bulk default', () => {
    const plan = buildRepairPlan([
      {
        agentId: 'agent-1',
        workspaceKey: 'ws-1',
        mode: 'enhanced',
        cardSource: 'import',
      },
      {
        agentId: 'agent-2',
        workspaceKey: 'ws-2',
        mode: 'classic',
        cardSource: 'simple',
      },
    ], {
      latestCount: 14,
      defaultDomain: 'companion_safe',
      overrides: {
        'agent-2': 'therapeutic_support',
      },
    });

    expect(plan[0]?.domainProfile).toBe('companion_safe');
    expect(plan[0]?.reason).toBe('bulk_default');
    expect(plan[1]?.domainProfile).toBe('therapeutic_support');
    expect(plan[1]?.reason).toBe('override');
  });

  it('parses CLI args for latest count, default domain, overrides, and dry-run', () => {
    const parsed = parseRepairArgs([
      '--latest=9',
      '--default-domain=companion_safe',
      '--agent-domain=agent-2:therapeutic_support',
      '--dry-run',
    ]);

    expect(parsed).toEqual({
      latestCount: 9,
      defaultDomain: 'companion_safe',
      overrides: {
        'agent-2': 'therapeutic_support',
      },
      dryRun: true,
    });
  });
});
