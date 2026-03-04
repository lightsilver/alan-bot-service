import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
  DEFAULT_PRIMARY_DELTA_THRESHOLDS,
  type CompanionDeltaThresholds,
  type PrimaryMetricThresholds,
} from './companion-summary.js';
import {
  DEFAULT_SECONDARY_DELTA_THRESHOLDS,
  type SecondaryMetricThresholds,
} from './secondary-metrics.js';

export interface ThresholdProfile {
  primary?: Partial<PrimaryMetricThresholds>;
  secondary?: Partial<SecondaryMetricThresholds>;
  companion?: Partial<CompanionDeltaThresholds>;
}

export interface ThresholdOverrides {
  primary?: Partial<PrimaryMetricThresholds>;
  secondary?: Partial<SecondaryMetricThresholds>;
  companion?: Partial<CompanionDeltaThresholds>;
}

export interface ResolvedThresholds {
  primary: PrimaryMetricThresholds;
  secondary: SecondaryMetricThresholds;
  companion: CompanionDeltaThresholds;
}

export function loadThresholdProfile(profilePath: string): ThresholdProfile {
  const resolved = path.resolve(profilePath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse threshold profile ${resolved}: ${msg}`);
  }
  return normalizeThresholdProfile(parsed, resolved);
}

export function resolveThresholds(
  profile: ThresholdProfile | undefined,
  overrides: ThresholdOverrides,
): ResolvedThresholds {
  return {
    primary: {
      ...DEFAULT_PRIMARY_DELTA_THRESHOLDS,
      ...(profile?.primary ?? {}),
      ...(overrides.primary ?? {}),
    },
    secondary: {
      ...DEFAULT_SECONDARY_DELTA_THRESHOLDS,
      ...(profile?.secondary ?? {}),
      ...(overrides.secondary ?? {}),
    },
    companion: {
      ...DEFAULT_COMPANION_DELTA_THRESHOLDS,
      ...(profile?.companion ?? {}),
      ...(overrides.companion ?? {}),
    },
  };
}

function normalizeThresholdProfile(
  input: unknown,
  profilePath: string,
): ThresholdProfile {
  if (!isObject(input)) {
    throw new Error(`Threshold profile must be an object: ${profilePath}`);
  }
  return {
    primary: normalizePrimary(input.primary, profilePath),
    secondary: normalizeSecondary(input.secondary, profilePath),
    companion: normalizeCompanion(input.companion, profilePath),
  };
}

function normalizePrimary(
  value: unknown,
  profilePath: string,
): Partial<PrimaryMetricThresholds> | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    throw new Error(`primary must be an object: ${profilePath}`);
  }
  const out: Partial<PrimaryMetricThresholds> = {};
  setIfDefined(
    out,
    'felt_understood',
    parseOptionalFinite(
      value.felt_understood,
      'primary.felt_understood',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'continue_chat_intent',
    parseOptionalFinite(
      value.continue_chat_intent,
      'primary.continue_chat_intent',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'character_distinctiveness',
    parseOptionalFinite(
      value.character_distinctiveness,
      'primary.character_distinctiveness',
      profilePath,
    ),
  );
  return out;
}

function normalizeSecondary(
  value: unknown,
  profilePath: string,
): Partial<SecondaryMetricThresholds> | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    throw new Error(`secondary must be an object: ${profilePath}`);
  }
  const out: Partial<SecondaryMetricThresholds> = {};
  setIfDefined(
    out,
    'memory_continuity_correctness',
    parseOptionalFinite(
      value.memory_continuity_correctness,
      'secondary.memory_continuity_correctness',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'proactive_timing_naturalness',
    parseOptionalFinite(
      value.proactive_timing_naturalness,
      'secondary.proactive_timing_naturalness',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'suppress_hesitate_realism',
    parseOptionalFinite(
      value.suppress_hesitate_realism,
      'secondary.suppress_hesitate_realism',
      profilePath,
    ),
  );
  return out;
}

function normalizeCompanion(
  value: unknown,
  profilePath: string,
): Partial<CompanionDeltaThresholds> | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    throw new Error(`companion must be an object: ${profilePath}`);
  }
  const out: Partial<CompanionDeltaThresholds> = {};
  setIfDefined(
    out,
    'perceived_understanding',
    parseOptionalFinite(
      value.perceived_understanding,
      'companion.perceived_understanding',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'reengagement_intent',
    parseOptionalFinite(
      value.reengagement_intent,
      'companion.reengagement_intent',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'relational_continuity',
    parseOptionalFinite(
      value.relational_continuity,
      'companion.relational_continuity',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'character_distinctiveness',
    parseOptionalFinite(
      value.character_distinctiveness,
      'companion.character_distinctiveness',
      profilePath,
    ),
  );
  setIfDefined(
    out,
    'non_intrusive_proactivity',
    parseOptionalFinite(
      value.non_intrusive_proactivity,
      'companion.non_intrusive_proactivity',
      profilePath,
    ),
  );
  return out;
}

function parseOptionalFinite(
  value: unknown,
  field: string,
  profilePath: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid number at ${field} in ${profilePath}`);
  }
  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function setIfDefined<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): void {
  if (value === undefined) return;
  target[key] = value;
}
