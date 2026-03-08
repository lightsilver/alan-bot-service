import type { PackageSourceRequest, ResolvedPackageSource } from './types.js';

export function resolvePackageSource(input: PackageSourceRequest): ResolvedPackageSource {
  return {
    source_id: `workspace:${input.character_id}`,
    workspace_path: input.workspace_path,
    tenant_id: input.tenant_id,
    character_id: input.character_id,
    package_class: input.package_class,
    runtime_domain_profile: input.requested_domain_profile,
    external_agent_identity: input.external_agent_identity,
  };
}
