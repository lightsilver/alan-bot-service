import type { PublicLifeStore } from '../public-life/store.js';
import { loadLatestCompletedPublicLifeActivity } from './latest-public-life.js';

function normalizeTimestamp(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return value == null ? null : String(value);
}

export interface PublicPresenceSummary {
  status: 'inactive' | 'recent_activity';
  latest_plaza_id: string | null;
  latest_outcome_level: string | null;
  latest_dispatch_intent?: string | null;
  latest_intent_summary?: string | null;
  latest_significance?: number | null;
  latest_outcome?: {
    outcome_level: string | null;
    primary_outcome_eligible: boolean;
    source_type: string;
    retelling_pressure: 'low' | 'medium' | 'high' | null;
  } | null;
  latest_presence?: {
    dispatch_type: 'private_outing' | 'public_dispatch';
    selected_hub: string | null;
    placement_count: number;
    live_placement_count: number;
    visible_placement_count: number;
    completed_at: string | null;
    has_retelling_hook: boolean;
  } | null;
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
      latest_dispatch_intent: null,
      latest_intent_summary: null,
      latest_significance: null,
      latest_outcome: null,
      latest_presence: null,
      recent_public_activity: {
        activity_count: 0,
        latest_plaza_id: null,
        latest_outcome_level: null,
      },
    };
  }

  const latest_plaza_id = latest.latest_placement?.plaza_id ?? latest.latest_instance.selected_hub;
  const latest_outcome_level = latest.latest_instance.outcome_level;
  const latest_significance = latest.derived_significance?.significance ?? null;
  const latest_source_type = latest.derived_significance?.breakdown.source_type ?? 'ambient_system';

  return {
    status: 'recent_activity',
    latest_plaza_id,
    latest_outcome_level,
    latest_dispatch_intent: latest.latest_instance.dispatch_intent,
    latest_intent_summary: latest.latest_instance.intent_summary,
    latest_significance,
    latest_outcome: latest.derived_outcome_ladder
      ? {
          outcome_level: latest.derived_outcome_ladder.outcome_level,
          primary_outcome_eligible: latest.derived_outcome_ladder.primary_outcome_eligible,
          source_type: latest_source_type,
          retelling_pressure: latest.latest_retelling_hook?.retelling_pressure ?? null,
        }
      : null,
    latest_presence: {
      dispatch_type: latest.latest_instance.dispatch_type,
      selected_hub: latest.latest_instance.selected_hub,
      placement_count: latest.latest_placements.length,
      live_placement_count: latest.latest_placements.filter((placement) => placement.visibility_state === 'live').length,
      visible_placement_count: latest.latest_placements.filter((placement) => placement.visibility_state !== 'hidden').length,
      completed_at: normalizeTimestamp(latest.latest_instance.completed_at),
      has_retelling_hook: latest.latest_retelling_hook !== null,
    },
    recent_public_activity: {
      activity_count: latest.completed_count,
      latest_plaza_id,
      latest_outcome_level,
    },
  };
}
