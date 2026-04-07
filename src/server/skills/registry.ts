import fs from 'node:fs';
import path from 'node:path';
import {
  buildSkillLockEntry,
  type SkillLockEntry,
} from './lockfile.js';

export interface SkillRegistryEntry extends SkillLockEntry {}

export const REPO_SKILLS_DIR = 'skills';

function readSkillDescriptionFromContent(content: string): string {
  const match = content.match(/^description:\s*(.+)$/m);
  return match ? match[1]!.trim().replace(/^['"]|['"]$/g, '') : '';
}

export function readSkillDescriptionFromFile(skillPath: string): string {
  return readSkillDescriptionFromContent(fs.readFileSync(skillPath, 'utf8'));
}

export function createRegistryEntryFromSkillFile(input: {
  rootPath: string;
  skillPath: string;
  owner: 'repo' | 'workspace';
  source: string;
  sourceType: 'repo' | 'workspace';
}): SkillRegistryEntry {
  const content = fs.readFileSync(input.skillPath, 'utf8');
  const name = path.basename(path.dirname(input.skillPath));
  return buildSkillLockEntry({
    name,
    path: path.relative(input.rootPath, input.skillPath),
    description: readSkillDescriptionFromContent(content),
    owner: input.owner,
    source: input.source,
    sourceType: input.sourceType,
    content,
  });
}

export function listRepoSkills(repoRoot = process.cwd()): SkillRegistryEntry[] {
  const skillsRoot = path.join(repoRoot, REPO_SKILLS_DIR);
  if (!fs.existsSync(skillsRoot)) return [];

  return fs.readdirSync(skillsRoot)
    .map((entry) => path.join(skillsRoot, entry, 'SKILL.md'))
    .filter((skillPath) => fs.existsSync(skillPath))
    .map((skillPath) => createRegistryEntryFromSkillFile({
      rootPath: repoRoot,
      skillPath,
      owner: 'repo',
      source: 'repo',
      sourceType: 'repo',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
