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

  return pkg;
}
