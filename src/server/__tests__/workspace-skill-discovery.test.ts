import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { listWorkspaceSkills } from '../skills/workspace-scan.js';

let workspacePath = '';

function writeWorkspaceSkill(name: string, content: string): void {
  const skillPath = path.join(workspacePath, '.agents', 'skills', name, 'SKILL.md');
  fs.mkdirSync(path.dirname(skillPath), { recursive: true });
  fs.writeFileSync(skillPath, content, 'utf8');
}

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('workspace-local skill discovery', () => {
  it('discovers workspace-local skills separately from repo skills', () => {
    workspacePath = createTempWorkspace('alan-workspace-skills-', {
      withWorkspaceSkillsDir: true,
    });
    writeWorkspaceSkill('operator-notes', `---
name: operator-notes
description: Wrapper-only operator helper
---

# Operator Notes
`);

    const skills = listWorkspaceSkills(workspacePath);
    expect(skills).toHaveLength(1);
    expect(skills[0]).toMatchObject({
      name: 'operator-notes',
      owner: 'workspace',
      source: 'workspace-local',
      sourceType: 'workspace',
      description: 'Wrapper-only operator helper',
    });
    expect(skills[0]?.path).toBe(path.join('.agents', 'skills', 'operator-notes', 'SKILL.md'));
    expect(skills[0]?.computedHash).toHaveLength(64);
  });
});
