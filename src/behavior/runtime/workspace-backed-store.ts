import fs from 'node:fs';
import path from 'node:path';
import {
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
import {
  buildCompileArtifactSurface,
  materializePackageForBootstrap,
  resolveRuntimeBootstrapSource,
} from '../../control-plane/bootstrap.js';
import {
  createPackageSourceRequest,
  type CompileArtifactSurface,
  type PolicyResolutionOutput,
  type ResolvedPackageSource,
  type RuntimeBootstrapSource,
} from '../../control-plane/types.js';

export interface WorkspaceBackedControlPlaneArtifacts {
  bootstrap_source: RuntimeBootstrapSource;
  pkg: CanonicalCharacterPackage;
  compile_artifacts: CompileArtifactSurface;
}

export const WORKBENCH_MEMORY_FILENAME = 'WORKBENCH.md';
export const DEFAULT_WORKBENCH_MEMORY = `# Workbench Memory

This file is wrapper-side support memory for debug, research, and operator flows.

- It is not Alan kernel canonical truth.
- It must not replace PG-backed canonical state.
- It can hold investigation notes, task breadcrumbs, and file pointers.
`;

export function getWorkbenchMemoryPath(workspacePath: string): string {
  return path.join(workspacePath, WORKBENCH_MEMORY_FILENAME);
}

export function ensureWorkbenchMemoryFile(
  workspacePath: string,
  initialContent = DEFAULT_WORKBENCH_MEMORY,
): string {
  const memoryPath = getWorkbenchMemoryPath(workspacePath);
  if (!fs.existsSync(memoryPath)) {
    fs.writeFileSync(memoryPath, initialContent, 'utf8');
  }
  return memoryPath;
}

export function readWorkbenchMemoryFile(workspacePath: string): string | null {
  const memoryPath = getWorkbenchMemoryPath(workspacePath);
  if (!fs.existsSync(memoryPath)) return null;
  return fs.readFileSync(memoryPath, 'utf8');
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

  const pkg = materializePackageForBootstrap({
    bootstrap_source,
    pkg_input: {
      workspace_path: bootstrap_source.package_source.workspace_path,
      tenant_id: bootstrap_source.package_source.tenant_id,
      character_id: bootstrap_source.package_source.character_id,
      source_id: bootstrap_source.package_source.source_id,
      package_class: bootstrap_source.package_source.package_class,
      policy_runtime_domain_profile:
        bootstrap_source.policy_resolution.runtime_domain_profile,
      external_agent_identity:
        bootstrap_source.package_source.external_agent_identity,
    },
  });

  return {
    bootstrap_source,
    pkg,
    compile_artifacts: buildCompileArtifactSurface({
      bootstrap_source,
      pkg,
    }),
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
