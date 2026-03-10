import fs from 'node:fs';

export interface Soulvai2ProfileInjectionGateArgs {
  latestCount: number;
  reportPath?: string;
}

export interface Soulvai2ProfileInjectionGateResultRow {
  workspace_key: string;
  agent_id: string;
  materialized: {
    preparedNull: boolean;
    resolvedDomainProfile: string | null;
    presetExists: boolean;
    identityPrefix: string;
    soulPrefix: string;
    cardDataKeys: string[];
    characterName: string | null;
  };
}

export interface Soulvai2ProfileInjectionGatePayload {
  count: number;
  results: Soulvai2ProfileInjectionGateResultRow[];
}

export function parseProfileInjectionGateArgs(
  argv: string[],
): Soulvai2ProfileInjectionGateArgs {
  let latestCount = 14;
  let reportPath: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--latest=')) {
      const parsed = Number.parseInt(arg.slice('--latest='.length), 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --latest value: ${arg}`);
      }
      latestCount = parsed;
      continue;
    }
    if (arg.startsWith('--report=')) {
      reportPath = arg.slice('--report='.length).trim() || undefined;
    }
  }

  return { latestCount, reportPath };
}

export function evaluateProfileInjectionGate(
  payload: Soulvai2ProfileInjectionGatePayload,
  requiredCount: number,
): { ok: boolean; failures: string[] } {
  const failures: string[] = [];

  if (payload.count < requiredCount) {
    failures.push(`expected at least ${requiredCount} rows, got ${payload.count}`);
  }

  for (const row of payload.results) {
    const materialized = row.materialized;
    const prefix = row.workspace_key;
    if (materialized.preparedNull) failures.push(`${prefix}: prepareClawtiCardData returned null`);
    if (!materialized.resolvedDomainProfile) failures.push(`${prefix}: resolvedDomainProfile missing`);
    if (!materialized.presetExists) failures.push(`${prefix}: preset.json missing`);
    if (!materialized.identityPrefix) failures.push(`${prefix}: IDENTITY.md empty`);
    if (!materialized.soulPrefix) failures.push(`${prefix}: SOUL.md empty`);
    if (!materialized.characterName) failures.push(`${prefix}: character_name missing`);
    if (!Array.isArray(materialized.cardDataKeys) || materialized.cardDataKeys.length === 0) {
      failures.push(`${prefix}: card-data.json keys missing`);
    }
  }

  return {
    ok: failures.length === 0,
    failures,
  };
}

export function maybeWriteProfileInjectionReport(
  reportPath: string | undefined,
  payload: unknown,
): void {
  if (!reportPath) return;
  fs.writeFileSync(reportPath, JSON.stringify(payload, null, 2), 'utf-8');
}
