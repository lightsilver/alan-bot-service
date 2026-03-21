export interface Soulvai2ProfileInjectionDrillArgs {
  latestCount: number;
}

export interface Soulvai2ProfileInjectionCandidate {
  agent_id: string;
  workspace_key: string;
  mode: string;
  card_source: string;
  user_id: string;
  email: string;
  identity_len: string | number;
  soul_len: string | number;
}

export function parseProfileInjectionDrillArgs(
  argv: string[],
): Soulvai2ProfileInjectionDrillArgs {
  let latestCount = 14;

  for (const arg of argv) {
    if (!arg.startsWith('--latest=')) continue;
    const parsed = Number.parseInt(arg.slice('--latest='.length), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`Invalid --latest value: ${arg}`);
    }
    latestCount = parsed;
  }

  return { latestCount };
}

export function selectProfileInjectionTargets(
  rows: Soulvai2ProfileInjectionCandidate[],
  latestCount: number,
): Soulvai2ProfileInjectionCandidate[] {
  return rows.slice(0, latestCount);
}
