import { describe, it, expect } from 'vitest';
import { assemble, LITERARY_BASE } from '../prompt-assembler.js';
import type { AssemblyParams } from '../prompt-assembler.js';

function makeParams(overrides: Partial<AssemblyParams> = {}): AssemblyParams {
  return {
    systemPrompt: 'You are a test character.',
    soulMd: '',
    mesExample: '',
    constantWI: [],
    impulseMd: '',
    emotionNarrative: '感受到安静的喜悦。',
    activatedWI: [],
    chatHistory: [{ role: 'user', content: 'hello' }],
    postHistoryInstructions: '',
    ...overrides,
  };
}

describe('assembler quality block', () => {
  it('injects LITERARY_BASE when outputStyle is default', () => {
    const result = assemble(makeParams({ outputStyle: 'default', language: 'zh' }));
    expect(result.system).toContain('展示而非叙述');
    expect(result.system).toContain('show don\'t tell');
  });

  it('injects LITERARY_BASE when outputStyle is omitted', () => {
    const result = assemble(makeParams({ language: 'zh' }));
    expect(result.system).toContain('展示而非叙述');
  });

  it('does NOT inject LITERARY_BASE when outputStyle is casual', () => {
    const result = assemble(makeParams({ outputStyle: 'casual', language: 'zh' }));
    expect(result.system).not.toContain('展示而非叙述');
    expect(result.system).not.toContain('Writing Quality');
  });

  it('injects writingDirective when outputStyle is default', () => {
    const directive = '用留白和省略传达沉重感。';
    const result = assemble(makeParams({
      outputStyle: 'default',
      language: 'zh',
      writingDirective: directive,
    }));
    expect(result.system).toContain(directive);
    expect(result.system).toContain('展示而非叙述'); // also has base
  });

  it('does NOT inject writingDirective when outputStyle is casual', () => {
    const directive = '用留白和省略传达沉重感。';
    const result = assemble(makeParams({
      outputStyle: 'casual',
      language: 'zh',
      writingDirective: directive,
    }));
    expect(result.system).not.toContain(directive);
  });

  it('uses correct language for LITERARY_BASE', () => {
    const enResult = assemble(makeParams({ outputStyle: 'default', language: 'en' }));
    expect(enResult.system).toContain('Show don\'t tell');
    expect(enResult.system).not.toContain('展示而非叙述');

    const jaResult = assemble(makeParams({ outputStyle: 'default', language: 'ja' }));
    expect(jaResult.system).toContain('語りではなく描写');
  });

  it('wraps emotion narrative with framing tag', () => {
    const result = assemble(makeParams({
      emotionNarrative: '感受到安静的喜悦。',
      language: 'zh',
    }));
    expect(result.system).toContain('[角色内心状态——写作参考，不要直接写出]');
    expect(result.system).toContain('感受到安静的喜悦。');
  });

  it('uses en framing tag for english', () => {
    const result = assemble(makeParams({
      emotionNarrative: 'Feeling quiet happiness.',
      language: 'en',
    }));
    expect(result.system).toContain('[Character inner state');
    expect(result.system).toContain('do not quote directly');
  });

  it('LITERARY_BASE constant covers all three languages', () => {
    expect(LITERARY_BASE.zh).toBeTruthy();
    expect(LITERARY_BASE.en).toBeTruthy();
    expect(LITERARY_BASE.ja).toBeTruthy();
    expect(LITERARY_BASE.zh).toContain('展示而非叙述');
    expect(LITERARY_BASE.en).toContain('Show don\'t tell');
    expect(LITERARY_BASE.ja).toContain('語りではなく描写');
  });

  it('quality block appears before impulse in L3', () => {
    const result = assemble(makeParams({
      outputStyle: 'default',
      language: 'zh',
      impulseMd: '# Impulse\nvalue: 0.7',
      writingDirective: '用留白和省略传达沉重感。',
    }));
    const qualityIdx = result.system.indexOf('写作质量要求');
    const impulseIdx = result.system.indexOf('# Impulse');
    expect(qualityIdx).toBeGreaterThan(-1);
    expect(impulseIdx).toBeGreaterThan(-1);
    expect(qualityIdx).toBeLessThan(impulseIdx);
  });

  it('injects structured memory context into system prompt', () => {
    const result = assemble(makeParams({
      language: 'zh',
      memoryContext: '## Companion Memory Snapshot\n- 用户喜欢爵士乐',
    }));
    expect(result.system).toContain('Companion Memory Snapshot');
    expect(result.system).toContain('用户喜欢爵士乐');
  });

  it('injects goal context into system prompt', () => {
    const result = assemble(makeParams({
      language: 'zh',
      goalContext: '## 当前目标上下文\n- 主目标: user_delight',
    }));
    expect(result.system).toContain('当前目标上下文');
    expect(result.system).toContain('user_delight');
  });

  it('injects relationship runtime context into system prompt', () => {
    const result = assemble(makeParams({
      language: 'zh',
      relationshipContext:
        '关系运行时规则：\n{"level":1,"effective_level":1,"warmth_boosted":false}\n- 当前仍是早期接触。',
    }));
    expect(result.system).toContain('关系运行时规则');
    expect(result.system).toContain('"effective_level":1');
    expect(result.system).toContain('当前仍是早期接触');
  });

  // ── Regression: self-talk / user-anchor guard ──────────────────────

  it('REGRESSION: reactive trigger (user_message) blocks assistantPrefill', () => {
    const result = assemble(makeParams({
      language: 'zh',
      triggerType: 'user_message',
      assistantPrefill: '**她抬起头，目光带着一丝犹豫。**',
      chatHistory: [
        { role: 'user', content: '你今天怎么样？' },
      ],
    }));
    const msgs = result.messages;
    const hasPrefill = msgs.some(m => m.role === 'assistant' && m.content.includes('她抬起头'));
    expect(hasPrefill).toBe(false);
  });

  it('REGRESSION: reactive trigger (default/undefined) blocks assistantPrefill', () => {
    const result = assemble(makeParams({
      language: 'en',
      assistantPrefill: '*She glanced up with hesitation.*',
      chatHistory: [
        { role: 'user', content: 'How are you today?' },
      ],
    }));
    const msgs = result.messages;
    const hasPrefill = msgs.some(m => m.role === 'assistant' && m.content.includes('She glanced up'));
    expect(hasPrefill).toBe(false);
  });

  it('REGRESSION: non-reactive trigger (heartbeat) allows assistantPrefill', () => {
    const result = assemble(makeParams({
      language: 'zh',
      triggerType: 'heartbeat',
      assistantPrefill: '**她抬起头，目光带着一丝犹豫。**',
      chatHistory: [
        { role: 'user', content: '你今天怎么样？' },
      ],
    }));
    const msgs = result.messages;
    const hasPrefill = msgs.some(m => m.role === 'assistant' && m.content.includes('她抬起头'));
    expect(hasPrefill).toBe(true);
  });

  it('REGRESSION: no prefill artifact when assistantPrefill is absent', () => {
    const result = assemble(makeParams({
      language: 'zh',
      chatHistory: [
        { role: 'user', content: '你今天怎么样？' },
      ],
    }));
    const msgs = result.messages;
    const lastMsg = msgs[msgs.length - 1];
    expect(lastMsg.role).toBe('user');
  });

  it('REGRESSION: engagement reminder still present without prefill', () => {
    const result = assemble(makeParams({
      language: 'zh',
      outputStyle: 'default',
      postHistoryInstructions: '保持角色一致性。',
      chatHistory: [
        { role: 'user', content: '你在干嘛' },
      ],
    }));
    const msgs = result.messages;
    const lastUserMsg = [...msgs].reverse().find(m => m.role === 'user');
    expect(lastUserMsg?.content).toContain('请在回复中自然地关注用户');
  });

  it('injects behavior profile and cognitive projection into L3 when present', () => {
    const result = assemble(makeParams({
      language: 'zh',
      behaviorProfileContext:
        '角色行为画像（来自角色卡，作为写法约束而非用户可见内容）：\n{"speech_style":"dry_builder"}',
      cognitiveProjectionContext:
        '当前认知投影（只用于措辞和情绪着色，不要原样暴露给用户）：\n先轻一点，但别显得冷。',
    }));
    expect(result.system).toContain('角色行为画像');
    expect(result.system).toContain('"speech_style":"dry_builder"');
    expect(result.system).toContain('当前认知投影');
    expect(result.system).toContain('先轻一点，但别显得冷');
  });
});
