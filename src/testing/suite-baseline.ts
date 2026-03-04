import {
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
  type CompanionDeltaThresholds,
  type PrimaryCompanionMetrics,
} from './companion-summary.js';
import type { GateMode } from './gate-exit-policy.js';
import {
  DEFAULT_SECONDARY_DELTA_THRESHOLDS,
  type SecondaryMetrics,
} from './secondary-metrics.js';
import type { SuiteSummary } from './suite-eval.js';

export interface SuiteRegressionThresholds {
  primary: PrimaryCompanionMetrics;
  secondary: SecondaryMetrics;
  full: {
    perceived_understanding: number;
    reengagement_intent: number;
    relational_continuity: number;
    character_distinctiveness: number;
    non_intrusive_proactivity: number;
    overall: number;
  };
}

export interface SuiteRegressionOverrides {
  primary?: Partial<PrimaryCompanionMetrics>;
  secondary?: Partial<SecondaryMetrics>;
  full?: Partial<CompanionDeltaThresholds & { overall: number }>;
}

export interface SuiteRegressionAxis {
  axis: string;
  baseline: number;
  candidate: number;
  delta_candidate_minus_baseline: number;
  threshold: number;
}

export interface SuiteBaselineComparison {
  gate_mode: GateMode;
  gate_pass: boolean;
  pass: boolean;
  thresholds: SuiteRegressionThresholds;
  baseline_overall: SuiteSummary['overall'];
  candidate_overall: SuiteSummary['overall'];
  delta_candidate_minus_baseline: SuiteSummary['mean_delta_alan_minus_st'];
  regression_axes: string[];
  regressions: SuiteRegressionAxis[];
}

export const DEFAULT_SUITE_REGRESSION_THRESHOLDS: SuiteRegressionThresholds = {
  primary: {
    felt_understood: 0,
    continue_chat_intent: 0,
    character_distinctiveness: 0,
    primary_overall: 0,
  },
  secondary: {
    memory_continuity_correctness: DEFAULT_SECONDARY_DELTA_THRESHOLDS.memory_continuity_correctness,
    proactive_timing_naturalness: DEFAULT_SECONDARY_DELTA_THRESHOLDS.proactive_timing_naturalness,
    suppress_hesitate_realism: DEFAULT_SECONDARY_DELTA_THRESHOLDS.suppress_hesitate_realism,
    secondary_overall: 0,
  },
  full: {
    perceived_understanding: DEFAULT_COMPANION_DELTA_THRESHOLDS.perceived_understanding,
    reengagement_intent: DEFAULT_COMPANION_DELTA_THRESHOLDS.reengagement_intent,
    relational_continuity: DEFAULT_COMPANION_DELTA_THRESHOLDS.relational_continuity,
    character_distinctiveness: DEFAULT_COMPANION_DELTA_THRESHOLDS.character_distinctiveness,
    non_intrusive_proactivity: DEFAULT_COMPANION_DELTA_THRESHOLDS.non_intrusive_proactivity,
    overall: 0,
  },
};

export function compareSuiteSummaryAgainstBaseline(
  baseline: SuiteSummary,
  candidate: SuiteSummary,
  config?: {
    gateMode?: GateMode;
    thresholds?: SuiteRegressionOverrides;
  },
): SuiteBaselineComparison {
  const gateMode = config?.gateMode ?? 'core';
  const thresholds = resolveSuiteRegressionThresholds(config?.thresholds);
  const delta = computeSuiteDelta(baseline, candidate);
  const regressions = collectRegressions(baseline, candidate, delta, thresholds);
  const gatePass = gateMode === 'strict'
    ? candidate.overall.strict_pass_all
    : candidate.overall.core_pass_all;

  return {
    gate_mode: gateMode,
    gate_pass: gatePass,
    pass: gatePass && regressions.length === 0,
    thresholds,
    baseline_overall: baseline.overall,
    candidate_overall: candidate.overall,
    delta_candidate_minus_baseline: delta,
    regression_axes: regressions.map((r) => r.axis),
    regressions,
  };
}

export function resolveSuiteRegressionThresholds(
  overrides?: SuiteRegressionOverrides,
): SuiteRegressionThresholds {
  const primary = overrides?.primary ?? {};
  const secondary = overrides?.secondary ?? {};
  const full = overrides?.full ?? {};
  return {
    primary: {
      felt_understood:
        primary.felt_understood
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.primary.felt_understood,
      continue_chat_intent:
        primary.continue_chat_intent
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.primary.continue_chat_intent,
      character_distinctiveness:
        primary.character_distinctiveness
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.primary.character_distinctiveness,
      primary_overall:
        primary.primary_overall
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.primary.primary_overall,
    },
    secondary: {
      memory_continuity_correctness:
        secondary.memory_continuity_correctness
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.secondary.memory_continuity_correctness,
      proactive_timing_naturalness:
        secondary.proactive_timing_naturalness
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.secondary.proactive_timing_naturalness,
      suppress_hesitate_realism:
        secondary.suppress_hesitate_realism
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.secondary.suppress_hesitate_realism,
      secondary_overall:
        secondary.secondary_overall
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.secondary.secondary_overall,
    },
    full: {
      perceived_understanding:
        full.perceived_understanding
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.perceived_understanding,
      reengagement_intent:
        full.reengagement_intent
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.reengagement_intent,
      relational_continuity:
        full.relational_continuity
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.relational_continuity,
      character_distinctiveness:
        full.character_distinctiveness
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.character_distinctiveness,
      non_intrusive_proactivity:
        full.non_intrusive_proactivity
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.non_intrusive_proactivity,
      overall:
        full.overall
        ?? DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.overall,
    },
  };
}

function computeSuiteDelta(
  baseline: SuiteSummary,
  candidate: SuiteSummary,
): SuiteSummary['mean_delta_alan_minus_st'] {
  return {
    primary: {
      felt_understood: diff(
        candidate.mean_delta_alan_minus_st.primary.felt_understood,
        baseline.mean_delta_alan_minus_st.primary.felt_understood,
      ),
      continue_chat_intent: diff(
        candidate.mean_delta_alan_minus_st.primary.continue_chat_intent,
        baseline.mean_delta_alan_minus_st.primary.continue_chat_intent,
      ),
      character_distinctiveness: diff(
        candidate.mean_delta_alan_minus_st.primary.character_distinctiveness,
        baseline.mean_delta_alan_minus_st.primary.character_distinctiveness,
      ),
      primary_overall: diff(
        candidate.mean_delta_alan_minus_st.primary.primary_overall,
        baseline.mean_delta_alan_minus_st.primary.primary_overall,
      ),
    },
    secondary: {
      memory_continuity_correctness: diff(
        candidate.mean_delta_alan_minus_st.secondary.memory_continuity_correctness,
        baseline.mean_delta_alan_minus_st.secondary.memory_continuity_correctness,
      ),
      proactive_timing_naturalness: diff(
        candidate.mean_delta_alan_minus_st.secondary.proactive_timing_naturalness,
        baseline.mean_delta_alan_minus_st.secondary.proactive_timing_naturalness,
      ),
      suppress_hesitate_realism: diff(
        candidate.mean_delta_alan_minus_st.secondary.suppress_hesitate_realism,
        baseline.mean_delta_alan_minus_st.secondary.suppress_hesitate_realism,
      ),
      secondary_overall: diff(
        candidate.mean_delta_alan_minus_st.secondary.secondary_overall,
        baseline.mean_delta_alan_minus_st.secondary.secondary_overall,
      ),
    },
    full: {
      perceived_understanding: diff(
        candidate.mean_delta_alan_minus_st.full.perceived_understanding,
        baseline.mean_delta_alan_minus_st.full.perceived_understanding,
      ),
      reengagement_intent: diff(
        candidate.mean_delta_alan_minus_st.full.reengagement_intent,
        baseline.mean_delta_alan_minus_st.full.reengagement_intent,
      ),
      relational_continuity: diff(
        candidate.mean_delta_alan_minus_st.full.relational_continuity,
        baseline.mean_delta_alan_minus_st.full.relational_continuity,
      ),
      character_distinctiveness: diff(
        candidate.mean_delta_alan_minus_st.full.character_distinctiveness,
        baseline.mean_delta_alan_minus_st.full.character_distinctiveness,
      ),
      non_intrusive_proactivity: diff(
        candidate.mean_delta_alan_minus_st.full.non_intrusive_proactivity,
        baseline.mean_delta_alan_minus_st.full.non_intrusive_proactivity,
      ),
      overall: diff(
        candidate.mean_delta_alan_minus_st.full.overall,
        baseline.mean_delta_alan_minus_st.full.overall,
      ),
    },
  };
}

function collectRegressions(
  baseline: SuiteSummary,
  candidate: SuiteSummary,
  delta: SuiteSummary['mean_delta_alan_minus_st'],
  thresholds: SuiteRegressionThresholds,
): SuiteRegressionAxis[] {
  const out: SuiteRegressionAxis[] = [];

  addRegressionIfNeeded(
    out,
    'primary.felt_understood',
    baseline.mean_delta_alan_minus_st.primary.felt_understood,
    candidate.mean_delta_alan_minus_st.primary.felt_understood,
    delta.primary.felt_understood,
    thresholds.primary.felt_understood,
  );
  addRegressionIfNeeded(
    out,
    'primary.continue_chat_intent',
    baseline.mean_delta_alan_minus_st.primary.continue_chat_intent,
    candidate.mean_delta_alan_minus_st.primary.continue_chat_intent,
    delta.primary.continue_chat_intent,
    thresholds.primary.continue_chat_intent,
  );
  addRegressionIfNeeded(
    out,
    'primary.character_distinctiveness',
    baseline.mean_delta_alan_minus_st.primary.character_distinctiveness,
    candidate.mean_delta_alan_minus_st.primary.character_distinctiveness,
    delta.primary.character_distinctiveness,
    thresholds.primary.character_distinctiveness,
  );
  addRegressionIfNeeded(
    out,
    'primary.primary_overall',
    baseline.mean_delta_alan_minus_st.primary.primary_overall,
    candidate.mean_delta_alan_minus_st.primary.primary_overall,
    delta.primary.primary_overall,
    thresholds.primary.primary_overall,
  );

  addRegressionIfNeeded(
    out,
    'secondary.memory_continuity_correctness',
    baseline.mean_delta_alan_minus_st.secondary.memory_continuity_correctness,
    candidate.mean_delta_alan_minus_st.secondary.memory_continuity_correctness,
    delta.secondary.memory_continuity_correctness,
    thresholds.secondary.memory_continuity_correctness,
  );
  addRegressionIfNeeded(
    out,
    'secondary.proactive_timing_naturalness',
    baseline.mean_delta_alan_minus_st.secondary.proactive_timing_naturalness,
    candidate.mean_delta_alan_minus_st.secondary.proactive_timing_naturalness,
    delta.secondary.proactive_timing_naturalness,
    thresholds.secondary.proactive_timing_naturalness,
  );
  addRegressionIfNeeded(
    out,
    'secondary.suppress_hesitate_realism',
    baseline.mean_delta_alan_minus_st.secondary.suppress_hesitate_realism,
    candidate.mean_delta_alan_minus_st.secondary.suppress_hesitate_realism,
    delta.secondary.suppress_hesitate_realism,
    thresholds.secondary.suppress_hesitate_realism,
  );
  addRegressionIfNeeded(
    out,
    'secondary.secondary_overall',
    baseline.mean_delta_alan_minus_st.secondary.secondary_overall,
    candidate.mean_delta_alan_minus_st.secondary.secondary_overall,
    delta.secondary.secondary_overall,
    thresholds.secondary.secondary_overall,
  );

  addRegressionIfNeeded(
    out,
    'full.perceived_understanding',
    baseline.mean_delta_alan_minus_st.full.perceived_understanding,
    candidate.mean_delta_alan_minus_st.full.perceived_understanding,
    delta.full.perceived_understanding,
    thresholds.full.perceived_understanding,
  );
  addRegressionIfNeeded(
    out,
    'full.reengagement_intent',
    baseline.mean_delta_alan_minus_st.full.reengagement_intent,
    candidate.mean_delta_alan_minus_st.full.reengagement_intent,
    delta.full.reengagement_intent,
    thresholds.full.reengagement_intent,
  );
  addRegressionIfNeeded(
    out,
    'full.relational_continuity',
    baseline.mean_delta_alan_minus_st.full.relational_continuity,
    candidate.mean_delta_alan_minus_st.full.relational_continuity,
    delta.full.relational_continuity,
    thresholds.full.relational_continuity,
  );
  addRegressionIfNeeded(
    out,
    'full.character_distinctiveness',
    baseline.mean_delta_alan_minus_st.full.character_distinctiveness,
    candidate.mean_delta_alan_minus_st.full.character_distinctiveness,
    delta.full.character_distinctiveness,
    thresholds.full.character_distinctiveness,
  );
  addRegressionIfNeeded(
    out,
    'full.non_intrusive_proactivity',
    baseline.mean_delta_alan_minus_st.full.non_intrusive_proactivity,
    candidate.mean_delta_alan_minus_st.full.non_intrusive_proactivity,
    delta.full.non_intrusive_proactivity,
    thresholds.full.non_intrusive_proactivity,
  );
  addRegressionIfNeeded(
    out,
    'full.overall',
    baseline.mean_delta_alan_minus_st.full.overall,
    candidate.mean_delta_alan_minus_st.full.overall,
    delta.full.overall,
    thresholds.full.overall,
  );

  return out;
}

function addRegressionIfNeeded(
  out: SuiteRegressionAxis[],
  axis: string,
  baseline: number,
  candidate: number,
  delta: number,
  threshold: number,
): void {
  if (delta >= threshold) return;
  out.push({
    axis,
    baseline,
    candidate,
    delta_candidate_minus_baseline: delta,
    threshold,
  });
}

function diff(candidate: number, baseline: number): number {
  return Number((candidate - baseline).toFixed(2));
}
