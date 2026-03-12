import { describe, expect, it } from 'vitest';
import {
  createActivationInputSource,
  createControlPlaneArtifactBundle,
  createBootstrapSource,
  createCompileArtifactSurface,
  createPackageSourceRequest,
  createPolicyResolutionOutput,
  createResolvedPackageSource,
  type ActivationInputSource,
  type ControlPlaneArtifactBundle,
  type PackageSourceRequest,
  type PolicyResolutionOutput,
  type ResolvedPackageSource,
  type RuntimeBootstrapSource,
} from '../types.js';

describe('control-plane types', () => {
  it('keeps package source resolution separate from runtime bootstrap', () => {
    const request: PackageSourceRequest = createPackageSourceRequest({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      requested_domain_profile: 'companion_safe',
      package_class: 'standard_character',
    });

    const source: ResolvedPackageSource = createResolvedPackageSource({
      source_id: 'workspace:char-a',
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      package_class: 'standard_character',
      runtime_domain_profile: 'companion_safe',
    });

    const policy: PolicyResolutionOutput = createPolicyResolutionOutput({
      runtime_domain_profile: 'companion_safe',
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });

    const activation: ActivationInputSource = createActivationInputSource({
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });

    const bootstrap: RuntimeBootstrapSource = createBootstrapSource({
      package_source: source,
      policy_resolution: policy,
      activation_inputs: activation,
    });

    expect(request.character_id).toBe(source.character_id);
    expect(bootstrap.package_source.source_id).toBe('workspace:char-a');
    expect(bootstrap.policy_resolution.runtime_domain_profile).toBe('companion_safe');
    expect(bootstrap.activation_inputs.relationship_seed).toBe('safe_default');
  });

  it('keeps policy-resolution output distinct from activation inputs', () => {
    const policy: PolicyResolutionOutput = createPolicyResolutionOutput({
      runtime_domain_profile: 'creator_adult',
      relationship_seed: 'review_required',
      boundary_profile: 'policy_restricted',
    });

    const activation: ActivationInputSource = createActivationInputSource({
      relationship_seed: policy.relationship_seed,
      boundary_profile: policy.boundary_profile,
    });

    expect(policy.runtime_domain_profile).toBe('creator_adult');
    expect(activation).toEqual({
      relationship_seed: 'review_required',
      boundary_profile: 'policy_restricted',
    });
  });

  it('can carry compile and validation artifacts alongside the shared bootstrap object', () => {
    const bundle: ControlPlaneArtifactBundle = createControlPlaneArtifactBundle({
      bootstrap_source: createBootstrapSource({
        package_source: createResolvedPackageSource({
          source_id: 'workspace:char-a',
          workspace_path: '/tmp/ws',
          tenant_id: 'tenant-a',
          character_id: 'char-a',
          package_class: 'standard_character',
          runtime_domain_profile: 'companion_safe',
        }),
        policy_resolution: createPolicyResolutionOutput({
          runtime_domain_profile: 'companion_safe',
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
        }),
        activation_inputs: createActivationInputSource({
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
        }),
      }),
      compile_artifacts: createCompileArtifactSurface({
        import_recipe_version: 'alan_control_plane_v1',
        compile_report: {
          lifecycle_state: 'activation_ready',
          commissioning_state: 'public_ready',
          blockers: [],
          warnings: [],
        },
        validation_profile: {
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
          runtime_domain_profile: 'companion_safe',
          blocker_count: 0,
          warning_count: 0,
        },
        recommended_calibration_patches: [],
      }),
      activation_readiness: {
        lifecycle_state: 'activation_ready',
        commissioning_state: 'public_ready',
        private_activation_ready: true,
        public_activation_ready: true,
        blockers: [],
        warnings: [],
      },
    });

    expect(bundle.compile_artifacts.import_recipe_version).toBe('alan_control_plane_v1');
    expect(bundle.activation_readiness.commissioning_state).toBe('public_ready');
  });
});
