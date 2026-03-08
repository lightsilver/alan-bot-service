import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import { buildPersonalityProfileFromWorkspace } from '../personality-mapper.js';

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('personality mapper', () => {
  it('maps IDENTITY, SOUL, and card-data into a bounded personality profile', () => {
    workspacePath = createTempWorkspace('alan-personality-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 冷冽、克制、完美主义、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制、锋利\n\n## 关系推进策略\n- 通过高标准关注推进亲密\n');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但持续关注用户的人。',
      mes_example: '<START> 你先说重点。现在最卡住你的地方是什么？',
    }, null, 2));

    const profile = buildPersonalityProfileFromWorkspace(workspacePath);

    expect(profile.inhibition).toBeGreaterThan(profile.initiative);
    expect(profile.expressivity).toBeGreaterThanOrEqual(0);
    expect(profile.boundary_sensitivity).toBeGreaterThan(0);
    expect(profile.conflict_reactivity).toBeGreaterThanOrEqual(0);
  });

  it('uses MBTI only as an initializer and still returns the runtime profile shape', () => {
    workspacePath = createTempWorkspace('alan-personality-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({ character_name: 'Test Character' }, null, 2));

    const profile = buildPersonalityProfileFromWorkspace(workspacePath, { mbti: 'INFP' });

    expect(profile.initiative).toBeTypeOf('number');
    expect(profile.attachment_need).toBeTypeOf('number');
    expect(profile.conflict_reactivity).toBeTypeOf('number');
  });

  it('lets explicit author overrides win over inferred defaults', () => {
    workspacePath = createTempWorkspace('alan-personality-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 热情、外露');
    writeFile('internal/card-data.json', JSON.stringify({ character_name: 'Test Character' }, null, 2));
    writeFile('internal/personality-profile.json', JSON.stringify({
      initiative: 12,
      inhibition: 88,
      expressivity: 33,
      attachment_need: 66,
      boundary_sensitivity: 55,
      conflict_reactivity: 22,
    }, null, 2));

    const profile = buildPersonalityProfileFromWorkspace(workspacePath);

    expect(profile.initiative).toBe(12);
    expect(profile.inhibition).toBe(88);
    expect(profile.expressivity).toBe(33);
  });
});
