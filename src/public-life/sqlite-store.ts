import type Database from 'better-sqlite3';
import { initDatabase } from '../storage/database.js';
import type { RetellingHook } from './retelling-hook.js';
import type { DispatchInstance, OutingOffer, PlazaPlacement } from './types.js';
import type { PublicLifeStore } from './store.js';

function parseCandidateHubs(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function asFlag(value: number): boolean {
  return value === 1;
}

export function createSqlitePublicLifeStore(input: {
  workspacePath?: string;
  db?: Database.Database;
}): PublicLifeStore {
  const db = input.db ?? initDatabase(input.workspacePath!);

  return {
    async saveOutingOffer(offer) {
      db.prepare(`
        INSERT INTO public_life_offers (
          offer_id, character_id, user_id, offer_type, status, created_at, expires_at,
          dispatch_intent, intent_summary, candidate_hubs_json, tone_profile,
          user_visible_pitch, shadow_ref, public_identity_handle
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(offer_id) DO UPDATE SET
          character_id = excluded.character_id,
          user_id = excluded.user_id,
          offer_type = excluded.offer_type,
          status = excluded.status,
          created_at = excluded.created_at,
          expires_at = excluded.expires_at,
          dispatch_intent = excluded.dispatch_intent,
          intent_summary = excluded.intent_summary,
          candidate_hubs_json = excluded.candidate_hubs_json,
          tone_profile = excluded.tone_profile,
          user_visible_pitch = excluded.user_visible_pitch,
          shadow_ref = excluded.shadow_ref,
          public_identity_handle = excluded.public_identity_handle
      `).run(
        offer.offer_id,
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
      );
    },

    async saveDispatchInstance(instance) {
      db.prepare(`
        INSERT INTO public_life_dispatch_instances (
          dispatch_instance_id, character_id, user_id, source_offer_id, dispatch_type,
          status, created_at, started_at, completed_at, dispatch_intent, intent_summary,
          candidate_hubs_json, selected_hub, public_shadow_id, outcome_level,
          primary_outcome_id, created_from
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(dispatch_instance_id) DO UPDATE SET
          character_id = excluded.character_id,
          user_id = excluded.user_id,
          source_offer_id = excluded.source_offer_id,
          dispatch_type = excluded.dispatch_type,
          status = excluded.status,
          created_at = excluded.created_at,
          started_at = excluded.started_at,
          completed_at = excluded.completed_at,
          dispatch_intent = excluded.dispatch_intent,
          intent_summary = excluded.intent_summary,
          candidate_hubs_json = excluded.candidate_hubs_json,
          selected_hub = excluded.selected_hub,
          public_shadow_id = excluded.public_shadow_id,
          outcome_level = excluded.outcome_level,
          primary_outcome_id = excluded.primary_outcome_id,
          created_from = excluded.created_from
      `).run(
        instance.dispatch_instance_id,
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
      );
    },

    async savePlazaPlacement(placement) {
      const owner = db.prepare(`
        SELECT character_id, user_id
        FROM public_life_dispatch_instances
        WHERE dispatch_instance_id = ?
      `).get(placement.dispatch_instance_id) as { character_id: string; user_id: string } | undefined;
      if (!owner) {
        throw new Error(`dispatch instance not found for placement: ${placement.dispatch_instance_id}`);
      }

      db.prepare(`
        INSERT INTO public_life_plaza_placements (
          placement_id, dispatch_instance_id, character_id, user_id, plaza_id, visibility_state
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(placement_id) DO UPDATE SET
          dispatch_instance_id = excluded.dispatch_instance_id,
          character_id = excluded.character_id,
          user_id = excluded.user_id,
          plaza_id = excluded.plaza_id,
          visibility_state = excluded.visibility_state
      `).run(
        placement.placement_id,
        placement.dispatch_instance_id,
        owner.character_id,
        owner.user_id,
        placement.plaza_id,
        placement.visibility_state,
      );
    },

    async saveRetellingHook(hook) {
      db.prepare(`
        INSERT INTO public_life_retelling_hooks (
          hook_id, dispatch_instance_id, character_id, user_id, created_at,
          source_type, event_anchor_summary, tellable_summary, retelling_pressure, consumed
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(hook_id) DO UPDATE SET
          dispatch_instance_id = excluded.dispatch_instance_id,
          character_id = excluded.character_id,
          user_id = excluded.user_id,
          created_at = excluded.created_at,
          source_type = excluded.source_type,
          event_anchor_summary = excluded.event_anchor_summary,
          tellable_summary = excluded.tellable_summary,
          retelling_pressure = excluded.retelling_pressure,
          consumed = excluded.consumed
      `).run(
        hook.hook_id,
        hook.dispatch_instance_id,
        hook.character_id,
        hook.user_id,
        hook.created_at,
        hook.source_type,
        hook.event_anchor_summary,
        hook.tellable_summary,
        hook.retelling_pressure,
        hook.consumed ? 1 : 0,
      );
    },

    async markRetellingHookConsumed(hookId) {
      db.prepare(`
        UPDATE public_life_retelling_hooks
        SET consumed = 1
        WHERE hook_id = ?
      `).run(hookId);
    },

    async hasPendingOffer(characterId, userId) {
      const row = db.prepare(`
        SELECT 1 AS present
        FROM public_life_offers
        WHERE character_id = ? AND user_id = ? AND status = 'pending_consent'
        LIMIT 1
      `).get(characterId, userId) as { present: number } | undefined;

      return row !== undefined;
    },

    async loadForScope(characterId, userId) {
      const offers = db.prepare(`
        SELECT * FROM public_life_offers
        WHERE character_id = ? AND user_id = ?
        ORDER BY created_at ASC
      `).all(characterId, userId) as Array<{
        offer_id: string;
        character_id: string;
        user_id: string;
        offer_type: OutingOffer['offer_type'];
        status: OutingOffer['status'];
        created_at: string;
        expires_at: string;
        dispatch_intent: string;
        intent_summary: string;
        candidate_hubs_json: string;
        tone_profile: OutingOffer['tone_profile'];
        user_visible_pitch: string;
        shadow_ref: string | null;
        public_identity_handle: string | null;
      }>;

      const instances = db.prepare(`
        SELECT * FROM public_life_dispatch_instances
        WHERE character_id = ? AND user_id = ?
        ORDER BY created_at ASC
      `).all(characterId, userId) as Array<{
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
        candidate_hubs_json: string;
        selected_hub: string | null;
        public_shadow_id: string | null;
        outcome_level: DispatchInstance['outcome_level'];
        primary_outcome_id: string | null;
        created_from: DispatchInstance['created_from'];
      }>;

      const placements = db.prepare(`
        SELECT placement_id, dispatch_instance_id, plaza_id, visibility_state
        FROM public_life_plaza_placements
        WHERE character_id = ? AND user_id = ?
        ORDER BY placement_id ASC
      `).all(characterId, userId) as PlazaPlacement[];

      const retellingHooks = db.prepare(`
        SELECT * FROM public_life_retelling_hooks
        WHERE character_id = ? AND user_id = ?
        ORDER BY created_at ASC
      `).all(characterId, userId) as Array<{
        hook_id: string;
        dispatch_instance_id: string;
        character_id: string;
        user_id: string;
        created_at: string;
        source_type: RetellingHook['source_type'];
        event_anchor_summary: string;
        tellable_summary: string;
        retelling_pressure: RetellingHook['retelling_pressure'];
        consumed: number;
      }>;

      return {
        offers: offers.map((row) => ({
          offer_id: row.offer_id,
          character_id: row.character_id,
          user_id: row.user_id,
          offer_type: row.offer_type,
          status: row.status,
          created_at: row.created_at,
          expires_at: row.expires_at,
          dispatch_intent: row.dispatch_intent,
          intent_summary: row.intent_summary,
          candidate_hubs: parseCandidateHubs(row.candidate_hubs_json),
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
          created_at: row.created_at,
          started_at: row.started_at,
          completed_at: row.completed_at,
          dispatch_intent: row.dispatch_intent,
          intent_summary: row.intent_summary,
          candidate_hubs: parseCandidateHubs(row.candidate_hubs_json),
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
          created_at: row.created_at,
          source_type: row.source_type,
          event_anchor_summary: row.event_anchor_summary,
          tellable_summary: row.tellable_summary,
          retelling_pressure: row.retelling_pressure,
          consumed: asFlag(row.consumed),
        })),
      };
    },

    async loadPendingRetellingHooks(characterId, userId) {
      const rows = db.prepare(`
        SELECT * FROM public_life_retelling_hooks
        WHERE character_id = ? AND user_id = ? AND consumed = 0
        ORDER BY created_at ASC
      `).all(characterId, userId) as Array<{
        hook_id: string;
        dispatch_instance_id: string;
        character_id: string;
        user_id: string;
        created_at: string;
        source_type: RetellingHook['source_type'];
        event_anchor_summary: string;
        tellable_summary: string;
        retelling_pressure: RetellingHook['retelling_pressure'];
        consumed: number;
      }>;

      return rows.map((row) => ({
        hook_id: row.hook_id,
        dispatch_instance_id: row.dispatch_instance_id,
        character_id: row.character_id,
        user_id: row.user_id,
        created_at: row.created_at,
        source_type: row.source_type,
        event_anchor_summary: row.event_anchor_summary,
        tellable_summary: row.tellable_summary,
        retelling_pressure: row.retelling_pressure,
        consumed: asFlag(row.consumed),
      }));
    },

    async saveReciprocityRecord(_record) {
      // SQLite reciprocity storage not yet implemented — in-memory fallback
    },

    async loadReciprocityRecord(_characterId, _userId) {
      // SQLite reciprocity storage not yet implemented
      return null;
    },
  };
}
