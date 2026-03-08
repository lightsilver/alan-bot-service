import type { RuntimeBootstrapSource } from './types.js';
import type { PolicyResolutionOutput, ResolvedPackageSource } from './types.js';

export function buildControlPlaneDebugSummary(input: {
  package_source: ResolvedPackageSource;
  policy_resolution: PolicyResolutionOutput;
  activation_readiness: {
    private_activation_ready: boolean;
    public_activation_ready: boolean;
    lifecycle_state: string;
  };
}) {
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
    activation_readiness: {
      private_activation_ready: input.activation_readiness.private_activation_ready,
      public_activation_ready: input.activation_readiness.public_activation_ready,
      lifecycle_state: input.activation_readiness.lifecycle_state,
    },
  };
}

export function buildControlPlaneDebugSummaryFromBootstrap(input: {
  bootstrap_source: RuntimeBootstrapSource;
  activation_readiness: {
    private_activation_ready: boolean;
    public_activation_ready: boolean;
    lifecycle_state: string;
  };
}) {
  return buildControlPlaneDebugSummary({
    package_source: input.bootstrap_source.package_source,
    policy_resolution: input.bootstrap_source.policy_resolution,
    activation_readiness: input.activation_readiness,
  });
}
