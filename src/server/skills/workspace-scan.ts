import fs from 'node:fs';
import path from 'node:path';
import {
  createRegistryEntryFromSkillFile,
  type SkillRegistryEntry,
} from './registry.js';

export const WORKSPACE_SKILLS_DIR = path.join('.agents', 'skills');

export function getWorkspaceSkillsPath(workspacePath: string): string {
  return path.join(workspacePath, WORKSPACE_SKILLS_DIR);
}

export function listWorkspaceSkills(workspacePath: string): SkillRegistryEntry[] {
  const skillsRoot = getWorkspaceSkillsPath(workspacePath);
  if (!fs.existsSync(skillsRoot)) return [];

  return fs.readdirSync(skillsRoot)
    .map((entry) => path.join(skillsRoot, entry, 'SKILL.md'))
    .filter((skillPath) => fs.existsSync(skillPath))
    .map((skillPath) => createRegistryEntryFromSkillFile({
      rootPath: workspacePath,
      skillPath,
      owner: 'workspace',
      source: 'workspace-local',
      sourceType: 'workspace',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
