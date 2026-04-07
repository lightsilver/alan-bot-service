import crypto from 'node:crypto';
import fs from 'node:fs';

export type SkillOwner = 'repo' | 'workspace' | 'external';
export type SkillSourceType = 'repo' | 'workspace' | 'github' | 'local';

export interface SkillLockEntry {
  name: string;
  path: string;
  description: string;
  owner: SkillOwner;
  source: string;
  sourceType: SkillSourceType;
  computedHash: string;
}

export interface SkillsLockFile {
  version: 1;
  skills: Record<string, SkillLockEntry>;
}

export function computeSkillHash(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function buildSkillLockEntry(input: {
  name: string;
  path: string;
  description: string;
  owner: SkillOwner;
  source: string;
  sourceType: SkillSourceType;
  content: string;
}): SkillLockEntry {
  return {
    name: input.name,
    path: input.path,
    description: input.description,
    owner: input.owner,
    source: input.source,
    sourceType: input.sourceType,
    computedHash: computeSkillHash(input.content),
  };
}

export function readSkillsLockFile(filePath: string): SkillsLockFile {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw) as SkillsLockFile;
  if (parsed.version !== 1 || typeof parsed.skills !== 'object' || !parsed.skills) {
    throw new Error(`Invalid skills lock file: ${filePath}`);
  }
  return parsed;
}

export function writeSkillsLockFile(filePath: string, lockFile: SkillsLockFile): void {
  const sortedEntries = Object.fromEntries(
    Object.entries(lockFile.skills).sort(([a], [b]) => a.localeCompare(b)),
  );
  const normalized: SkillsLockFile = {
    version: 1,
    skills: sortedEntries,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
}
