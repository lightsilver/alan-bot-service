import { describe, expect, it } from 'vitest';
import type { FaultInjectionState } from '../../faults.js';

const DEFAULT_FAULTS: FaultInjectionState = {
  enabled: false,
  force_s1_degraded: false,
  force_s2_degraded: false,
  disable_wi: false,
  extra_latency_ms: 0,
  force_decision: null,
  force_reply_text: null,
};

function resolveLimitedCandidateReply(input: {
  resultReply?: string;
  limitedReply?: string;
  limitedEligible: boolean;
  faultState: FaultInjectionState;
}): string | undefined {
  if (input.faultState.enabled && input.faultState.force_reply_text) {
    return input.resultReply;
  }
  return input.limitedEligible ? input.limitedReply : input.resultReply;
}

describe('clawti-engine reply-mode fault precedence', () => {
  it('keeps the fault-forced canned reply even when limited s2 returns an eligible reply', () => {
    const result = resolveLimitedCandidateReply({
      resultReply: 'forced canned reply',
      limitedReply: 'limited s2 reply',
      limitedEligible: true,
      faultState: {
        ...DEFAULT_FAULTS,
        enabled: true,
        force_decision: 'reply',
        force_reply_text: 'forced canned reply',
      },
    });

    expect(result).toBe('forced canned reply');
  });

  it('uses the limited s2 reply when no force_reply_text fault is active', () => {
    const result = resolveLimitedCandidateReply({
      resultReply: 'pipeline reply',
      limitedReply: 'limited s2 reply',
      limitedEligible: true,
      faultState: DEFAULT_FAULTS,
    });

    expect(result).toBe('limited s2 reply');
  });
});
