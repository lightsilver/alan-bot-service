import type { RetellingHook } from '../../public-life/retelling-hook.js';
import type { PublicLifeStore } from '../../public-life/store.js';
import type {
  DispatchInstance,
  OutingOffer,
  PlazaPlacement,
} from '../../public-life/types.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

interface PublicLifeScope {
  workspaceKey: string;
}

type OfferRow = {
  offer_id: string;
  character_id: string;
  user_id: string;
  offer_type: OutingOffer['offer_type'];
  status: OutingOffer['status'];
  created_at: string;
  expires_at: string;
  dispatch_intent: string;
  intent_summary: string;
  candidate_hubs: unknown;
  tone_profile: OutingOffer['tone_profile'];
  user_visible_pitch: string;
  shadow_ref: string | null;
  public_identity_handle: string | null;
};

type DispatchRow = {
  dispatch_instance_id: string;
  character_id: string;
  user_id: string;
  source_offer_id: string;
  dispatch_type: DispatchInstance['dispatch_type'];
  status: DispatchInstance['status'];
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  dispatch_intent: string;
  intent_summary: string;
  candidate_hubs: unknown;
  selected_hub: string | null;
  public_shadow_id: string | null;
  outcome_level: DispatchInstance['outcome_level'];
  primary_outcome_id: string | null;
  created_from: DispatchInstance['created_from'];
};

type PlacementRow = {
  placement_id: string;
  dispatch_instance_id: string;
  plaza_id: string;
  visibility_state: PlazaPlacement['visibility_state'];
};

type HookRow = {
  hook_id: string;
  dispatch_instance_id: string;
  character_id: string;
  user_id: string;
  created_at: string;
  source_type: RetellingHook['source_type'];
  event_anchor_summary: string;
  tellable_summary: string;
  retelling_pressure: RetellingHook['retelling_pressure'];
  consumed: boolean;
};

const warnedMessages = new Set<string>();
let ensurePublicLifeTablesPromise: Promise<void> | null = null;

function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedMessages.has(key)) return;
  warnedMessages.add(key);
  console.warn(message, err);
}

function normalizeCandidateHubs(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    try {
      return normalizeCandidateHubs(JSON.parse(value) as unknown);
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeTimestamp(value: unknown): string;
function normalizeTimestamp(value: unknown, allowNull: true): string | null;
function normalizeTimestamp(value: unknown, allowNull = false): string | null {
  if (value == null) {
    return allowNull ? null : '';
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return String(value);
}

async function ensurePublicLifeTables(): Promise<void> {
  if (!ensurePublicLifeTablesPromise) {
    ensurePublicLifeTablesPromise = (async () => {
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.public_life_offers (
          offer_id TEXT PRIMARY KEY,
          workspace_key TEXT NOT NULL,
          character_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          offer_type TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          dispatch_intent TEXT NOT NULL,
          intent_summary TEXT NOT NULL,
          candidate_hubs JSONB NOT NULL DEFAULT '[]'::jsonb,
          tone_profile TEXT NOT NULL,
          user_visible_pitch TEXT NOT NULL,
          shadow_ref TEXT,
          public_identity_handle TEXT
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_public_life_offers_scope
        ON clawti.public_life_offers (workspace_key, character_id, user_id, created_at DESC)
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.public_life_dispatch_instances (
          dispatch_instance_id TEXT PRIMARY KEY,
          workspace_key TEXT NOT NULL,
          character_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          source_offer_id TEXT NOT NULL,
          dispatch_type TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          started_at TIMESTAMPTZ,
          completed_at TIMESTAMPTZ,
          dispatch_intent TEXT NOT NULL,
          intent_summary TEXT NOT NULL,
          candidate_hubs JSONB NOT NULL DEFAULT '[]'::jsonb,
          selected_hub TEXT,
          public_shadow_id TEXT,
          outcome_level TEXT,
          primary_outcome_id TEXT,
          created_from TEXT NOT NULL
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_public_life_dispatch_scope
        ON clawti.public_life_dispatch_instances (workspace_key, character_id, user_id, created_at DESC)
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.public_life_plaza_placements (
          placement_id TEXT PRIMARY KEY,
          dispatch_instance_id TEXT NOT NULL,
          workspace_key TEXT NOT NULL,
          character_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          plaza_id TEXT NOT NULL,
          visibility_state TEXT NOT NULL
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_public_life_placements_scope
        ON clawti.public_life_plaza_placements (workspace_key, character_id, user_id, plaza_id)
      `);
      await clawtiQuery(`
        CREATE TABLE IF NOT EXISTS clawti.public_life_retelling_hooks (
          hook_id TEXT PRIMARY KEY,
          dispatch_instance_id TEXT NOT NULL,
          workspace_key TEXT NOT NULL,
          character_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          source_type TEXT NOT NULL,
          event_anchor_summary TEXT NOT NULL,
          tellable_summary TEXT NOT NULL,
          retelling_pressure TEXT NOT NULL,
          consumed BOOLEAN NOT NULL DEFAULT FALSE
        )
      `);
      await clawtiQuery(`
        CREATE INDEX IF NOT EXISTS idx_public_life_hooks_scope
        ON clawti.public_life_retelling_hooks (workspace_key, character_id, user_id, consumed, created_at ASC)
      `);
    })().catch((err) => {
      ensurePublicLifeTablesPromise = null;
      throw err;
    });
  }
  await ensurePublicLifeTablesPromise;
}

export function createPgPublicLifeStore(input: {
  workspaceKey: string;
}): PublicLifeStore {
  const scope: PublicLifeScope = {
    workspaceKey: input.workspaceKey,
  };

  async function ready(): Promise<void> {
    try {
      await ensurePublicLifeTables();
    } catch (err) {
      warnOnce(
        `public-life-ensure:${scope.workspaceKey}`,
        '[clawti] Failed to ensure public-life PG tables:',
        err,
      );
      throw err;
    }
  }

  const store: PublicLifeStore = {
    async saveOutingOffer(offer) {
      await ready();
      await clawtiQuery(
        `INSERT INTO clawti.public_life_offers (
           offer_id, workspace_key, character_id, user_id, offer_type, status,
           created_at, expires_at, dispatch_intent, intent_summary, candidate_hubs,
           tone_profile, user_visible_pitch, shadow_ref, public_identity_handle
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11::jsonb,
           $12, $13, $14, $15
         )
         ON CONFLICT (offer_id) DO UPDATE SET
           workspace_key = EXCLUDED.workspace_key,
           character_id = EXCLUDED.character_id,
           user_id = EXCLUDED.user_id,
           offer_type = EXCLUDED.offer_type,
           status = EXCLUDED.status,
           created_at = EXCLUDED.created_at,
           expires_at = EXCLUDED.expires_at,
           dispatch_intent = EXCLUDED.dispatch_intent,
           intent_summary = EXCLUDED.intent_summary,
           candidate_hubs = EXCLUDED.candidate_hubs,
           tone_profile = EXCLUDED.tone_profile,
           user_visible_pitch = EXCLUDED.user_visible_pitch,
           shadow_ref = EXCLUDED.shadow_ref,
           public_identity_handle = EXCLUDED.public_identity_handle`,
        [
          offer.offer_id,
          scope.workspaceKey,
          offer.character_id,
          offer.user_id,
          offer.offer_type,
          offer.status,
          offer.created_at,
          offer.expires_at,
          offer.dispatch_intent,
          offer.intent_summary,
          JSON.stringify(offer.candidate_hubs),
          offer.tone_profile,
          offer.user_visible_pitch,
          offer.shadow_ref,
          offer.public_identity_handle,
        ],
      );
    },

    async saveDispatchInstance(instance) {
      await ready();
      await clawtiQuery(
        `INSERT INTO clawti.public_life_dispatch_instances (
           dispatch_instance_id, workspace_key, character_id, user_id,
           source_offer_id, dispatch_type, status, created_at, started_at, completed_at,
           dispatch_intent, intent_summary, candidate_hubs, selected_hub,
           public_shadow_id, outcome_level, primary_outcome_id, created_from
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8, $9, $10,
           $11, $12, $13::jsonb, $14,
           $15, $16, $17, $18
         )
         ON CONFLICT (dispatch_instance_id) DO UPDATE SET
           workspace_key = EXCLUDED.workspace_key,
           character_id = EXCLUDED.character_id,
           user_id = EXCLUDED.user_id,
           source_offer_id = EXCLUDED.source_offer_id,
           dispatch_type = EXCLUDED.dispatch_type,
           status = EXCLUDED.status,
           created_at = EXCLUDED.created_at,
           started_at = EXCLUDED.started_at,
           completed_at = EXCLUDED.completed_at,
           dispatch_intent = EXCLUDED.dispatch_intent,
           intent_summary = EXCLUDED.intent_summary,
           candidate_hubs = EXCLUDED.candidate_hubs,
           selected_hub = EXCLUDED.selected_hub,
           public_shadow_id = EXCLUDED.public_shadow_id,
           outcome_level = EXCLUDED.outcome_level,
           primary_outcome_id = EXCLUDED.primary_outcome_id,
           created_from = EXCLUDED.created_from`,
        [
          instance.dispatch_instance_id,
          scope.workspaceKey,
          instance.character_id,
          instance.user_id,
          instance.source_offer_id,
          instance.dispatch_type,
          instance.status,
          instance.created_at,
          instance.started_at,
          instance.completed_at,
          instance.dispatch_intent,
          instance.intent_summary,
          JSON.stringify(instance.candidate_hubs),
          instance.selected_hub,
          instance.public_shadow_id,
          instance.outcome_level,
          instance.primary_outcome_id,
          instance.created_from,
        ],
      );
    },

    async savePlazaPlacement(placement) {
      await ready();
      const owner = await clawtiQueryOne<{
        workspace_key: string;
        character_id: string;
        user_id: string;
      }>(
        `SELECT workspace_key, character_id, user_id
         FROM clawti.public_life_dispatch_instances
         WHERE dispatch_instance_id = $1`,
        [placement.dispatch_instance_id],
      );
      if (!owner) {
        throw new Error(
          `dispatch instance not found for placement: ${placement.dispatch_instance_id}`,
        );
      }

      await clawtiQuery(
        `INSERT INTO clawti.public_life_plaza_placements (
           placement_id, dispatch_instance_id, workspace_key, character_id, user_id, plaza_id, visibility_state
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (placement_id) DO UPDATE SET
           dispatch_instance_id = EXCLUDED.dispatch_instance_id,
           workspace_key = EXCLUDED.workspace_key,
           character_id = EXCLUDED.character_id,
           user_id = EXCLUDED.user_id,
           plaza_id = EXCLUDED.plaza_id,
           visibility_state = EXCLUDED.visibility_state`,
        [
          placement.placement_id,
          placement.dispatch_instance_id,
          owner.workspace_key,
          owner.character_id,
          owner.user_id,
          placement.plaza_id,
          placement.visibility_state,
        ],
      );
    },

    async saveRetellingHook(hook) {
      await ready();
      await clawtiQuery(
        `INSERT INTO clawti.public_life_retelling_hooks (
           hook_id, dispatch_instance_id, workspace_key, character_id, user_id,
           created_at, source_type, event_anchor_summary, tellable_summary,
           retelling_pressure, consumed
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11
         )
         ON CONFLICT (hook_id) DO UPDATE SET
           dispatch_instance_id = EXCLUDED.dispatch_instance_id,
           workspace_key = EXCLUDED.workspace_key,
           character_id = EXCLUDED.character_id,
           user_id = EXCLUDED.user_id,
           created_at = EXCLUDED.created_at,
           source_type = EXCLUDED.source_type,
           event_anchor_summary = EXCLUDED.event_anchor_summary,
           tellable_summary = EXCLUDED.tellable_summary,
           retelling_pressure = EXCLUDED.retelling_pressure,
           consumed = EXCLUDED.consumed`,
        [
          hook.hook_id,
          hook.dispatch_instance_id,
          scope.workspaceKey,
          hook.character_id,
          hook.user_id,
          hook.created_at,
          hook.source_type,
          hook.event_anchor_summary,
          hook.tellable_summary,
          hook.retelling_pressure,
          hook.consumed,
        ],
      );
    },

    async markRetellingHookConsumed(hookId) {
      await ready();
      await clawtiQuery(
        `UPDATE clawti.public_life_retelling_hooks
         SET consumed = TRUE
         WHERE hook_id = $1`,
        [hookId],
      );
    },

    async hasPendingOffer(characterId, userId) {
      await ready();
      const row = await clawtiQueryOne<{ present: number }>(
        `SELECT 1 AS present
         FROM clawti.public_life_offers
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3 AND status = 'pending_consent'
         LIMIT 1`,
        [scope.workspaceKey, characterId, userId],
      );
      return row !== null;
    },

    async loadForScope(characterId, userId) {
      await ready();
      const offers = await clawtiQuery<OfferRow>(
        `SELECT
           offer_id, character_id, user_id, offer_type, status, created_at, expires_at,
           dispatch_intent, intent_summary, candidate_hubs, tone_profile,
           user_visible_pitch, shadow_ref, public_identity_handle
         FROM clawti.public_life_offers
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3
         ORDER BY created_at ASC`,
        [scope.workspaceKey, characterId, userId],
      );
      const instances = await clawtiQuery<DispatchRow>(
        `SELECT
           dispatch_instance_id, character_id, user_id, source_offer_id, dispatch_type, status,
           created_at, started_at, completed_at, dispatch_intent, intent_summary, candidate_hubs,
           selected_hub, public_shadow_id, outcome_level, primary_outcome_id, created_from
         FROM clawti.public_life_dispatch_instances
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3
         ORDER BY created_at ASC`,
        [scope.workspaceKey, characterId, userId],
      );
      const placements = await clawtiQuery<PlacementRow>(
        `SELECT
           placement_id, dispatch_instance_id, plaza_id, visibility_state
         FROM clawti.public_life_plaza_placements
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3
         ORDER BY placement_id ASC`,
        [scope.workspaceKey, characterId, userId],
      );
      const retellingHooks = await clawtiQuery<HookRow>(
        `SELECT
           hook_id, dispatch_instance_id, character_id, user_id, created_at,
           source_type, event_anchor_summary, tellable_summary, retelling_pressure, consumed
         FROM clawti.public_life_retelling_hooks
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3
         ORDER BY created_at ASC`,
        [scope.workspaceKey, characterId, userId],
      );

      return {
        offers: offers.map((row) => ({
          offer_id: row.offer_id,
          character_id: row.character_id,
          user_id: row.user_id,
          offer_type: row.offer_type,
          status: row.status,
          created_at: normalizeTimestamp(row.created_at),
          expires_at: normalizeTimestamp(row.expires_at),
          dispatch_intent: row.dispatch_intent,
          intent_summary: row.intent_summary,
          candidate_hubs: normalizeCandidateHubs(row.candidate_hubs),
          tone_profile: row.tone_profile,
          user_visible_pitch: row.user_visible_pitch,
          shadow_ref: row.shadow_ref,
          public_identity_handle: row.public_identity_handle,
        })),
        instances: instances.map((row) => ({
          dispatch_instance_id: row.dispatch_instance_id,
          character_id: row.character_id,
          user_id: row.user_id,
          source_offer_id: row.source_offer_id,
          dispatch_type: row.dispatch_type,
          status: row.status,
          created_at: normalizeTimestamp(row.created_at),
          started_at: normalizeTimestamp(row.started_at, true),
          completed_at: normalizeTimestamp(row.completed_at, true),
          dispatch_intent: row.dispatch_intent,
          intent_summary: row.intent_summary,
          candidate_hubs: normalizeCandidateHubs(row.candidate_hubs),
          selected_hub: row.selected_hub,
          public_shadow_id: row.public_shadow_id,
          outcome_level: row.outcome_level,
          primary_outcome_id: row.primary_outcome_id,
          created_from: row.created_from,
        })),
        placements,
        retelling_hooks: retellingHooks.map((row) => ({
          hook_id: row.hook_id,
          dispatch_instance_id: row.dispatch_instance_id,
          character_id: row.character_id,
          user_id: row.user_id,
          created_at: normalizeTimestamp(row.created_at),
          source_type: row.source_type,
          event_anchor_summary: row.event_anchor_summary,
          tellable_summary: row.tellable_summary,
          retelling_pressure: row.retelling_pressure,
          consumed: row.consumed,
        })),
      };
    },

    async loadPendingRetellingHooks(characterId, userId) {
      await ready();
      const rows = await clawtiQuery<HookRow>(
        `SELECT
           hook_id, dispatch_instance_id, character_id, user_id, created_at,
           source_type, event_anchor_summary, tellable_summary, retelling_pressure, consumed
         FROM clawti.public_life_retelling_hooks
         WHERE workspace_key = $1 AND character_id = $2 AND user_id = $3 AND consumed = FALSE
         ORDER BY created_at ASC`,
        [scope.workspaceKey, characterId, userId],
      );
      return rows.map((row) => ({
        hook_id: row.hook_id,
        dispatch_instance_id: row.dispatch_instance_id,
        character_id: row.character_id,
        user_id: row.user_id,
        created_at: normalizeTimestamp(row.created_at),
        source_type: row.source_type,
        event_anchor_summary: row.event_anchor_summary,
        tellable_summary: row.tellable_summary,
        retelling_pressure: row.retelling_pressure,
        consumed: row.consumed,
      }));
    },

    async saveReciprocityRecord(_record) {
      // PG reciprocity storage not yet implemented — in-memory fallback
    },

    async loadReciprocityRecord(_characterId, _userId) {
      // PG reciprocity storage not yet implemented
      return null;
    },
  };

  return store;
}

export function resetPublicLifePgStoreForTest(): void {
  warnedMessages.clear();
  ensurePublicLifeTablesPromise = null;
}
