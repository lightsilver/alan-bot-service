import { buildPlazaReadModel } from './plaza-read-model.js';
import type { PublicLifeStore } from './store.js';

export async function buildPlazaReadModelFromStore(input: {
  store: PublicLifeStore;
  character_id: string;
  user_id: string;
}) {
  const loaded = await input.store.loadForScope(input.character_id, input.user_id);
  return buildPlazaReadModel({
    character_id: input.character_id,
    user_id: input.user_id,
    instances: loaded.instances,
    placements: loaded.placements,
  });
}
