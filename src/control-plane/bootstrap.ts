import { resolveActivationInputs, resolveActivationInputsFromPolicyOutput, type ActivationInputSource } from '../character-compilation/activation-inputs.js';
import { resolvePackageSource } from './package-source.js';
import { resolvePolicyOutput } from './policy-resolution.js';
import { createBootstrapSource, type PackageSourceRequest, type PolicyResolutionOutput, type ResolvedPackageSource, type RuntimeBootstrapSource } from './types.js';

export function resolveRuntimeBootstrapSource(input: {
  request: PackageSourceRequest;
  resolvePackageSource?: (request: PackageSourceRequest) => ResolvedPackageSource;
  resolvePolicyOutput?: (context: {
    request: PackageSourceRequest;
    package_source: ResolvedPackageSource;
    activation_defaults: ActivationInputSource;
  }) => PolicyResolutionOutput;
  activationDefaults?: Partial<ActivationInputSource>;
}): RuntimeBootstrapSource {
  const package_source = input.resolvePackageSource
    ? input.resolvePackageSource(input.request)
    : resolvePackageSource(input.request);

  const activation_defaults = resolveActivationInputs(input.activationDefaults);
  const policy_resolution = input.resolvePolicyOutput
    ? input.resolvePolicyOutput({
        request: input.request,
        package_source,
        activation_defaults,
      })
    : resolvePolicyOutput({
        runtime_domain_profile: package_source.runtime_domain_profile,
        relationship_seed: activation_defaults.relationship_seed,
        boundary_profile: activation_defaults.boundary_profile,
        warnings: [],
      });

  const activation_inputs = resolveActivationInputsFromPolicyOutput(policy_resolution);

  return createBootstrapSource({
    package_source,
    policy_resolution,
    activation_inputs,
  });
}
