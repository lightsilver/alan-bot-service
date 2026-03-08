import { deriveRetellingHook, type RetellingHook } from './retelling-hook.js';
import type { DispatchInstance, EncounterOutcome, PlazaPlacement } from './types.js';

export interface DispatchRunResult {
  instance: DispatchInstance;
  placements: PlazaPlacement[];
  primary_outcome: EncounterOutcome | null;
  retelling_hook: RetellingHook | null;
}

export function runDispatchInstance(input: {
  instance: DispatchInstance;
  settled_at: string;
  placement_cap?: number;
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

  if (input.instance.dispatch_type === 'private_outing') {
    const outcome: EncounterOutcome = {
      outcome_id: `outcome:${input.instance.dispatch_instance_id}`,
      dispatch_instance_id: input.instance.dispatch_instance_id,
      significance: 0.25,
      summary: input.instance.intent_summary,
    };

    next.outcome_level = 'ambient_return';
    next.primary_outcome_id = outcome.outcome_id;

    const retelling_hook = deriveRetellingHook({
      instance: next,
      primary_outcome: outcome,
      created_at: input.settled_at,
    });

    return {
      instance: next,
      placements: [],
      primary_outcome: outcome,
      retelling_hook,
    };
  }

  const selectedHub = input.instance.candidate_hubs[0] ?? 'the_midnight_convenience_store';
  const placements: PlazaPlacement[] = input.instance.candidate_hubs
    .slice(0, placementCap)
    .map((hub, index) => ({
      placement_id: `placement:${input.instance.dispatch_instance_id}:${index}`,
      dispatch_instance_id: input.instance.dispatch_instance_id,
      plaza_id: hub,
      visibility_state: 'queued',
    }));

  const outcome: EncounterOutcome = {
    outcome_id: `outcome:${input.instance.dispatch_instance_id}`,
    dispatch_instance_id: input.instance.dispatch_instance_id,
    significance: 0.4,
    summary: input.instance.intent_summary,
  };

  next.selected_hub = selectedHub;
  next.outcome_level = placements.length > 0 ? 'social_echo_return' : 'ambient_return';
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
    retelling_hook,
  };
}
