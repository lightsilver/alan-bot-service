import type { FaultInjectionState } from '../../../storage/faults.js';
import { DEFAULT_FAULTS } from '../../../storage/faults.js';

export type ReplyTestMode = 'normal' | 'force_reply' | 'force_canned';

export interface FaultPreset {
  id: string;
  name: string;
  description: string;
  expected: string[];
  checks: {
    require_applied_faults?: string[];
    expect_decision?: 'reply' | 'hesitate' | 'suppress';
    expect_reply_equals?: string;
    expect_metrics_degraded?: boolean;
    expect_wi_candidates_max?: number;
  };
  patch: Partial<FaultInjectionState>;
}

export const FAULT_PRESETS: FaultPreset[] = [
  {
    id: 'normal',
    name: 'Normal',
    description: 'Disable all fault injections and restore default behavior.',
    expected: [
      'Fault injection disabled',
      'No forced decision/reply/degrade behavior',
    ],
    checks: {},
    patch: { enabled: false },
  },
  {
    id: 's1-degraded',
    name: 'S1 Degraded',
    description: 'Force System1 fallback path for robustness checks.',
    expected: [
      'metrics.degraded should be true',
      'applied faults should include force_s1_degraded',
    ],
    checks: {
      expect_metrics_degraded: true,
      require_applied_faults: ['force_s1_degraded'],
    },
    patch: { enabled: true, force_s1_degraded: true },
  },
  {
    id: 's2-degraded',
    name: 'S2 Degraded',
    description: 'Force System2 degraded response ("...").',
    expected: [
      'decision should be reply',
      'reply should equal "..."',
      'applied faults should include force_s2_degraded',
    ],
    checks: {
      expect_decision: 'reply',
      expect_reply_equals: '...',
      require_applied_faults: ['force_s2_degraded'],
    },
    patch: { enabled: true, force_s2_degraded: true, force_decision: 'reply' },
  },
  {
    id: 'wi-disabled',
    name: 'WI Disabled',
    description: 'Disable WI retrieval to isolate non-WI behavior.',
    expected: [
      'WI candidate count should be 0',
      'applied faults should include disable_wi',
    ],
    checks: {
      expect_wi_candidates_max: 0,
      require_applied_faults: ['disable_wi'],
    },
    patch: { enabled: true, disable_wi: true },
  },
  {
    id: 'slow-2s',
    name: 'Slow 2s',
    description: 'Inject fixed 2s latency on each run.',
    expected: [
      'run duration should increase by about 2000ms',
      'applied faults should include extra_latency_ms:2000',
    ],
    checks: {
      require_applied_faults: ['extra_latency_ms:2000'],
    },
    patch: { enabled: true, extra_latency_ms: 2000 },
  },
  {
    id: 'force-hesitate',
    name: 'Force Hesitate',
    description: 'Override decision as hesitate.',
    expected: [
      'decision should be hesitate',
      'applied faults should include force_decision:hesitate',
    ],
    checks: {
      expect_decision: 'hesitate',
      require_applied_faults: ['force_decision:hesitate'],
    },
    patch: { enabled: true, force_decision: 'hesitate' },
  },
  {
    id: 'canned-reply',
    name: 'Canned Reply',
    description: 'Force a fixed canned reply for deterministic UI checks.',
    expected: [
      'decision should be reply',
      'reply should equal canned text',
      'applied faults should include force_reply_text',
    ],
    checks: {
      expect_decision: 'reply',
      expect_reply_equals: '[FaultPreset] forced canned reply',
      require_applied_faults: ['force_reply_text'],
    },
    patch: {
      enabled: true,
      force_decision: 'reply',
      force_reply_text: '[FaultPreset] forced canned reply',
    },
  },
];

export function getFaultPreset(id: string): FaultPreset | null {
  return FAULT_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function isReplyTestMode(value: unknown): value is ReplyTestMode {
  return value === 'normal' || value === 'force_reply' || value === 'force_canned';
}

export function resolveReplyMode(
  faults: FaultInjectionState,
): ReplyTestMode {
  if (!faults.enabled || faults.force_decision !== 'reply') {
    return 'normal';
  }
  return faults.force_reply_text ? 'force_canned' : 'force_reply';
}

export function buildReplyModePayload(faults: FaultInjectionState) {
  return {
    status: 'ok' as const,
    mode: resolveReplyMode(faults),
    canned_text: faults.force_reply_text,
    faults: {
      enabled: faults.enabled,
      force_decision: faults.force_decision,
      force_reply_text: faults.force_reply_text,
    },
  };
}

export function buildReplyModeFaultState(
  mode: ReplyTestMode,
  cannedText?: string | null,
): FaultInjectionState {
  if (mode === 'normal') {
    return { ...DEFAULT_FAULTS };
  }

  const next: FaultInjectionState = {
    ...DEFAULT_FAULTS,
    enabled: true,
    force_decision: 'reply',
  };

  if (mode === 'force_canned') {
    const canned = cannedText?.trim();
    next.force_reply_text = canned && canned.length > 0
      ? canned
      : '[TestMode] 我在，继续说。';
  }

  return next;
}
