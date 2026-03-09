import { describe, expect, it } from 'vitest';
import { decideBehaviorKernelEntry } from '../entry-guard.js';

describe('decideBehaviorKernelEntry', () => {
  it('rejects all triggers when mode is disabled', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'off',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
    });
  });

  it('rejects all unsupported triggers without comparing output quality', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'heartbeat',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
    });
  });

  it('admits user_message in limited mode under canary when all hard guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits supported triggers in full mode when all hard guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'primary',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'full',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: true,
        tool_side_effects_allowed: true,
        media_side_effects_allowed: true,
      },
    });
  });

  it('keeps proactive_authorized outside the initial limited-entry slice', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'proactive_authorized',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
    });
  });

  it('rejects supported triggers when hard readiness guarantees fail', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['planner_contract_unavailable'],
    });
  });
});
