import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadThresholdProfile,
  resolveThresholds,
} from '../threshold-profile.js';

const tempFiles: string[] = [];

describe('threshold profile', () => {
  afterEach(() => {
    for (const p of tempFiles.splice(0)) {
      fs.rmSync(p, { force: true });
    }
  });

  it('loads a valid profile and applies overrides with precedence', () => {
    const profilePath = writeTmp({
      primary: { felt_understood: 0.2 },
      secondary: { proactive_timing_naturalness: -0.05 },
      companion: { relational_continuity: 0.6 },
    });

    const profile = loadThresholdProfile(profilePath);
    const resolved = resolveThresholds(profile, {
      primary: { felt_understood: 0.4 },
      secondary: { memory_continuity_correctness: 0.3 },
      companion: { relational_continuity: 0.7 },
    });

    expect(resolved.primary.felt_understood).toBe(0.4);
    expect(resolved.secondary.proactive_timing_naturalness).toBe(-0.05);
    expect(resolved.secondary.memory_continuity_correctness).toBe(0.3);
    expect(resolved.companion.relational_continuity).toBe(0.7);
  });

  it('throws on invalid numeric value', () => {
    const profilePath = writeTmp({
      primary: { felt_understood: 'bad' },
    });

    expect(() => loadThresholdProfile(profilePath)).toThrow(
      /Invalid number at primary\.felt_understood/,
    );
  });
});

function writeTmp(obj: unknown): string {
  const p = path.join(
    os.tmpdir(),
    `threshold-profile-${Date.now()}-${Math.random()}.json`,
  );
  fs.writeFileSync(p, JSON.stringify(obj), 'utf-8');
  tempFiles.push(p);
  return p;
}
