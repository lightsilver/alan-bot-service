/**
 * ESM loader hook that intercepts clawti-card-data-pg imports
 * and returns a mock profile from local workspace files.
 *
 * Data is passed via register()'s transferList / data channel.
 */
let mockProfileJson = null;

export function initialize(data) {
  mockProfileJson = data.mockProfileJson;
}

export async function load(url, context, nextLoad) {
  if (url.includes('clawti-card-data-pg')) {
    const source = `
      const _profile = ${mockProfileJson};
      export async function loadClawtiWorkspaceProfile() { return _profile; }
      export async function resolveClawtiWorkspaceDomainProfile() { return 'companion_safe'; }
      export async function prepareClawtiCardData() { return _profile; }
    `;
    return { format: 'module', source, shortCircuit: true };
  }
  return nextLoad(url, context);
}
