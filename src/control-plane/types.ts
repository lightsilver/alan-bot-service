import type { DomainProfile } from '../behavior/state/types.js';
import type { CharacterPackageClass, ExternalAgentIdentity } from '../character-compilation/types.js';
import type { ActivationInputSource } from '../character-compilation/activation-inputs.js';

export interface PackageSourceRequest {
  workspace_path: string;
  tenant_id: string;
  character_id: string;
  requested_domain_profile: DomainProfile;
  package_class: CharacterPackageClass;
  external_agent_identity?: ExternalAgentIdentity;
}

export interface ResolvedPackageSource {
  source_id: string;
  workspace_path: string;
  tenant_id: string;
  character_id: string;
  package_class: CharacterPackageClass;
  runtime_domain_profile: DomainProfile;
  external_agent_identity?: ExternalAgentIdentity;
}

export interface PolicyResolutionOutput {
  runtime_domain_profile: DomainProfile;
  relationship_seed: ActivationInputSource['relationship_seed'];
  boundary_profile: ActivationInputSource['boundary_profile'];
  warnings: string[];
}

export interface RuntimeBootstrapSource {
  package_source: ResolvedPackageSource;
  policy_resolution: PolicyResolutionOutput;
  activation_inputs: ActivationInputSource;
}

export function createPackageSourceRequest(input: PackageSourceRequest): PackageSourceRequest {
  return { ...input };
}

export function createResolvedPackageSource(input: ResolvedPackageSource): ResolvedPackageSource {
  return { ...input };
}

export function createPolicyResolutionOutput(input: Omit<PolicyResolutionOutput, 'warnings'> & { warnings?: string[] }): PolicyResolutionOutput {
  return { ...input, warnings: [...(input.warnings ?? [])] };
}

export function createActivationInputSource(input: ActivationInputSource): ActivationInputSource {
  return { ...input };
}

export function createBootstrapSource(input: RuntimeBootstrapSource): RuntimeBootstrapSource {
  return {
    package_source: { ...input.package_source },
    policy_resolution: { ...input.policy_resolution },
    activation_inputs: { ...input.activation_inputs },
  };
}

export type { ActivationInputSource };
