/**
 * Draft Generator — NL description + archetype → provisional character package.
 * PRD §7.8
 */

import type { CanonicalCharacterPackage, CharacterPackageIdentity } from '../types.js';
import { createEmptyCharacterPackage } from '../types.js';
import type { CharacterArchetype } from './archetype-registry.js';
import { findClosestArchetype, getArchetype } from './archetype-registry.js';
import { createProvenance, type ProvenanceMap } from '../provenance.js';

export interface NLDraftInput {
  identity: CharacterPackageIdentity;
  character_name: string;
  description: string;
  archetype_id?: string;
  follow_up_answers?: Record<string, string>;
}

export interface NLDraftResult {
  package: CanonicalCharacterPackage;
  archetype_used: CharacterArchetype;
  provenance_map: ProvenanceMap;
  coverage_notes: string[];
}

export function generateDraftFromNL(input: NLDraftInput): NLDraftResult {
  let archetype: CharacterArchetype;

  if (input.archetype_id) {
    const found = getArchetype(input.archetype_id);
    archetype = found ?? findClosestArchetype(input.description);
  } else {
    archetype = findClosestArchetype(input.description);
  }

  const pkg = createEmptyCharacterPackage(input.identity);
  pkg.character_kernel.character_name = input.character_name;
  pkg.character_kernel.personality_profile = { ...archetype.personality_template };
  pkg.character_kernel.relationship_seed = archetype.default_relationship_seed;
  pkg.boundary_and_risk.boundary_profile = archetype.default_relationship_seed === 'review_required'
    ? 'review_required'
    : 'safe_default';

  const provenance: ProvenanceMap = {};
  provenance['character_kernel.character_name'] = createProvenance('user_input', 'high');
  provenance['character_kernel.personality_profile'] = createProvenance(
    'template_anchor', 'medium',
  );
  provenance['character_kernel.relationship_seed'] = createProvenance(
    'system_inferred', 'medium', 'review_needed',
  );

  const coverage_notes: string[] = [];
  if (input.description.length < 50) {
    coverage_notes.push('description_very_short');
  }
  if (!input.follow_up_answers || Object.keys(input.follow_up_answers).length === 0) {
    coverage_notes.push('no_follow_up_answers');
  }

  pkg.provenance_map = provenance;

  return {
    package: pkg,
    archetype_used: archetype,
    provenance_map: provenance,
    coverage_notes,
  };
}
