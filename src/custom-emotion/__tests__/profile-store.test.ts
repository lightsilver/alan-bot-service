import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readCustomEmotionProfile,
  writeCustomEmotionProfile,
  ensureEmotionProfileEntry,
} from '../profile-store.js';

describe('custom emotion profile store', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns defaults when file missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-profile-test-'));
    dirs.push(dir);
    const profile = readCustomEmotionProfile(dir);
    expect(profile.version).toBe(1);
    expect(profile.emotions).toEqual({});
  });

  it('round-trips profile and ensures entry', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-profile-test-'));
    dirs.push(dir);
    const profile = readCustomEmotionProfile(dir);
    const entry = ensureEmotionProfileEntry(profile, 'hello_kitty');
    entry.delta_gain = 1.2;
    writeCustomEmotionProfile(dir, profile);

    const loaded = readCustomEmotionProfile(dir);
    expect(loaded.emotions.hello_kitty.delta_gain).toBe(1.2);
    expect(loaded.emotions.hello_kitty.samples).toBe(0);
  });
});
