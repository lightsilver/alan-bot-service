import fs from 'node:fs';
import path from 'node:path';
import { buildPersonalityProfileFromWorkspace } from '../behavior/state/personality-mapper.js';
import {
  createEmptyCharacterPackage,
  type CanonicalCharacterPackage,
  type CharacterPackageIdentity,
  type ExternalAgentIdentity,
  type CharacterPackageClass,
} from './types.js';
import { createProvenance, type ProvenanceMap } from './provenance.js';
import { extractStyleEnvelope } from './style-extractor.js';

export const IMPORT_RECIPE_VERSION = 'alan_control_plane_v1';

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

export function compileWorkspaceToCharacterPackage(input: {
  workspace_path: string;
  tenant_id: string;
  character_id: string;
  source_id: string;
  policy_runtime_domain_profile?: CanonicalCharacterPackage['boundary_and_risk']['runtime_domain_profile'];
  external_agent_identity?: ExternalAgentIdentity;
  package_class?: CharacterPackageClass;
}): CanonicalCharacterPackage {
  const identity: CharacterPackageIdentity = {
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    source_id: input.source_id,
  };

  const pkg = createEmptyCharacterPackage(identity);
  pkg.package_class = input.package_class ?? 'standard_character';
  const cardData = readJson<{ character_name?: string }>(path.join(input.workspace_path, 'internal', 'card-data.json'));

  pkg.character_kernel.character_name = cardData?.character_name ?? input.character_id;
  pkg.character_kernel.personality_profile = buildPersonalityProfileFromWorkspace(input.workspace_path);
  pkg.character_kernel.relationship_seed = 'safe_default';
  pkg.style_envelope = extractStyleEnvelope(input.workspace_path);
  pkg.boundary_and_risk.runtime_domain_profile = input.policy_runtime_domain_profile ?? 'companion_safe';
  pkg.policy_resolution.lifecycle_state = 'compiled_draft';
  pkg.policy_resolution.activation_ready = false;
  pkg.activation_state.lifecycle_state = 'compiled_draft';
  pkg.activation_state.private_activation_ready = false;
  pkg.activation_state.public_activation_ready = false;

  if (input.external_agent_identity) {
    if (pkg.package_class !== 'creator_twin') {
      throw new Error('external_agent_identity requires package_class=creator_twin');
    }
    pkg.external_agent_identity = { ...input.external_agent_identity };
  }

  // Build provenance map
  const provenance: ProvenanceMap = {};
  provenance['character_kernel.character_name'] = createProvenance(
    cardData?.character_name ? 'st_card' : 'safe_default',
    cardData?.character_name ? 'high' : 'low',
  );
  provenance['character_kernel.personality_profile'] = createProvenance(
    'system_inferred', 'medium',
  );
  provenance['boundary_and_risk.runtime_domain_profile'] = createProvenance(
    input.policy_runtime_domain_profile ? 'tenant_policy_override' : 'safe_default',
    input.policy_runtime_domain_profile ? 'high' : 'medium',
  );
  provenance['character_kernel.relationship_seed'] = createProvenance(
    'safe_default', 'medium',
  );
  provenance['style_envelope'] = createProvenance(
    'system_inferred', 'medium',
  );
  provenance['boundary_and_risk.boundary_profile'] = createProvenance(
    'safe_default', 'medium',
  );
  pkg.provenance_map = provenance;

  return pkg;
}

export function recommendCalibrationPatches(
  pkg: CanonicalCharacterPackage,
): Array<{
  path: string;
  recommended_value: string | boolean;
  reason: string;
}> {
  const patches: Array<{
    path: string;
    recommended_value: string | boolean;
    reason: string;
  }> = [];

  if (pkg.character_kernel.relationship_seed === 'unknown') {
    patches.push({
      path: 'character_kernel.relationship_seed',
      recommended_value: 'safe_default',
      reason: 'activation requires an explicit relationship seed',
    });
  }

  if (pkg.boundary_and_risk.boundary_profile === 'review_required') {
    patches.push({
      path: 'boundary_and_risk.boundary_profile',
      recommended_value: 'safe_default',
      reason: 'review-required boundary profile blocks activation',
    });
  }

  if (pkg.package_class === 'creator_twin' && !pkg.external_agent_identity) {
    patches.push({
      path: 'external_agent_identity',
      recommended_value: 'required_for_creator_twin',
      reason: 'creator_twin public commissioning requires linked external identity',
    });
  }

  if (pkg.social_extension.public_life_enabled && !pkg.social_extension.delegated_public_shadow_ready) {
    patches.push({
      path: 'social_extension.delegated_public_shadow_ready',
      recommended_value: true,
      reason: 'public-ready commissioning requires delegated public shadow readiness',
    });
  }

  return patches;
}
