import type { DomainProfile } from '../behavior/state/types.js';
import type {
  ActivationState,
  CharacterPackageClass,
  ExternalAgentIdentity,
} from '../character-compilation/types.js';
import type { ActivationInputSource } from '../character-compilation/activation-inputs.js';
import type { ConfidenceLevel, ProvenanceMap } from '../character-compilation/provenance.js';
import type { ImportAssetClass } from '../character-compilation/asset-classifier.js';
import type { WorldbookCompileNote } from '../character-compilation/worldbook-compiler.js';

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

export interface RecommendedCalibrationPatch {
  path: string;
  recommended_value: string | boolean;
  reason: string;
}

export interface CompileArtifactSurface {
  import_recipe_version: string;
  asset_class?: ImportAssetClass;
  compile_report: {
    lifecycle_state: ActivationState['lifecycle_state'];
    commissioning_state: ActivationState['commissioning_state'];
    blockers: string[];
    warnings: string[];
    field_coverage?: number;
    downgraded_semantics?: string[];
    worldbook_compile_notes?: WorldbookCompileNote[];
  };
  validation_profile: {
    relationship_seed: ActivationInputSource['relationship_seed'];
    boundary_profile: ActivationInputSource['boundary_profile'];
    runtime_domain_profile: DomainProfile;
    blocker_count: number;
    warning_count: number;
    aggregate_confidence?: ConfidenceLevel;
    review_needed_fields?: number;
    blocking_issues?: number;
    provenance_summary?: ProvenanceMap;
  };
  recommended_calibration_patches: RecommendedCalibrationPatch[];
}

export interface ControlPlaneArtifactBundle {
  bootstrap_source: RuntimeBootstrapSource;
  compile_artifacts: CompileArtifactSurface;
  activation_readiness: ActivationState;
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
    policy_resolution: { ...input.policy_resolution, warnings: [...input.policy_resolution.warnings] },
    activation_inputs: { ...input.activation_inputs },
  };
}

export function createCompileArtifactSurface(input: CompileArtifactSurface): CompileArtifactSurface {
  return {
    import_recipe_version: input.import_recipe_version,
    compile_report: {
      lifecycle_state: input.compile_report.lifecycle_state,
      commissioning_state: input.compile_report.commissioning_state,
      blockers: [...input.compile_report.blockers],
      warnings: [...input.compile_report.warnings],
    },
    validation_profile: { ...input.validation_profile },
    recommended_calibration_patches: input.recommended_calibration_patches.map((patch) => ({ ...patch })),
  };
}

export function createControlPlaneArtifactBundle(input: ControlPlaneArtifactBundle): ControlPlaneArtifactBundle {
  return {
    bootstrap_source: createBootstrapSource(input.bootstrap_source),
    compile_artifacts: createCompileArtifactSurface(input.compile_artifacts),
    activation_readiness: {
      ...input.activation_readiness,
      blockers: [...input.activation_readiness.blockers],
      warnings: [...input.activation_readiness.warnings],
    },
  };
}

export type { ActivationInputSource };
