import { describe, it, expect } from 'vitest';
import { splitSegments, computeSegmentDelays } from '../adapters/message-splitter.js';

describe('splitSegments', () => {
  it('returns single segment for short text', () => {
    expect(splitSegments('Hello world')).toEqual(['Hello world']);
  });

  it('returns original text for empty input', () => {
    expect(splitSegments('')).toEqual(['']);
  });

  it('splits on explicit delimiter \\n\\n---\\n\\n', () => {
    const text = 'Part one\n\n---\n\nPart two\n\n---\n\nPart three';
    expect(splitSegments(text)).toEqual(['Part one', 'Part two', 'Part three']);
  });

  it('splits on double-newline paragraph boundaries', () => {
    // Each paragraph must be >= 30 chars to avoid short-merge
    const text = 'This is the first paragraph with enough content.\n\nThis is the second paragraph also long enough.\n\nAnd this is the third paragraph with details.';
    expect(splitSegments(text)).toEqual([
      'This is the first paragraph with enough content.',
      'This is the second paragraph also long enough.',
      'And this is the third paragraph with details.',
    ]);
  });

  it('merges short segments with next segment', () => {
    // "嗯。" (<30 chars) merges with the next paragraph.
    // Second paragraph is long enough (>30 chars) to flush and leave third separate.
    const text = '嗯。\n\n我想想看，这个问题其实很复杂，需要仔细考虑各个方面的因素。\n\n让我仔细说一下具体的原因和我的分析。';
    const result = splitSegments(text);
    // "嗯。" merged with second paragraph, third stands alone
    expect(result.length).toBe(2);
    expect(result[0]).toContain('嗯。');
    expect(result[0]).toContain('我想想看');
  });

  it('splits long CJK text on sentence boundaries', () => {
    // Build a string guaranteed to be >300 chars (each sentence ~40 chars, 10 sentences = ~400)
    const long = '这是一个非常非常非常长的句子，它包含了很多很多的内容和细节描述。' +
      '接下来是另一个同样非常非常长的句子，也有很多很多需要说的话要表达。' +
      '然后还有第三个句子，继续详细地描述这个复杂而有趣的情境和场景。' +
      '第四个句子继续不断延伸这个话题，让整个文本的长度超过三百个字符。' +
      '第五个句子继续详细说明问题的严重性和紧迫性以及需要注意的要点。' +
      '第六个句子进一步深入阐述各种细节，深入全面地讨论每一个方面内容。' +
      '第七个句子详尽地总结前面所说的所有内容要点，并给出最终的结论。' +
      '第八个句子从不同角度重新审视整个讨论的核心观点和关键论述部分。' +
      '第九个句子补充了一些之前遗漏的重要细节和背景信息以及相关知识。' +
      '第十个句子作为最后的收尾，再次强调了全文的中心思想和核心主题。';
    expect(long.length).toBeGreaterThan(300);
    const result = splitSegments(long);
    expect(result.length).toBeGreaterThan(1);
    // Every segment should be within bounds
    for (const seg of result) {
      expect(seg.length).toBeLessThanOrEqual(350); // some tolerance for merge
    }
  });

  it('splits long English text on sentence boundaries', () => {
    const long = 'This is a very long sentence that goes on and on. ' +
      'Another sentence follows with more content to share. ' +
      'The third sentence continues the narrative further. ' +
      'A fourth sentence adds even more detail to the text. ' +
      'The fifth sentence talks about something completely different. ' +
      'Sentence six explores yet another facet of this topic. ' +
      'The final sentence wraps everything up nicely and concludes.';
    const result = splitSegments(long);
    expect(result.length).toBeGreaterThan(1);
  });

  it('explicit delimiters take priority over paragraph splits', () => {
    const text = 'Part A paragraph 1\n\nPart A paragraph 2\n\n---\n\nPart B';
    const result = splitSegments(text);
    expect(result.length).toBe(2);
    expect(result[0]).toContain('Part A paragraph 1');
    expect(result[0]).toContain('Part A paragraph 2');
    expect(result[1]).toBe('Part B');
  });

  it('handles text with only whitespace', () => {
    expect(splitSegments('   ')).toEqual(['']);
  });

  it('handles single newlines (not paragraph breaks)', () => {
    const text = 'Line one\nLine two\nLine three';
    expect(splitSegments(text)).toEqual(['Line one\nLine two\nLine three']);
  });
});

describe('computeSegmentDelays', () => {
  it('single mode returns all content merged, delay 0', () => {
    const segments = ['Part one', 'Part two', 'Part three'];
    const result = computeSegmentDelays(segments, 'single');
    expect(result).toHaveLength(1);
    expect(result[0].delay_ms).toBe(0);
    expect(result[0].content).toContain('Part one');
    expect(result[0].content).toContain('Part three');
  });

  it('minimal mode returns only first segment', () => {
    const segments = ['First', 'Second', 'Third'];
    const result = computeSegmentDelays(segments, 'minimal');
    expect(result).toHaveLength(1);
    expect(result[0].content).toBe('First');
    expect(result[0].delay_ms).toBe(0);
  });

  it('burst mode: first segment delay is 0, rest are positive and increasing', () => {
    const segments = ['A', 'B', 'C'];
    const result = computeSegmentDelays(segments, 'burst');
    expect(result).toHaveLength(3);
    expect(result[0].delay_ms).toBe(0);
    expect(result[1].delay_ms).toBeGreaterThan(0);
    expect(result[2].delay_ms).toBeGreaterThan(result[1].delay_ms);
  });

  it('fragmented mode: delays are longer than burst mode', () => {
    const segments = ['Hello', 'World'];
    // Run multiple times to avoid randomness flakiness
    let burstAvg = 0;
    let fragAvg = 0;
    const runs = 20;
    for (let i = 0; i < runs; i++) {
      const burst = computeSegmentDelays(segments, 'burst');
      const frag = computeSegmentDelays(segments, 'fragmented');
      burstAvg += burst[1].delay_ms;
      fragAvg += frag[1].delay_ms;
    }
    burstAvg /= runs;
    fragAvg /= runs;
    expect(fragAvg).toBeGreaterThan(burstAvg);
  });

  it('typing delay adds to cumulative delay', () => {
    // 100-char content with 15ms/char = +1500ms on top of base delay
    const longContent = 'x'.repeat(100);
    const segments = ['Start', longContent];
    const result = computeSegmentDelays(segments, 'fragmented', 15, 5000);
    // The delay should include the typing simulation
    expect(result[1].delay_ms).toBeGreaterThanOrEqual(1000 + 1500);
  });

  it('typing delay is capped at maxTypingMs', () => {
    const veryLong = 'x'.repeat(1000);
    const segments = ['Start', veryLong];
    const result = computeSegmentDelays(segments, 'fragmented', 15, 5000);
    // Max typing = 5000, max base = 3000 → total should be ≤ 8000
    expect(result[1].delay_ms).toBeLessThanOrEqual(8000);
  });
});
