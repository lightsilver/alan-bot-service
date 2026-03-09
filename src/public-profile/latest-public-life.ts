import type { DispatchInstance, PlazaPlacement } from '../public-life/types.js';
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
    };
  }

  const latestPlacement = loaded.placements
    .filter((placement) => placement.dispatch_instance_id === latestInstance.dispatch_instance_id)
    .at(-1) ?? null;

  return {
    completed_count: completed.length,
    latest_instance: latestInstance,
    latest_placement: latestPlacement,
  };
}
