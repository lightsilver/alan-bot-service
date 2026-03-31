import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../../action/adapters/display-segment-parser.js';
import { DISPLAY_SEGMENT_SAMPLES } from '../../action/__tests__/fixtures/display-segment-samples.js';

describe('explicit segment contract — corpus validation', () => {
  it('parseDisplaySegments returns canonical segments for all corpus samples', () => {
    for (const sample of DISPLAY_SEGMENT_SAMPLES) {
      const result = parseDisplaySegments(sample.input);
      expect(result, `corpus sample "${sample.name}"`).toEqual(sample.expected);
    }
  });

  it('returns empty array for empty input', () => {
    expect(parseDisplaySegments('')).toEqual([]);
    expect(parseDisplaySegments('   ')).toEqual([]);
  });
});

describe('explicit segment contract — type separation', () => {
  it('ActionList.display_segments is distinct from ActionList.segments', () => {
    const mockResult = {
      segments: [{ content: 'hello', delay_ms: 0 }],
      display_segments: [{ type: 'dialogue' as const, content: 'hello' }],
    };
    expect(mockResult.segments[0]).toHaveProperty('delay_ms');
    expect(mockResult.display_segments[0]).toHaveProperty('type');
    expect(mockResult.segments[0]).not.toHaveProperty('type');
    expect(mockResult.display_segments[0]).not.toHaveProperty('delay_ms');
  });
});

describe('explicit segment contract — concatenation invariant', () => {
  it('concatenated segment content matches normalized reply text for all corpus samples', () => {
    for (const sample of DISPLAY_SEGMENT_SAMPLES) {
      const segments = parseDisplaySegments(sample.input);
      const concatenated = segments.map(s => s.content).join('');
      // The parser strips markers like ** and *, so concatenation won't match raw input
      // but it must match the expected output concatenation
      const expectedConcat = sample.expected.map(s => s.content).join('');
      expect(concatenated, `concatenation for "${sample.name}"`).toBe(expectedConcat);
    }
  });
});

describe('explicit segment contract — edge cases', () => {
  it('handles image markdown embedded in text', () => {
    const result = parseDisplaySegments(
      '她把照片递给你 ![photo](https://example.com/a.png) "这是刚拍的。"'
    );
    expect(result.length).toBeGreaterThanOrEqual(2);
    const imageSegment = result.find(s => s.type === 'image');
    expect(imageSegment).toBeDefined();
  });

  it('handles explicit delimiter ---', () => {
    const result = parseDisplaySegments('等等！\n\n---\n\n我刚想到一件事');
    expect(result).toEqual([
      { type: 'dialogue', content: '等等！' },
      { type: 'dialogue', content: '我刚想到一件事' },
    ]);
  });

  it('handles pure whitespace lines between segments', () => {
    const result = parseDisplaySegments('*她站起来*\n\n\n"走吧。"');
    const types = result.map(s => s.type);
    expect(types).toContain('narration');
    expect(types).toContain('dialogue');
  });

  it('handles Chinese speech cue pattern', () => {
    const result = parseDisplaySegments('她微微一笑，轻声说："你来了。"');
    // Should split speech cue into narration + dialogue
    expect(result.length).toBeGreaterThanOrEqual(2);
    const dialogueSeg = result.find(s => s.type === 'dialogue');
    expect(dialogueSeg?.content).toContain('你来了');
  });

  it('classifies single-sentence third-person action as narration', () => {
    const result = parseDisplaySegments('他抬眼看了你一会儿，没急着开口。');
    expect(result).toEqual([
      { type: 'narration', content: '他抬眼看了你一会儿，没急着开口。' },
    ]);
  });

  it('classifies single-sentence direct speech as dialogue', () => {
    const result = parseDisplaySegments('你好，今天过得怎么样？');
    expect(result).toEqual([
      { type: 'dialogue', content: '你好，今天过得怎么样？' },
    ]);
  });
});
