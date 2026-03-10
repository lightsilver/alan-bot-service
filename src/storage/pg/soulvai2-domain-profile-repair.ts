export type DomainProfile = 'companion_safe' | 'therapeutic_support' | 'creator_adult';

export interface Soulvai2RepairCandidate {
  agentId: string;
  workspaceKey: string;
  mode: string;
  cardSource: string;
}

export interface Soulvai2RepairPlanEntry extends Soulvai2RepairCandidate {
  domainProfile: DomainProfile;
  reason: 'bulk_default' | 'override';
}

export interface Soulvai2RepairOptions {
  latestCount: number;
  defaultDomain: DomainProfile;
  overrides?: Record<string, DomainProfile>;
}

export interface Soulvai2RepairArgs extends Soulvai2RepairOptions {
  dryRun: boolean;
}

const VALID_DOMAIN_PROFILES = new Set<DomainProfile>([
  'companion_safe',
  'therapeutic_support',
  'creator_adult',
]);

function assertDomainProfile(value: string): DomainProfile {
  if (VALID_DOMAIN_PROFILES.has(value as DomainProfile)) {
    return value as DomainProfile;
  }
  throw new Error(
    `Invalid domain profile "${value}". Expected one of companion_safe, therapeutic_support, creator_adult`,
  );
}

function parseInteger(value: string, flagName: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${flagName} must be a positive integer`);
  }
  return parsed;
}

export function parseRepairArgs(argv: string[]): Soulvai2RepairArgs {
  let latestCount = 14;
  let defaultDomain: DomainProfile = 'companion_safe';
  const overrides: Record<string, DomainProfile> = {};
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg.startsWith('--latest=')) {
      latestCount = parseInteger(arg.slice('--latest='.length), '--latest');
      continue;
    }
    if (arg.startsWith('--default-domain=')) {
      defaultDomain = assertDomainProfile(arg.slice('--default-domain='.length));
      continue;
    }
    if (arg.startsWith('--agent-domain=')) {
      const payload = arg.slice('--agent-domain='.length);
      const separatorIndex = payload.lastIndexOf(':');
      if (separatorIndex <= 0 || separatorIndex === payload.length - 1) {
        throw new Error('--agent-domain must be formatted as <agentId>:<domain_profile>');
      }
      const agentId = payload.slice(0, separatorIndex).trim();
      const profile = assertDomainProfile(payload.slice(separatorIndex + 1).trim());
      if (!agentId) {
        throw new Error('--agent-domain requires a non-empty agentId');
      }
      overrides[agentId] = profile;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  return {
    latestCount,
    defaultDomain,
    overrides,
    dryRun,
  };
}

export function buildRepairPlan(
  rows: Soulvai2RepairCandidate[],
  options: Soulvai2RepairOptions,
): Soulvai2RepairPlanEntry[] {
  const selectedRows = rows.slice(0, options.latestCount);
  return selectedRows.map((row) => {
    const overriddenDomain = options.overrides?.[row.agentId];
    return {
      ...row,
      domainProfile: overriddenDomain ?? options.defaultDomain,
      reason: overriddenDomain ? 'override' : 'bulk_default',
    };
  });
}
