import { deriveRetellingHook, type RetellingHook } from './retelling-hook.js';
import { decideOutcomeLadder, type NarrativeEncounterType, type OutcomeLadderDecision } from './outcome-ladder.js';
import {
  inferNarrativeSourceType,
  scoreNarrativeSignificance,
  type NarrativeSignificanceResult,
  type NarrativeSourceType,
} from './significance.js';
import { getDefaultHub } from './hub-registry.js';
import type { DispatchInstance, EncounterOutcome, PlazaPlacement } from './types.js';

export interface DispatchRunResult {
  instance: DispatchInstance;
  placements: PlazaPlacement[];
  primary_outcome: EncounterOutcome | null;
  outcome_ladder: OutcomeLadderDecision;
  significance: NarrativeSignificanceResult;
  retelling_hook: RetellingHook | null;
}

export function runDispatchInstance(input: {
  instance: DispatchInstance;
  settled_at: string;
  placement_cap?: number;
  encounter_type?: NarrativeEncounterType;
  source_type?: NarrativeSourceType;
  persona_modulation?: {
    expressivity?: number;
    inhibition?: number;
    boundary_sensitivity?: number;
  };
}): DispatchRunResult {
  if (input.instance.status !== 'draft') {
    throw new Error('runDispatchInstance requires a draft dispatch instance');
  }

  const placementCap = Math.max(0, input.placement_cap ?? 1);
  const next: DispatchInstance = {
    ...input.instance,
    status: 'completed',
    started_at: input.instance.started_at ?? input.instance.created_at,
    completed_at: input.settled_at,
  };

  const selectedHub = input.instance.dispatch_type === 'private_outing'
    ? null
    : input.instance.candidate_hubs[0] ?? getDefaultHub().hub_id;
  const placements: PlazaPlacement[] = (input.instance.dispatch_type === 'private_outing' ? [] : input.instance.candidate_hubs)
    .slice(0, placementCap)
    .map((hub, index) => ({
      placement_id: `placement:${input.instance.dispatch_instance_id}:${index}`,
      dispatch_instance_id: input.instance.dispatch_instance_id,
      plaza_id: hub,
      visibility_state: 'queued',
    }));

  const encounterType = input.encounter_type
    ?? (input.instance.dispatch_type === 'private_outing' ? 'ambient_observation' : placements.length > 0 ? 'social_echo' : 'ambient_observation');
  const sourceType = inferNarrativeSourceType({
    dispatch_type: input.instance.dispatch_type,
    encounter_type: encounterType,
    placement_count: placements.length,
    source_type: input.source_type,
  });
  const significance = scoreNarrativeSignificance({
    dispatch_intent: input.instance.dispatch_intent,
    outcome_summary: input.instance.intent_summary,
    placement_activity: {
      placement_count: placements.length,
      live_count: placements.filter((placement) => placement.visibility_state === 'live').length,
      visible_count: placements.filter((placement) => placement.visibility_state !== 'hidden').length,
      selected_hub: selectedHub,
    },
    source_type: sourceType,
    persona_modulation: input.persona_modulation,
  });
  const outcomeLadder = decideOutcomeLadder({
    dispatch_type: input.instance.dispatch_type,
    placement_count: placements.length,
    selected_hub: selectedHub,
    significance_score: significance.significance,
    encounter_type: encounterType,
  });

  const outcome: EncounterOutcome = {
    outcome_id: `outcome:${input.instance.dispatch_instance_id}`,
    dispatch_instance_id: input.instance.dispatch_instance_id,
    significance: significance.significance,
    summary: input.instance.intent_summary,
  };

  next.selected_hub = selectedHub;
  next.outcome_level = outcomeLadder.outcome_level;
  next.primary_outcome_id = outcome.outcome_id;

  const retelling_hook = deriveRetellingHook({
    instance: next,
    primary_outcome: outcome,
    created_at: input.settled_at,
  });

  return {
    instance: next,
    placements,
    primary_outcome: outcome,
    outcome_ladder: outcomeLadder,
    significance,
    retelling_hook,
  };
}
