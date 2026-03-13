import type { DispatchInstance } from './types.js';

export type NarrativeEncounterType = 'ambient_observation' | 'social_echo' | 'direct_encounter';

export interface OutcomeLadderDecision {
  outcome_level: NonNullable<DispatchInstance['outcome_level']>;
  primary_outcome_eligible: boolean;
  encounter_type: NarrativeEncounterType;
  reasoning: {
    dispatch_type: DispatchInstance['dispatch_type'];
    selected_hub: string | null;
    placement_count: number;
    significance_band: 'low' | 'medium' | 'high';
    dominant_signal: 'private_ambient' | 'plaza_presence' | 'direct_encounter';
  };
}

function normalizeSignificance(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > 1) return Math.max(0, Math.min(1, value / 100));
  return Math.max(0, Math.min(1, value));
}

function significanceBand(value: number): OutcomeLadderDecision['reasoning']['significance_band'] {
  if (value >= 0.75) return 'high';
  if (value >= 0.4) return 'medium';
  return 'low';
}

function dominantSignal(
  encounterType: NarrativeEncounterType,
  placementCount: number,
): OutcomeLadderDecision['reasoning']['dominant_signal'] {
  if (encounterType === 'direct_encounter') return 'direct_encounter';
  if (encounterType === 'social_echo' || placementCount > 0) return 'plaza_presence';
  return 'private_ambient';
}

function inferEncounterType(input: {
  dispatch_type: DispatchInstance['dispatch_type'];
  placement_count: number;
  significance: number;
  encounter_type?: NarrativeEncounterType | null;
}): NarrativeEncounterType {
  if (input.encounter_type) return input.encounter_type;
  if (input.dispatch_type === 'public_dispatch' && (input.placement_count > 0 || input.significance >= 0.45)) {
    return 'social_echo';
  }
  return 'ambient_observation';
}

export function decideOutcomeLadder(input: {
  dispatch_type: DispatchInstance['dispatch_type'];
  placement_count: number;
  selected_hub?: string | null;
  significance_score: number;
  encounter_type?: NarrativeEncounterType | null;
}): OutcomeLadderDecision {
  const placementCount = Math.max(0, Math.trunc(input.placement_count));
  const significance = normalizeSignificance(input.significance_score);
  const encounterType = inferEncounterType({
    dispatch_type: input.dispatch_type,
    placement_count: placementCount,
    significance,
    encounter_type: input.encounter_type,
  });

  const outcomeLevel: OutcomeLadderDecision['outcome_level'] = encounterType === 'direct_encounter' && significance >= 0.7
    ? 'primary_encounter_return'
    : encounterType === 'social_echo' || placementCount > 0
      ? 'social_echo_return'
      : 'ambient_return';

  return {
    outcome_level: outcomeLevel,
    primary_outcome_eligible: outcomeLevel !== 'ambient_return',
    encounter_type: encounterType,
    reasoning: {
      dispatch_type: input.dispatch_type,
      selected_hub: input.selected_hub ?? null,
      placement_count: placementCount,
      significance_band: significanceBand(significance),
      dominant_signal: dominantSignal(encounterType, placementCount),
    },
  };
}
