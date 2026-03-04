export const GATE_EXIT_CODES = {
  pass: 0,
  primary_failed: 11,
  secondary_failed: 12,
  both_failed: 13,
  full_failed: 14,
} as const;

export type GateMode = 'core' | 'strict';

export interface GateExitDecision {
  code: number;
  reason:
    | 'pass'
    | 'primary_failed'
    | 'secondary_failed'
    | 'both_failed'
    | 'full_failed';
}

export function decideGateExitCode(
  primaryPass: boolean,
  secondaryPass: boolean,
): GateExitDecision {
  if (!primaryPass && !secondaryPass) {
    return {
      code: GATE_EXIT_CODES.both_failed,
      reason: 'both_failed',
    };
  }
  if (!primaryPass) {
    return {
      code: GATE_EXIT_CODES.primary_failed,
      reason: 'primary_failed',
    };
  }
  if (!secondaryPass) {
    return {
      code: GATE_EXIT_CODES.secondary_failed,
      reason: 'secondary_failed',
    };
  }
  return {
    code: GATE_EXIT_CODES.pass,
    reason: 'pass',
  };
}

export function decideGateExitCodeByMode(
  mode: GateMode,
  gates: {
    primaryPass: boolean;
    secondaryPass: boolean;
    fullPass?: boolean;
  },
): GateExitDecision {
  const core = decideGateExitCode(gates.primaryPass, gates.secondaryPass);
  if (mode === 'core') {
    return core;
  }
  if (core.code !== GATE_EXIT_CODES.pass) {
    return core;
  }
  if (gates.fullPass === false) {
    return {
      code: GATE_EXIT_CODES.full_failed,
      reason: 'full_failed',
    };
  }
  return {
    code: GATE_EXIT_CODES.pass,
    reason: 'pass',
  };
}
