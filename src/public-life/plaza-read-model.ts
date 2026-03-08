import type { DispatchInstance, PlazaPlacement } from './types.js';

export interface PlazaReadItem {
  dispatch_instance_id: string;
  public_shadow_id: string | null;
  intent_summary: string;
  outcome_level: DispatchInstance['outcome_level'];
}

export interface PlazaReadRail {
  plaza_id: string;
  items: PlazaReadItem[];
}

export interface PlazaReadModel {
  character_id: string;
  user_id: string;
  plazas: PlazaReadRail[];
}

export function buildPlazaReadModel(input: {
  character_id: string;
  user_id: string;
  instances: DispatchInstance[];
  placements: PlazaPlacement[];
}): PlazaReadModel {
  const instanceById = new Map(
    input.instances
      .filter((instance) => instance.character_id === input.character_id && instance.user_id === input.user_id)
      .map((instance) => [instance.dispatch_instance_id, instance]),
  );

  const grouped = new Map<string, PlazaReadItem[]>();
  for (const placement of input.placements) {
    const instance = instanceById.get(placement.dispatch_instance_id);
    if (!instance) continue;

    const items = grouped.get(placement.plaza_id) ?? [];
    items.push({
      dispatch_instance_id: instance.dispatch_instance_id,
      public_shadow_id: instance.public_shadow_id,
      intent_summary: instance.intent_summary,
      outcome_level: instance.outcome_level,
    });
    grouped.set(placement.plaza_id, items);
  }

  const plazas = [...grouped.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([plaza_id, items]) => ({ plaza_id, items }));

  return {
    character_id: input.character_id,
    user_id: input.user_id,
    plazas,
  };
}
