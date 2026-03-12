import type { DispatchInstance, PlazaPlacement } from '../public-life/types.js';
import { decideOutcomeLadder } from '../public-life/outcome-ladder.js';
import { inferNarrativeSourceType, scoreNarrativeSignificance } from '../public-life/significance.js';
import type { PublicLifeStore } from '../public-life/store.js';

function activityTimestamp(instance: DispatchInstance): string {
  const value: unknown = instance.completed_at ?? instance.started_at ?? instance.created_at;
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : String(value);
}

export async function loadLatestCompletedPublicLifeActivity(input: {
  store: PublicLifeStore;
  character_id: string;
  user_id: string;
}): Promise<{
  completed_count: number;
  latest_instance: DispatchInstance | null;
  latest_placement: PlazaPlacement | null;
  latest_placements: PlazaPlacement[];
  latest_retelling_hook: {
    source_type: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
    retelling_pressure: 'low' | 'medium' | 'high';
    tellable_summary: string;
  } | null;
  derived_significance: ReturnType<typeof scoreNarrativeSignificance> | null;
  derived_outcome_ladder: ReturnType<typeof decideOutcomeLadder> | null;
}> {
  const loaded = await input.store.loadForScope(input.character_id, input.user_id);
  const completed = loaded.instances
    .filter((instance) => instance.status === 'completed')
    .sort((a, b) => activityTimestamp(a).localeCompare(activityTimestamp(b)));
  const latestInstance = completed.at(-1) ?? null;
  if (!latestInstance) {
    return {
      completed_count: 0,
      latest_instance: null,
      latest_placement: null,
      latest_placements: [],
      latest_retelling_hook: null,
      derived_significance: null,
      derived_outcome_ladder: null,
    };
  }

  const latestPlacements = loaded.placements
    .filter((placement) => placement.dispatch_instance_id === latestInstance.dispatch_instance_id);
  const latestPlacement = latestPlacements.at(-1) ?? null;
  const latestRetellingHook = loaded.retelling_hooks
    .filter((hook) => hook.dispatch_instance_id === latestInstance.dispatch_instance_id)
    .at(-1) ?? null;
  const sourceType = inferNarrativeSourceType({
    dispatch_type: latestInstance.dispatch_type,
    outcome_level: latestInstance.outcome_level,
    placement_count: latestPlacements.length,
  });
  const derivedSignificance = scoreNarrativeSignificance({
    dispatch_intent: latestInstance.dispatch_intent,
    outcome_summary: latestRetellingHook?.tellable_summary ?? latestInstance.intent_summary,
    placement_activity: {
      placement_count: latestPlacements.length,
      live_count: latestPlacements.filter((placement) => placement.visibility_state === 'live').length,
      visible_count: latestPlacements.filter((placement) => placement.visibility_state !== 'hidden').length,
      selected_hub: latestInstance.selected_hub,
    },
    source_type: sourceType,
  });
  const derivedOutcomeLadder = decideOutcomeLadder({
    dispatch_type: latestInstance.dispatch_type,
    placement_count: latestPlacements.length,
    selected_hub: latestInstance.selected_hub,
    significance_score: derivedSignificance.significance,
    encounter_type: latestInstance.outcome_level === 'primary_encounter_return'
      ? 'direct_encounter'
      : latestInstance.outcome_level === 'social_echo_return'
        ? 'social_echo'
        : 'ambient_observation',
  });

  return {
    completed_count: completed.length,
    latest_instance: latestInstance,
    latest_placement: latestPlacement,
    latest_placements: latestPlacements,
    latest_retelling_hook: latestRetellingHook
      ? {
          source_type: latestRetellingHook.source_type,
          retelling_pressure: latestRetellingHook.retelling_pressure,
          tellable_summary: latestRetellingHook.tellable_summary,
        }
      : null,
    derived_significance: derivedSignificance,
    derived_outcome_ladder: derivedOutcomeLadder,
  };
}
