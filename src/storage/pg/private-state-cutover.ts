export function parseSyntheticPrivateScope(rawWorkspaceKey: string): {
  workspace_key: string;
  user_id: string;
} | null {
  const marker = '::user:';
  const index = rawWorkspaceKey.indexOf(marker);
  if (index === -1) return null;
  const workspace_key = rawWorkspaceKey.slice(0, index);
  const encodedUserId = rawWorkspaceKey.slice(index + marker.length);
  if (!workspace_key || !encodedUserId) return null;
  let user_id: string;
  try {
    user_id = decodeURIComponent(encodedUserId);
  } catch {
    return null;
  }
  return {
    workspace_key,
    user_id,
  };
}

export function planSyntheticScopeRows<T extends Record<string, unknown> & { workspace_key: string }>(rows: T[]): {
  parsed: Array<Omit<T, 'workspace_key'> & { workspace_key: string; user_id: string }>;
  skipped: T[];
} {
  const parsed: Array<Omit<T, 'workspace_key'> & { workspace_key: string; user_id: string }> = [];
  const skipped: T[] = [];

  for (const row of rows) {
    const scope = parseSyntheticPrivateScope(row.workspace_key);
    if (!scope) {
      skipped.push(row);
      continue;
    }
    parsed.push({
      ...row,
      ...scope,
    });
  }

  return { parsed, skipped };
}

export function buildPrivateStateVerificationReport(input: {
  tableCounts: Record<string, number>;
  collectiveSnapshotCount: number;
}) {
  return {
    tableCounts: input.tableCounts,
    collectiveSnapshotCount: input.collectiveSnapshotCount,
    collectiveSnapshotAvailable: input.collectiveSnapshotCount > 0,
  };
}

export function normalizeJsonbBackfillValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return value;
}

export function selectCollectiveSnapshotSeedWorkspaces(
  rows: Array<{ workspace_key: string | null | undefined }>,
): string[] {
  const selected: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const workspaceKey = typeof row.workspace_key === 'string'
      ? row.workspace_key.trim()
      : '';
    if (!workspaceKey || seen.has(workspaceKey)) {
      continue;
    }
    seen.add(workspaceKey);
    selected.push(workspaceKey);
  }

  return selected;
}
