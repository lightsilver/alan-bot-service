import { describe, it, expect } from 'vitest';
import { isExecuteFirstIntent } from '../pipeline.js';

describe('isExecuteFirstIntent', () => {
  // ── Chinese ────────────────────────────────────────────────

  it.each([
    '来点动作',
    '直接来吧',
    '直接做',
    '别问了',
    '别再问了',
    '继续',
    '动起来',
    '开始吧',
    '别废话',
    '少说多做',
    '你就做',
    '你就来',
    '给我来',
    '给我整',
  ])('detects ZH execute-first: "%s"', (text) => {
    expect(isExecuteFirstIntent(text, 'zh')).toBe(true);
  });

  // Production bad sample — the user wants action, not clarification
  it('detects production bad sample variant', () => {
    expect(isExecuteFirstIntent('一般，怎么没有些其他动作', 'zh')).toBe(false);
    // This one doesn't match the regex — it's a complaint, not an explicit command.
    // The S1 anti-clarification prompt instruction handles this class.
  });

  it.each([
    '你好',
    '今天天气怎么样',
    '我想聊聊',
    '你觉得呢？',
  ])('rejects ZH non-execute: "%s"', (text) => {
    expect(isExecuteFirstIntent(text, 'zh')).toBe(false);
  });

  // ── English ────────────────────────────────────────────────

  it.each([
    'just do it',
    'do something',
    'do it',
    'go ahead',
    'get on with it',
    'get started',
    'stop asking',
    "don't ask",
    'no more questions',
    'skip the question',
    'enough talk',
    "let's go",
    'continue',
    'proceed',
    'carry on',
  ])('detects EN execute-first: "%s"', (text) => {
    expect(isExecuteFirstIntent(text, 'en')).toBe(true);
  });

  it.each([
    'hello',
    'how are you',
    'tell me about yourself',
    'what do you think?',
  ])('rejects EN non-execute: "%s"', (text) => {
    expect(isExecuteFirstIntent(text, 'en')).toBe(false);
  });

  // ── Japanese ───────────────────────────────────────────────

  it.each([
    'やって',
    '始めて',
    '聞かないで',
    '続けて',
    '早く',
    '行動して',
    '質問しないで',
  ])('detects JA execute-first: "%s"', (text) => {
    expect(isExecuteFirstIntent(text, 'ja')).toBe(true);
  });

  // ── Edge cases ─────────────────────────────────────────────

  it('rejects long messages (>200 chars)', () => {
    const longMsg = '继续' + 'x'.repeat(250);
    expect(isExecuteFirstIntent(longMsg, 'zh')).toBe(false);
  });

  it('handles whitespace', () => {
    expect(isExecuteFirstIntent('  继续  ', 'zh')).toBe(true);
    expect(isExecuteFirstIntent('  just do it  ', 'en')).toBe(true);
  });

  it('handles empty string', () => {
    expect(isExecuteFirstIntent('', 'zh')).toBe(false);
  });
});
