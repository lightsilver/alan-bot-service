import type { CanonicalCharacterPackage } from '../character-compilation/types.js';
import { generatePublicProfile } from './generator.js';
import type { PublicProfile } from './types.js';

export interface PublicProfileStore {
  saveProfile(profile: PublicProfile): Promise<void>;
  loadProfile(characterId: string): Promise<PublicProfile | null>;
}

export interface PackageBackedPublicProfileStore extends PublicProfileStore {
  getOrCreateProfile(characterId: string): Promise<PublicProfile>;
}

export function createPublicProfileStore(): PublicProfileStore {
  const profiles = new Map<string, PublicProfile>();

  return {
    async saveProfile(profile) {
      profiles.set(profile.character_id, structuredClone(profile));
    },
    async loadProfile(characterId) {
      const existing = profiles.get(characterId);
      return existing ? structuredClone(existing) : null;
    },
  };
}

export function createPackageBackedPublicProfileStore(options: {
  resolvePackage: (characterId: string) => Promise<CanonicalCharacterPackage> | CanonicalCharacterPackage;
}): PackageBackedPublicProfileStore {
  const base = createPublicProfileStore();

  return {
    ...base,
    async getOrCreateProfile(characterId) {
      const existing = await base.loadProfile(characterId);
      if (existing) {
        return existing;
      }

      const pkg = await options.resolvePackage(characterId);
      const profile = generatePublicProfile(pkg);
      await base.saveProfile(profile);
      return profile;
    },
  };
}
