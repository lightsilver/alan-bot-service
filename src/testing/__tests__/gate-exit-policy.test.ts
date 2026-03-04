import { describe, expect, it } from 'vitest';
import {
  GATE_EXIT_CODES,
  decideGateExitCode,
} from '../gate-exit-policy.js';

describe('gate exit policy', () => {
  it('returns pass code when both gates pass', () => {
    expect(decideGateExitCode(true, true)).toEqual({
      code: GATE_EXIT_CODES.pass,
      reason: 'pass',
    });
  });

  it('returns primary_failed code when primary gate fails', () => {
    expect(decideGateExitCode(false, true)).toEqual({
      code: GATE_EXIT_CODES.primary_failed,
      reason: 'primary_failed',
    });
  });

  it('returns secondary_failed code when secondary gate fails', () => {
    expect(decideGateExitCode(true, false)).toEqual({
      code: GATE_EXIT_CODES.secondary_failed,
      reason: 'secondary_failed',
    });
  });

  it('returns both_failed code when both gates fail', () => {
    expect(decideGateExitCode(false, false)).toEqual({
      code: GATE_EXIT_CODES.both_failed,
      reason: 'both_failed',
    });
  });
});
