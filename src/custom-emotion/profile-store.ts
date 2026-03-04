import fs from 'node:fs';
import path from 'node:path';
import type { EmotionDimension } from '../types/index.js';

export interface CustomEmotionProfileEntry {
  delta_gain: number;
  projection_bias?: Partial<Record<EmotionDimension, number>>;
  samples: number;
  updated_at: string;
}

export interface CustomEmotionProfile {
  version: 1;
  updated_at: string;
  emotions: Record<string, CustomEmotionProfileEntry>;
}

const PROFILE_FILENAME = 'custom-emotion-profile.json';
const DEFAULT_GAIN = 1.0;

export function readCustomEmotionProfile(workspacePath: string): CustomEmotionProfile {
  const filePath = getProfilePath(workspacePath);
  try {
    if (!fs.existsSync(filePath)) return makeDefaultProfile();
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<CustomEmotionProfile>;
    return sanitizeProfile(raw);
  } catch {
    return makeDefaultProfile();
  }
}

export function writeCustomEmotionProfile(workspacePath: string, profile: CustomEmotionProfile): void {
  const filePath = getProfilePath(workspacePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(profile, null, 2), 'utf-8');
}

export function ensureEmotionProfileEntry(
  profile: CustomEmotionProfile,
  emotionName: string,
): CustomEmotionProfileEntry {
  const now = new Date().toISOString();
  const existing = profile.emotions[emotionName];
  if (existing) return existing;
  const created: CustomEmotionProfileEntry = {
    delta_gain: DEFAULT_GAIN,
    samples: 0,
    updated_at: now,
  };
  profile.emotions[emotionName] = created;
  profile.updated_at = now;
  return created;
}

export function clampGain(value: number): number {
  return Math.min(1.8, Math.max(0.5, value));
}

function getProfilePath(workspacePath: string): string {
  return path.join(workspacePath, 'internal', PROFILE_FILENAME);
}

function makeDefaultProfile(): CustomEmotionProfile {
  return {
    version: 1,
    updated_at: new Date().toISOString(),
    emotions: {},
  };
}

function sanitizeProfile(raw: Partial<CustomEmotionProfile>): CustomEmotionProfile {
  const now = new Date().toISOString();
  const out: CustomEmotionProfile = {
    version: 1,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
    emotions: {},
  };
  const source = raw.emotions ?? {};
  for (const [name, entryRaw] of Object.entries(source)) {
    if (!entryRaw || typeof entryRaw !== 'object') continue;
    if (name.length === 0 || name.length > 64) continue;
    const entry = entryRaw as Partial<CustomEmotionProfileEntry>;
    const deltaGain = typeof entry.delta_gain === 'number' ? clampGain(entry.delta_gain) : DEFAULT_GAIN;
    const samples = typeof entry.samples === 'number' ? Math.max(0, Math.floor(entry.samples)) : 0;
    const bias = sanitizeProjectionBias(entry.projection_bias);
    out.emotions[name] = {
      delta_gain: deltaGain,
      samples,
      updated_at: typeof entry.updated_at === 'string' ? entry.updated_at : now,
      projection_bias: bias && Object.keys(bias).length > 0 ? bias : undefined,
    };
  }
  return out;
}

function sanitizeProjectionBias(
  raw: Partial<Record<EmotionDimension, number>> | undefined,
): Partial<Record<EmotionDimension, number>> | undefined {
  if (!raw) return undefined;
  const dims: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
  const out: Partial<Record<EmotionDimension, number>> = {};
  for (const dim of dims) {
    const v = raw[dim];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[dim] = Math.min(0.6, Math.max(-0.6, v));
  }
  return out;
}
