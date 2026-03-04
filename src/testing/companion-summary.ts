import type { CompanionVerdict } from './types.js';

export interface CompanionSummary {
  sample_count: number;
  perceived_understanding: number;
  reengagement_intent: number;
  relational_continuity: number;
  character_distinctiveness: number;
  non_intrusive_proactivity: number;
  overall: number;
}

export interface CompanionDeltaThresholds {
  perceived_understanding: number;
  reengagement_intent: number;
  relational_continuity: number;
  character_distinctiveness: number;
  non_intrusive_proactivity: number;
}

export const DEFAULT_COMPANION_DELTA_THRESHOLDS: CompanionDeltaThresholds = {
  perceived_understanding: 0.5,
  reengagement_intent: 0.4,
  relational_continuity: 0.4,
  character_distinctiveness: 0.3,
  non_intrusive_proactivity: -0.1,
};

export interface CompanionSummaryComparison {
  pass: boolean;
  deltas: Omit<CompanionSummary, 'sample_count'>;
  thresholds: CompanionDeltaThresholds;
  failed_axes: Array<keyof CompanionDeltaThresholds>;
}

export interface PrimaryCompanionMetrics {
  felt_understood: number;
  continue_chat_intent: number;
  character_distinctiveness: number;
  primary_overall: number;
}

export interface PrimaryMetricThresholds {
  felt_understood: number;
  continue_chat_intent: number;
  character_distinctiveness: number;
}

export const DEFAULT_PRIMARY_DELTA_THRESHOLDS: PrimaryMetricThresholds = {
  felt_understood: 0,
  continue_chat_intent: 0,
  character_distinctiveness: 0,
};

export interface PrimaryCompanionComparison {
  alan: PrimaryCompanionMetrics;
  st: PrimaryCompanionMetrics;
  delta_alan_minus_st: PrimaryCompanionMetrics;
}

export interface PrimaryGateResult {
  pass: boolean;
  failed_axes: Array<keyof PrimaryMetricThresholds>;
}

export function summarizeCompanionVerdicts(
  verdicts: CompanionVerdict[],
): CompanionSummary {
  const avg = (arr: number[]): number => {
    if (arr.length === 0) return 0;
    return Number(
      (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2),
    );
  };

  return {
    sample_count: verdicts.length,
    perceived_understanding: avg(
      verdicts.map((v) => v.scores.perceived_understanding),
    ),
    reengagement_intent: avg(verdicts.map((v) => v.scores.reengagement_intent)),
    relational_continuity: avg(
      verdicts.map((v) => v.scores.relational_continuity),
    ),
    character_distinctiveness: avg(
      verdicts.map((v) => v.scores.character_distinctiveness),
    ),
    non_intrusive_proactivity: avg(
      verdicts.map((v) => v.scores.non_intrusive_proactivity),
    ),
    overall: avg(verdicts.map((v) => v.overall)),
  };
}

export function toPrimaryCompanionMetrics(
  summary: CompanionSummary,
): PrimaryCompanionMetrics {
  const primaryOverall = Number(
    (
      (summary.perceived_understanding
        + summary.reengagement_intent
        + summary.character_distinctiveness)
      / 3
    ).toFixed(2),
  );
  return {
    felt_understood: summary.perceived_understanding,
    continue_chat_intent: summary.reengagement_intent,
    character_distinctiveness: summary.character_distinctiveness,
    primary_overall: primaryOverall,
  };
}

export function comparePrimaryCompanionMetrics(
  alanSummary: CompanionSummary,
  stSummary: CompanionSummary,
): PrimaryCompanionComparison {
  const alan = toPrimaryCompanionMetrics(alanSummary);
  const st = toPrimaryCompanionMetrics(stSummary);
  return {
    alan,
    st,
    delta_alan_minus_st: {
      felt_understood: round2(alan.felt_understood - st.felt_understood),
      continue_chat_intent: round2(
        alan.continue_chat_intent - st.continue_chat_intent,
      ),
      character_distinctiveness: round2(
        alan.character_distinctiveness - st.character_distinctiveness,
      ),
      primary_overall: round2(alan.primary_overall - st.primary_overall),
    },
  };
}

export function passesPrimaryGate(
  comparison: PrimaryCompanionComparison,
  thresholds: PrimaryMetricThresholds = DEFAULT_PRIMARY_DELTA_THRESHOLDS,
): PrimaryGateResult {
  const failed_axes: Array<keyof PrimaryMetricThresholds> = [];
  const d = comparison.delta_alan_minus_st;
  if (d.felt_understood < thresholds.felt_understood) {
    failed_axes.push('felt_understood');
  }
  if (d.continue_chat_intent < thresholds.continue_chat_intent) {
    failed_axes.push('continue_chat_intent');
  }
  if (d.character_distinctiveness < thresholds.character_distinctiveness) {
    failed_axes.push('character_distinctiveness');
  }
  return {
    pass: failed_axes.length === 0,
    failed_axes,
  };
}

export function compareCompanionSummaries(
  baseline: CompanionSummary,
  candidate: CompanionSummary,
  thresholds: CompanionDeltaThresholds = DEFAULT_COMPANION_DELTA_THRESHOLDS,
): CompanionSummaryComparison {
  const deltas = {
    perceived_understanding: round2(
      candidate.perceived_understanding - baseline.perceived_understanding,
    ),
    reengagement_intent: round2(
      candidate.reengagement_intent - baseline.reengagement_intent,
    ),
    relational_continuity: round2(
      candidate.relational_continuity - baseline.relational_continuity,
    ),
    character_distinctiveness: round2(
      candidate.character_distinctiveness - baseline.character_distinctiveness,
    ),
    non_intrusive_proactivity: round2(
      candidate.non_intrusive_proactivity - baseline.non_intrusive_proactivity,
    ),
    overall: round2(candidate.overall - baseline.overall),
  };

  const failed_axes: Array<keyof CompanionDeltaThresholds> = [];
  if (deltas.perceived_understanding < thresholds.perceived_understanding) {
    failed_axes.push('perceived_understanding');
  }
  if (deltas.reengagement_intent < thresholds.reengagement_intent) {
    failed_axes.push('reengagement_intent');
  }
  if (deltas.relational_continuity < thresholds.relational_continuity) {
    failed_axes.push('relational_continuity');
  }
  if (deltas.character_distinctiveness < thresholds.character_distinctiveness) {
    failed_axes.push('character_distinctiveness');
  }
  if (deltas.non_intrusive_proactivity < thresholds.non_intrusive_proactivity) {
    failed_axes.push('non_intrusive_proactivity');
  }

  return {
    pass: failed_axes.length === 0,
    deltas,
    thresholds,
    failed_axes,
  };
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}
