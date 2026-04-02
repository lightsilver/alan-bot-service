import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';
import { DISPLAY_SEGMENT_SAMPLES } from './fixtures/display-segment-samples.js';

describe('parseDisplaySegments', () => {
  for (const sample of DISPLAY_SEGMENT_SAMPLES) {
    it(`parses corpus sample: ${sample.name}`, () => {
      expect(parseDisplaySegments(sample.input)).toEqual(sample.expected);
    });
  }

  it('preserves markdown images as image display segments', () => {
    expect(
      parseDisplaySegments('她把照片递给你 ![photo](https://example.com/a.png) “这是刚拍的。”')
    ).toEqual([
      { type: 'narration', content: '她把照片递给你' },
      { type: 'image', content: 'photo', url: 'https://example.com/a.png' },
      { type: 'dialogue', content: '这是刚拍的。' },
    ]);
  });

  it('does not leak delivery delimiters into display segments', () => {
    expect(parseDisplaySegments('等等！\n\n---\n\n我刚想到一件事')).toEqual([
      { type: 'dialogue', content: '等等！' },
      { type: 'dialogue', content: '我刚想到一件事' },
    ]);
  });

  it('falls back to a single dialogue segment for plain text', () => {
    expect(parseDisplaySegments('你好，今天过得怎么样？')).toEqual([
      { type: 'dialogue', content: '你好，今天过得怎么样？' },
    ]);
  });

  it('does not heuristically classify plain action text as narration without explicit source markers', () => {
    expect(parseDisplaySegments('他抬眼看了你一会儿，没急着开口。')).toEqual([
      { type: 'dialogue', content: '他抬眼看了你一会儿，没急着开口。' },
    ]);
  });

  it('treats plain text between two explicit narration markers as dialogue', () => {
    expect(
      parseDisplaySegments(
        '**她抬眼看你。** Hello again. **她把笔放下。**'
      )
    ).toEqual([
      { type: 'narration', content: '她抬眼看你。' },
      { type: 'dialogue', content: 'Hello again.' },
      { type: 'narration', content: '她把笔放下。' },
    ]);
  });

  it('returns an empty array for blank replies', () => {
    expect(parseDisplaySegments('')).toEqual([]);
    expect(parseDisplaySegments('   ')).toEqual([]);
  });
});
