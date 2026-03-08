import type { PublicLifeStore } from '../public-life/store.js';
import { loadLatestCompletedPublicLifeActivity } from './latest-public-life.js';

export interface PublicPresenceSummary {
  status: 'inactive' | 'recent_activity';
  latest_plaza_id: string | null;
  latest_outcome_level: string | null;
  recent_public_activity: {
    activity_count: number;
    latest_plaza_id: string | null;
    latest_outcome_level: string | null;
  };
}

export async function buildPublicPresenceSummaryFromStore(input: {
  store: PublicLifeStore;
  character_id: string;
  user_id: string;
}): Promise<PublicPresenceSummary> {
  const latest = await loadLatestCompletedPublicLifeActivity(input);

  if (!latest.latest_instance) {
    return {
      status: 'inactive',
      latest_plaza_id: null,
      latest_outcome_level: null,
      recent_public_activity: {
        activity_count: 0,
        latest_plaza_id: null,
        latest_outcome_level: null,
      },
    };
  }

  const latest_plaza_id = latest.latest_placement?.plaza_id ?? latest.latest_instance.selected_hub;
  const latest_outcome_level = latest.latest_instance.outcome_level;

  return {
    status: 'recent_activity',
    latest_plaza_id,
    latest_outcome_level,
    recent_public_activity: {
      activity_count: latest.completed_count,
      latest_plaza_id,
      latest_outcome_level,
    },
  };
}
