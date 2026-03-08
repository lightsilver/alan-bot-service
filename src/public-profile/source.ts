import type {
  ExternalAgentIdentity,
  CharacterPackageClass,
} from '../character-compilation/types.js';
import type { DomainProfile } from '../behavior/state/types.js';
import { resolveRuntimeBootstrapSource } from '../control-plane/bootstrap.js';
import {
  createPackageSourceRequest,
  type ResolvedPackageSource,
  type RuntimeBootstrapSource,
} from '../control-plane/types.js';

export interface PublicProfilePackageSourceInput {
  workspace_path: string;
  tenant_id: string;
  character_id: string;
  public_profile_package_class?: CharacterPackageClass;
  public_profile_domain_profile?: DomainProfile;
  public_profile_external_agent_identity?: ExternalAgentIdentity;
}

export function resolvePublicProfileBootstrapSource(
  input: PublicProfilePackageSourceInput,
): RuntimeBootstrapSource {
  const request = createPackageSourceRequest({
    workspace_path: input.workspace_path,
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    requested_domain_profile: input.public_profile_domain_profile ?? 'companion_safe',
    package_class: input.public_profile_package_class ?? 'standard_character',
    external_agent_identity: input.public_profile_external_agent_identity,
  });

  return resolveRuntimeBootstrapSource({ request });
}

export function resolvePublicProfilePackageInput(
  input: PublicProfilePackageSourceInput,
) {
  const resolved = resolvePublicProfileBootstrapSource(input);

  return {
    workspace_path: resolved.package_source.workspace_path,
    tenant_id: resolved.package_source.tenant_id,
    character_id: resolved.package_source.character_id,
    source_id: resolved.package_source.source_id,
    package_class: resolved.package_source.package_class,
    policy_runtime_domain_profile:
      resolved.package_source.runtime_domain_profile,
    external_agent_identity: resolved.package_source.external_agent_identity,
  };
}

export function resolvePublicProfilePackageSource(
  input: PublicProfilePackageSourceInput,
): ResolvedPackageSource {
  return resolvePublicProfileBootstrapSource(input).package_source;
}
