import type { RetellingHook } from './retelling-hook.js';
import type { ReciprocityRecord } from './reciprocity-tracker.js';
import type { DispatchInstance, OutingOffer, PlazaPlacement } from './types.js';

export interface PublicLifeStore {
  saveOutingOffer(offer: OutingOffer): Promise<void>;
  saveDispatchInstance(instance: DispatchInstance): Promise<void>;
  savePlazaPlacement(placement: PlazaPlacement): Promise<void>;
  saveRetellingHook(hook: RetellingHook): Promise<void>;
  markRetellingHookConsumed(hookId: string): Promise<void>;
  hasPendingOffer(characterId: string, userId: string): Promise<boolean>;
  loadForScope(characterId: string, userId: string): Promise<{
    offers: OutingOffer[];
    instances: DispatchInstance[];
    placements: PlazaPlacement[];
    retelling_hooks: RetellingHook[];
  }>;
  loadPendingRetellingHooks(characterId: string, userId: string): Promise<RetellingHook[]>;
  saveReciprocityRecord(record: ReciprocityRecord): Promise<void>;
  loadReciprocityRecord(characterId: string, userId: string): Promise<ReciprocityRecord | null>;
}

function sortByCreatedAt<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function sortPlacements(items: PlazaPlacement[]): PlazaPlacement[] {
  return [...items].sort((a, b) => a.placement_id.localeCompare(b.placement_id));
}

export function createInMemoryPublicLifeStore(): PublicLifeStore {
  const offers = new Map<string, OutingOffer>();
  const instances = new Map<string, DispatchInstance>();
  const placements = new Map<string, PlazaPlacement>();
  const hooks = new Map<string, RetellingHook>();
  const reciprocity = new Map<string, ReciprocityRecord>();

  return {
    async saveOutingOffer(offer) {
      offers.set(offer.offer_id, structuredClone(offer));
    },
    async saveDispatchInstance(instance) {
      instances.set(instance.dispatch_instance_id, structuredClone(instance));
    },
    async savePlazaPlacement(placement) {
      placements.set(placement.placement_id, structuredClone(placement));
    },
    async saveRetellingHook(hook) {
      hooks.set(hook.hook_id, structuredClone(hook));
    },
    async markRetellingHookConsumed(hookId) {
      const existing = hooks.get(hookId);
      if (!existing) return;
      hooks.set(hookId, { ...existing, consumed: true });
    },
    async hasPendingOffer(characterId, userId) {
      return [...offers.values()].some(
        (item) => item.character_id === characterId
          && item.user_id === userId
          && item.status === 'pending_consent',
      );
    },
    async loadForScope(characterId, userId) {
      const scopedInstances = sortByCreatedAt(
        [...instances.values()].filter((item) => item.character_id === characterId && item.user_id === userId),
      );
      const instanceIds = new Set(scopedInstances.map((item) => item.dispatch_instance_id));

      return {
        offers: sortByCreatedAt([...offers.values()].filter((item) => item.character_id === characterId && item.user_id === userId)),
        instances: scopedInstances,
        placements: sortPlacements([...placements.values()].filter((item) => instanceIds.has(item.dispatch_instance_id))),
        retelling_hooks: sortByCreatedAt([...hooks.values()].filter((item) => item.character_id === characterId && item.user_id === userId)),
      };
    },
    async loadPendingRetellingHooks(characterId, userId) {
      return sortByCreatedAt([...hooks.values()].filter((item) => item.character_id === characterId && item.user_id === userId && item.consumed === false));
    },
    async saveReciprocityRecord(record) {
      reciprocity.set(`${record.character_id}::${record.user_id}`, structuredClone(record));
    },
    async loadReciprocityRecord(characterId, userId) {
      return reciprocity.get(`${characterId}::${userId}`) ?? null;
    },
  };
}

export function createPublicLifeStore(): PublicLifeStore {
  return createInMemoryPublicLifeStore();
}
