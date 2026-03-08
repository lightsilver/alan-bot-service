import { applyActivationReadiness } from '../../character-compilation/activation.js';
import {
  resolveActivationInputsFromPolicyOutput,
  type ActivationInputSource,
} from '../../character-compilation/activation-inputs.js';
import { compileWorkspaceToCharacterPackage } from '../../character-compilation/compiler.js';
import type {
  CanonicalCharacterPackage,
  CharacterPackageClass,
} from '../../character-compilation/types.js';
import {
  createPackageBackedRuntimeStateStore,
  type RuntimeStateIdentity,
  type RuntimeStateStore,
} from '../state/store.js';
import type { RuntimeState } from '../state/types.js';
import { resolveRuntimeBootstrapSource } from '../../control-plane/bootstrap.js';
import {
  createPackageSourceRequest,
  type PolicyResolutionOutput,
  type ResolvedPackageSource,
  type RuntimeBootstrapSource,
} from '../../control-plane/types.js';

export interface WorkspaceBackedControlPlaneArtifacts {
  bootstrap_source: RuntimeBootstrapSource;
  pkg: CanonicalCharacterPackage;
}

export async function resolveWorkspaceBackedRuntimeBootstrapSource(input: {
  identity: RuntimeStateIdentity;
  workspace_path: string;
  package_class?: CharacterPackageClass;
  external_agent_identity?: Parameters<
    typeof compileWorkspaceToCharacterPackage
  >[0]['external_agent_identity'];
  resolveActivationInputs?: (
    identity: RuntimeStateIdentity,
  ) =>
    | Promise<Partial<ActivationInputSource> | undefined>
    | Partial<ActivationInputSource>
    | undefined;
  resolvePackageSource?: (
    identity: RuntimeStateIdentity,
  ) => Promise<ResolvedPackageSource> | ResolvedPackageSource;
  resolvePolicyOutput?: (
    identity: RuntimeStateIdentity,
    packageSource: ResolvedPackageSource,
  ) => Promise<PolicyResolutionOutput> | PolicyResolutionOutput;
}): Promise<RuntimeBootstrapSource> {
  const request = createPackageSourceRequest({
    workspace_path: input.workspace_path,
    tenant_id: input.identity.tenant_id,
    character_id: input.identity.character_id,
    requested_domain_profile: input.identity.domain_profile,
    package_class: input.package_class ?? 'standard_character',
    external_agent_identity: input.external_agent_identity,
  });

  const activationDefaults = input.resolveActivationInputs
    ? await input.resolveActivationInputs(input.identity)
    : undefined;
  const packageSource = input.resolvePackageSource
    ? await input.resolvePackageSource(input.identity)
    : undefined;
  const policyOutput = input.resolvePolicyOutput && packageSource
    ? await input.resolvePolicyOutput(input.identity, packageSource)
    : undefined;

  return resolveRuntimeBootstrapSource({
    request,
    resolvePackageSource: packageSource ? () => packageSource : undefined,
    resolvePolicyOutput: policyOutput
      ? () => policyOutput
      : undefined,
    activationDefaults,
  });
}

export async function resolveWorkspaceBackedControlPlaneArtifacts(input: {
  identity: RuntimeStateIdentity;
  workspace_path: string;
  package_class?: CharacterPackageClass;
  external_agent_identity?: Parameters<
    typeof compileWorkspaceToCharacterPackage
  >[0]['external_agent_identity'];
  resolveActivationInputs?: (
    identity: RuntimeStateIdentity,
  ) =>
    | Promise<Partial<ActivationInputSource> | undefined>
    | Partial<ActivationInputSource>
    | undefined;
  resolvePackageSource?: (
    identity: RuntimeStateIdentity,
  ) => Promise<ResolvedPackageSource> | ResolvedPackageSource;
  resolvePolicyOutput?: (
    identity: RuntimeStateIdentity,
    packageSource: ResolvedPackageSource,
  ) => Promise<PolicyResolutionOutput> | PolicyResolutionOutput;
}): Promise<WorkspaceBackedControlPlaneArtifacts> {
  const bootstrap_source = await resolveWorkspaceBackedRuntimeBootstrapSource(
    input,
  );

  const pkg = compileWorkspaceToCharacterPackage({
    workspace_path: bootstrap_source.package_source.workspace_path,
    tenant_id: bootstrap_source.package_source.tenant_id,
    character_id: bootstrap_source.package_source.character_id,
    source_id: bootstrap_source.package_source.source_id,
    package_class: bootstrap_source.package_source.package_class,
    policy_runtime_domain_profile:
      bootstrap_source.policy_resolution.runtime_domain_profile,
    external_agent_identity:
      bootstrap_source.package_source.external_agent_identity,
  });

  const activation_inputs = resolveActivationInputsFromPolicyOutput(
    bootstrap_source.policy_resolution,
  );
  pkg.character_kernel.relationship_seed = activation_inputs.relationship_seed;
  pkg.boundary_and_risk.boundary_profile = activation_inputs.boundary_profile;
  pkg.boundary_and_risk.runtime_domain_profile =
    bootstrap_source.policy_resolution.runtime_domain_profile;

  return {
    bootstrap_source,
    pkg: applyActivationReadiness(pkg),
  };
}

export function createWorkspaceBackedRuntimeStateStore(input: {
  driver?: 'memory';
  workspace_path: string;
  package_class?: CharacterPackageClass;
  resolveActivationInputs?: (
    identity: RuntimeStateIdentity,
  ) =>
    | Promise<Partial<ActivationInputSource> | undefined>
    | Partial<ActivationInputSource>
    | undefined;
  resolvePackageSource?: (
    identity: RuntimeStateIdentity,
  ) => Promise<ResolvedPackageSource> | ResolvedPackageSource;
  resolvePolicyOutput?: (
    identity: RuntimeStateIdentity,
    packageSource: ResolvedPackageSource,
  ) => Promise<PolicyResolutionOutput> | PolicyResolutionOutput;
  external_agent_identity?: Parameters<
    typeof compileWorkspaceToCharacterPackage
  >[0]['external_agent_identity'];
  resolveGoalStack?: (
    identity: RuntimeStateIdentity,
  ) =>
    | Promise<RuntimeState['goal_stack'] | undefined>
    | RuntimeState['goal_stack']
    | undefined;
}): RuntimeStateStore {
  return createPackageBackedRuntimeStateStore({
    driver: input.driver,
    resolvePackage: async (identity) => {
      const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
        identity,
        workspace_path: input.workspace_path,
        package_class: input.package_class,
        external_agent_identity: input.external_agent_identity,
        resolveActivationInputs: input.resolveActivationInputs,
        resolvePackageSource: input.resolvePackageSource,
        resolvePolicyOutput: input.resolvePolicyOutput,
      });
      return resolved.pkg;
    },
    resolveGoalStack: async (identity) => input.resolveGoalStack?.(identity),
  });
}
