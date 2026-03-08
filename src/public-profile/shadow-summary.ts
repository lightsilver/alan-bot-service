import type { PublicLifeStore } from '../public-life/store.js';
import { loadLatestCompletedPublicLifeActivity } from './latest-public-life.js';

export interface PublicShadowSummary {
  shadow_id: string;
  status: 'draft' | 'public_ready' | 'disabled';
  public_identity_handle: string | null;
  latest_anchor?: {
    plaza_id: string | null;
    outcome_level: string | null;
  };
}

export async function attachLatestAnchorToPublicShadow(input: {
  shadow: PublicShadowSummary;
  store: PublicLifeStore;
  character_id: string;
  user_id: string;
}): Promise<PublicShadowSummary> {
  const latest = await loadLatestCompletedPublicLifeActivity(input);
  if (!latest.latest_instance) {
    return input.shadow;
  }

  return {
    ...input.shadow,
    latest_anchor: {
      plaza_id: latest.latest_placement?.plaza_id ?? latest.latest_instance.selected_hub,
      outcome_level: latest.latest_instance.outcome_level,
    },
  };
}
