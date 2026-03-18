import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { extractStyleEnvelope } from '../style-extractor.js';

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

describe('extractStyleEnvelope', () => {
  it('extracts identity_frame from card data with character_name', () => {
    workspacePath = createTempWorkspace('style-ext-');
    writeFile('IDENTITY.md', '# 瑟濂\n\n## Role\n- 辉石魔法教师\n- 卡利亚王城学院院长');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 骄傲、精确\n- 教学者语气');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: '瑟濂',
      system_prompt: '你是辉石魔法教师瑟濂。',
      mes_example: '{{char}}: ……哦，你来了。\n{{char}}: 今天的课题是辉石魔法的基础理论。',
    }));

    const envelope = extractStyleEnvelope(workspacePath);

    expect(envelope.identity_frame).toContain('瑟濂');
    expect(envelope.identity_frame.length).toBeGreaterThan(0);
  });

  it('extracts voice_traits from SOUL.md and IDENTITY.md', () => {
    workspacePath = createTempWorkspace('style-ext-');
    writeFile('IDENTITY.md', '# Test\n\n## Personality\n- 冷静、克制\n- 持续关注用户');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 温柔\n- 外露\n- 坦率');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test',
      system_prompt: '普通角色',
      mes_example: '',
    }));

    const envelope = extractStyleEnvelope(workspacePath);

    expect(envelope.voice_traits.length).toBeGreaterThan(0);
    expect(envelope.voice_traits.length).toBeLessThanOrEqual(6);
  });

  it('extracts micro_anchors from mes_example with max 5', () => {
    workspacePath = createTempWorkspace('style-ext-');
    writeFile('IDENTITY.md', '# Test');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test',
      system_prompt: '角色',
      mes_example: [
        '{{char}}: ……哦，你来了。',
        '{{char}}: 是吗？那倒是有趣。',
        '{{char}}: 别急……慢慢来。',
        '{{char}}: 你确定？',
        '{{char}}: 嗯……也罢。',
        '{{char}}: 又是你啊！',
        '{{char}}: 这次……算了。',
      ].join('\n'),
    }));

    const envelope = extractStyleEnvelope(workspacePath);

    expect(envelope.micro_anchors.length).toBeLessThanOrEqual(5);
    expect(envelope.micro_anchors.length).toBeGreaterThan(0);
    for (const anchor of envelope.micro_anchors) {
      expect(anchor.pattern).toBeTruthy();
      expect(anchor.example_fragment).toBeTruthy();
    }
  });

  it('returns default envelope for empty workspace', () => {
    workspacePath = createTempWorkspace('style-ext-');

    const envelope = extractStyleEnvelope(workspacePath);

    expect(envelope.identity_frame).toEqual([]);
    expect(envelope.voice_traits).toEqual([]);
    expect(envelope.micro_anchors).toEqual([]);
    expect(envelope.address_forms.fallback_locale).toBe('en');
  });

  it('detects correct fallback locale from Chinese card', () => {
    workspacePath = createTempWorkspace('style-ext-');
    writeFile('IDENTITY.md', '# 测试角色');
    writeFile('SOUL.md', '');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: '测试',
      system_prompt: '你是一个测试角色。',
      mes_example: '{{char}}: 你好。',
    }));

    const envelope = extractStyleEnvelope(workspacePath);

    expect(envelope.address_forms.fallback_locale).toBe('zh');
  });
});
