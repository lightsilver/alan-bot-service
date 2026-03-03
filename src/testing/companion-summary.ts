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
