import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  listRepoSkills,
} from '../skills/registry.js';
import {
  buildSkillLockEntry,
  readSkillsLockFile,
  writeSkillsLockFile,
} from '../skills/lockfile.js';

describe('skills registry', () => {
  it('discovers repo-hosted skills deterministically', () => {
    const repoRoot = path.resolve(process.cwd());
    const skills = listRepoSkills(repoRoot);

    expect(skills.map((skill) => skill.name)).toEqual([
      'alan-kernel-boundary',
      'alan-trace-contract',
      'chat-test-code-read',
      'control-plane-bootstrap-parity',
      'domain-policy-first',
      'eval-harness',
      'root-cause-analysis',
      'soulvai2-regression-users',
      'start-services',
      'systematic-debugging',
      'verification-before-completion',
      'verify-e2e',
    ]);
    expect(skills.every((skill) => skill.owner === 'repo')).toBe(true);
    expect(skills.every((skill) => skill.sourceType === 'repo')).toBe(true);
    expect(skills.every((skill) => skill.computedHash.length === 64)).toBe(true);
    expect(skills.every((skill) => fs.existsSync(path.join(repoRoot, skill.path)))).toBe(true);
  });

  it('round-trips a lockfile with name/source/hash/owner metadata', () => {
    const tempDir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-skills-lock-'));
    const lockPath = path.join(tempDir, 'skills-lock.json');
    const entry = buildSkillLockEntry({
      name: 'demo-skill',
      path: 'skills/demo-skill/SKILL.md',
      description: 'Demo skill',
      owner: 'repo',
      source: 'repo',
      sourceType: 'repo',
      content: '# demo',
    });

    writeSkillsLockFile(lockPath, {
      version: 1,
      skills: { 'demo-skill': entry },
    });

    const parsed = readSkillsLockFile(lockPath);
    expect(parsed.skills['demo-skill']).toMatchObject({
      name: 'demo-skill',
      owner: 'repo',
      source: 'repo',
      sourceType: 'repo',
      description: 'Demo skill',
    });
    expect(parsed.skills['demo-skill']?.computedHash).toHaveLength(64);

    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
