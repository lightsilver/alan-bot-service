import { applyActivationReadiness } from '../character-compilation/activation.js';
import {
  compileWorkspaceToCharacterPackage,
  IMPORT_RECIPE_VERSION,
  recommendCalibrationPatches,
} from '../character-compilation/compiler.js';
import type { CanonicalCharacterPackage } from '../character-compilation/types.js';
import {
  resolveActivationInputs,
  resolveActivationInputsFromPolicyOutput,
  type ActivationInputSource,
} from '../character-compilation/activation-inputs.js';
import { resolvePackageSource } from './package-source.js';
import { resolvePolicyOutput } from './policy-resolution.js';
import {
  createBootstrapSource,
  createCompileArtifactSurface,
  createControlPlaneArtifactBundle,
  type ControlPlaneArtifactBundle,
  type PackageSourceRequest,
  type PolicyResolutionOutput,
  type ResolvedPackageSource,
  type RuntimeBootstrapSource,
} from './types.js';

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function materializePackageForBootstrap(input: {
  bootstrap_source: RuntimeBootstrapSource;
  pkg_input: Parameters<typeof compileWorkspaceToCharacterPackage>[0];
}): CanonicalCharacterPackage {
  const next = compileWorkspaceToCharacterPackage(input.pkg_input);
  next.character_kernel.relationship_seed = input.bootstrap_source.activation_inputs.relationship_seed;
  next.boundary_and_risk.boundary_profile = input.bootstrap_source.activation_inputs.boundary_profile;
  next.boundary_and_risk.runtime_domain_profile = input.bootstrap_source.policy_resolution.runtime_domain_profile;
  return applyActivationReadiness(next);
}

export function buildCompileArtifactSurface(input: {
  bootstrap_source: RuntimeBootstrapSource;
  pkg: CanonicalCharacterPackage;
}) {
  const warnings = unique([
    ...input.bootstrap_source.policy_resolution.warnings,
    ...input.pkg.activation_state.warnings,
  ]);

  return createCompileArtifactSurface({
    import_recipe_version: IMPORT_RECIPE_VERSION,
    compile_report: {
      lifecycle_state: input.pkg.activation_state.lifecycle_state,
      commissioning_state: input.pkg.activation_state.commissioning_state,
      blockers: [...input.pkg.activation_state.blockers],
      warnings,
    },
    validation_profile: {
      relationship_seed: input.pkg.character_kernel.relationship_seed,
      boundary_profile: input.pkg.boundary_and_risk.boundary_profile,
      runtime_domain_profile: input.bootstrap_source.policy_resolution.runtime_domain_profile,
      blocker_count: input.pkg.activation_state.blockers.length,
      warning_count: warnings.length,
    },
    recommended_calibration_patches: recommendCalibrationPatches(input.pkg),
  });
}

export function buildControlPlaneArtifactBundle(input: {
  bootstrap_source: RuntimeBootstrapSource;
  pkg_input: Parameters<typeof compileWorkspaceToCharacterPackage>[0];
}): ControlPlaneArtifactBundle {
  const pkg = materializePackageForBootstrap(input);

  return createControlPlaneArtifactBundle({
    bootstrap_source: input.bootstrap_source,
    compile_artifacts: buildCompileArtifactSurface({
      bootstrap_source: input.bootstrap_source,
      pkg,
    }),
    activation_readiness: pkg.activation_state,
  });
}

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
