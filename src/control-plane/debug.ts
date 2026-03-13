import type { RuntimeBootstrapSource } from './types.js';
import type { PolicyResolutionOutput, ResolvedPackageSource } from './types.js';
import type { CompileArtifactSurface } from './types.js';

export function buildControlPlaneDebugSummary(input: {
  package_source: ResolvedPackageSource;
  policy_resolution: PolicyResolutionOutput;
  activation_readiness: {
    private_activation_ready: boolean;
    public_activation_ready: boolean;
    lifecycle_state: string;
    commissioning_state?: string;
    blockers?: string[];
    warnings?: string[];
  };
  artifacts?: CompileArtifactSurface;
}) {
  const activation_readiness = {
    private_activation_ready: input.activation_readiness.private_activation_ready,
    public_activation_ready: input.activation_readiness.public_activation_ready,
    lifecycle_state: input.activation_readiness.lifecycle_state,
    ...(input.activation_readiness.commissioning_state !== undefined
      ? { commissioning_state: input.activation_readiness.commissioning_state }
      : {}),
    ...(input.activation_readiness.blockers !== undefined
      ? { blockers: [...input.activation_readiness.blockers] }
      : {}),
    ...(input.activation_readiness.warnings !== undefined
      ? { warnings: [...input.activation_readiness.warnings] }
      : {}),
  };

  return {
    package_source: {
      source_id: input.package_source.source_id,
      package_class: input.package_source.package_class,
      runtime_domain_profile: input.package_source.runtime_domain_profile,
      external_agent_identity: input.package_source.external_agent_identity
        ? { handle: input.package_source.external_agent_identity.handle }
        : undefined,
    },
    policy_resolution: {
      runtime_domain_profile: input.policy_resolution.runtime_domain_profile,
      relationship_seed: input.policy_resolution.relationship_seed,
      boundary_profile: input.policy_resolution.boundary_profile,
      warnings: [...input.policy_resolution.warnings],
    },
    activation_readiness,
    ...(input.artifacts ? { artifacts: input.artifacts } : {}),
  };
}

export function buildControlPlaneDebugSummaryFromBootstrap(input: {
  bootstrap_source: RuntimeBootstrapSource;
  activation_readiness: {
    private_activation_ready: boolean;
    public_activation_ready: boolean;
    lifecycle_state: string;
    commissioning_state?: string;
    blockers?: string[];
    warnings?: string[];
  };
  artifacts?: CompileArtifactSurface;
}) {
  return buildControlPlaneDebugSummary({
    package_source: input.bootstrap_source.package_source,
    policy_resolution: input.bootstrap_source.policy_resolution,
    activation_readiness: input.activation_readiness,
    artifacts: input.artifacts,
  });
}


export function compareControlPlaneDebugSummaries(input: {
  runtime: ReturnType<typeof buildControlPlaneDebugSummary>;
  public_profile: ReturnType<typeof buildControlPlaneDebugSummary>;
}) {
  const differences: string[] = [];

  if (input.runtime.package_source.package_class !== input.public_profile.package_source.package_class) {
    differences.push('package_class mismatch');
  }
  if (input.runtime.package_source.runtime_domain_profile !== input.public_profile.package_source.runtime_domain_profile) {
    differences.push('runtime_domain_profile mismatch');
  }
  if (input.runtime.policy_resolution.relationship_seed !== input.public_profile.policy_resolution.relationship_seed) {
    differences.push('relationship_seed mismatch');
  }
  if (input.runtime.policy_resolution.boundary_profile !== input.public_profile.policy_resolution.boundary_profile) {
    differences.push('boundary_profile mismatch');
  }
  if ((input.runtime.package_source.external_agent_identity?.handle ?? null) !== (input.public_profile.package_source.external_agent_identity?.handle ?? null)) {
    differences.push('external_identity_handle mismatch');
  }

  return {
    matches: differences.length === 0,
    differences,
  };
}
