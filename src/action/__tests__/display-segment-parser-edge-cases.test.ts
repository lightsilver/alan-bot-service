/**
 * Edge-case stress tests for the display segment parser.
 * Each test targets a specific real-world failure mode.
 */
import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';

describe('parser edge cases — marker handling', () => {
  it('handles nested asterisks: bold inside italics', () => {
    const result = parseDisplaySegments('***她深吸了一口气***"好。"');
    // Should not break — at minimum extract some narration + dialogue
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('handles unmatched single asterisk (not a marker)', () => {
    const result = parseDisplaySegments('她说，*算了，不说了');
    // Unmatched * should not crash
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('handles asterisk within quoted dialogue', () => {
    const result = parseDisplaySegments('"我*真的*不知道。"');
    // The * inside quotes should not be treated as narration markers
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(dialogue).toBeDefined();
  });

  it('handles multiple consecutive narration markers', () => {
    const result = parseDisplaySegments('*她站起来* *走向窗边* *推开了窗*');
    const narrations = result.filter(s => s.type === 'narration');
    expect(narrations.length).toBe(3);
  });
});

describe('parser edge cases — Chinese speech cues', () => {
  it('handles 说 without explicit comma separator', () => {
    const result = parseDisplaySegments('她低头说我不想去。');
    // This is ambiguous — parser may or may not split it
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  it('handles speech cue with 问道', () => {
    const result = parseDisplaySegments('她抬起头，轻声问道："你还好吗？"');
    const narration = result.find(s => s.type === 'narration');
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(narration).toBeDefined();
    expect(dialogue).toBeDefined();
    expect(dialogue!.content).toContain('你还好吗');
  });

  it('handles speech cue with 丢下一句', () => {
    const result = parseDisplaySegments('他站起身，丢下一句："你自己看着办。"');
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(dialogue).toBeDefined();
    expect(dialogue!.content).toContain('你自己看着办');
  });

  it('does not false-positive on 说 in normal dialogue', () => {
    // "你说得对" is dialogue, not a speech cue
    const result = parseDisplaySegments('你说得对，我也这么觉得。');
    expect(result[0].type).toBe('dialogue');
  });
});

describe('parser edge cases — quote styles', () => {
  it('handles Chinese「」quotes', () => {
    const result = parseDisplaySegments('*她歪头*「你认真的？」');
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(dialogue).toBeDefined();
    expect(dialogue!.content).toContain('你认真的');
  });

  it('handles English smart quotes', () => {
    const result = parseDisplaySegments('*She smiled* \u201CHello.\u201D');
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(dialogue).toBeDefined();
  });

  it('handles mixed quote styles in one reply', () => {
    const result = parseDisplaySegments('*她抬手*"第一句。"\n\n*她转身*「第二句。」');
    const dialogues = result.filter(s => s.type === 'dialogue');
    expect(dialogues.length).toBe(2);
  });
});

describe('parser edge cases — multiline and structure', () => {
  it('handles triple newline between segments', () => {
    const result = parseDisplaySegments('*她叹了口气*\n\n\n"算了。"');
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('handles reply that is just an emoji', () => {
    const result = parseDisplaySegments('🤔');
    expect(result.length).toBe(1);
    expect(result[0].type).toBe('dialogue');
  });

  it('handles reply that is just a kaomoji', () => {
    const result = parseDisplaySegments('(´・ω・`)');
    expect(result.length).toBe(1);
  });

  it('handles reply with only whitespace between markers', () => {
    const result = parseDisplaySegments('*动作一*   *动作二*');
    const narrations = result.filter(s => s.type === 'narration');
    expect(narrations.length).toBe(2);
  });

  it('handles extremely long single-paragraph reply', () => {
    const longText = '她看着远方。'.repeat(100);
    const result = parseDisplaySegments(longText);
    expect(result.length).toBeGreaterThanOrEqual(1);
    // Should not crash or hang
  });
});

describe('parser edge cases — English text', () => {
  it('handles English narration in asterisks followed by dialogue', () => {
    const result = parseDisplaySegments('*She leaned back in her chair* "Tell me more."');
    expect(result).toEqual([
      { type: 'narration', content: 'She leaned back in her chair' },
      { type: 'dialogue', content: 'Tell me more.' },
    ]);
  });

  it('handles English text without any markers as dialogue', () => {
    const result = parseDisplaySegments("Hey, how's it going? I was wondering about that.");
    expect(result[0].type).toBe('dialogue');
  });

  it('handles English bold narration', () => {
    const result = parseDisplaySegments('**He turned away.** "Fine."');
    expect(result[0].type).toBe('narration');
    expect(result[0].content).toBe('He turned away.');
    expect(result[1].type).toBe('dialogue');
  });
});

describe('parser edge cases — image handling', () => {
  it('handles image between text segments', () => {
    const result = parseDisplaySegments(
      '*她把照片递给你*\n\n![selfie](https://example.com/photo.jpg)\n\n"你看这张。"'
    );
    const image = result.find(s => s.type === 'image');
    expect(image).toBeDefined();
    if (image && image.type === 'image') {
      expect(image.url).toBe('https://example.com/photo.jpg');
    }
  });

  it('handles image with empty alt text', () => {
    const result = parseDisplaySegments('![](https://example.com/photo.jpg)');
    expect(result.length).toBe(1);
    expect(result[0].type).toBe('image');
  });

  it('does not treat broken markdown as image', () => {
    const result = parseDisplaySegments('![not a real image');
    expect(result[0].type).not.toBe('image');
  });
});

describe('parser edge cases — looksLikeActionNarration', () => {
  it('classifies 他/她 + action verb as narration', () => {
    expect(parseDisplaySegments('她轻轻笑了一声。')[0].type).toBe('narration');
    expect(parseDisplaySegments('他伸手拿起杯子。')[0].type).toBe('narration');
    expect(parseDisplaySegments('她靠近了一些。')[0].type).toBe('narration');
  });

  it('classifies 你/我 as dialogue, not narration', () => {
    expect(parseDisplaySegments('你怎么看？')[0].type).toBe('dialogue');
    expect(parseDisplaySegments('我也不确定。')[0].type).toBe('dialogue');
    expect(parseDisplaySegments('我们走吧。')[0].type).toBe('dialogue');
  });

  it('classifies text with question marks as dialogue', () => {
    expect(parseDisplaySegments('她在想什么？')[0].type).toBe('dialogue');
  });

  it('classifies text with exclamation marks as dialogue', () => {
    expect(parseDisplaySegments('她怎么敢！')[0].type).toBe('dialogue');
  });
});
