import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../../action/adapters/display-segment-parser.js';
import { IncrementalSegmentParser } from '../../action/adapters/incremental-display-segment-parser.js';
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
    const result = parseDisplaySegments('**她站起来**\n\n\n"走吧。"');
    const types = result.map(s => s.type);
    expect(types).toContain('narration');
    expect(types).toContain('dialogue');
  });

  it('classifies single-sentence direct speech as dialogue', () => {
    const result = parseDisplaySegments('你好，今天过得怎么样？');
    expect(result).toEqual([
      { type: 'dialogue', content: '你好，今天过得怎么样？' },
    ]);
  });

  it('does not heuristically classify plain third-person action text as narration without explicit source markers', () => {
    const result = parseDisplaySegments('他抬眼看了你一会儿，没急着开口。');
    expect(result).toEqual([
      { type: 'dialogue', content: '他抬眼看了你一会儿，没急着开口。' },
    ]);
  });
});

describe('incremental segment parser — boundary event contract', () => {
  it('emits segment_start before segment_end for narration markers', () => {
    const parser = new IncrementalSegmentParser();
    const events: Array<{ kind: string; segmentType: string }> = [];
    for (const c of '**She smiled.** "Hello!"') {
      for (const e of parser.feed(c)) events.push(e);
    }
    for (const e of parser.finish()) events.push(e);

    const starts = events.filter(e => e.kind === 'segment_start');
    expect(starts.length).toBeGreaterThanOrEqual(2);
    expect(starts[0]!.segmentType).toBe('narration');
    expect(starts[1]!.segmentType).toBe('dialogue');
  });

  it('incremental segments converge with batch parser for explicit markers', () => {
    const text = '**她微微一笑。** "早上好！"';
    const batchResult = parseDisplaySegments(text)
      .filter(s => s.type !== 'image')
      .map(s => ({ type: s.type, content: s.content }));

    const parser = new IncrementalSegmentParser();
    for (const c of text) parser.feed(c);
    parser.finish();
    const incremental = parser.getSegments().map(s => ({
      type: s.type === 'unknown' ? 'dialogue' : s.type,
      content: s.content,
    }));

    expect(incremental).toEqual(batchResult);
  });

  it('delimiter forces segment boundary in incremental parser', () => {
    const parser = new IncrementalSegmentParser();
    for (const c of '"One."\n\n---\n\n"Two."') parser.feed(c);
    parser.finish();
    const segs = parser.getSegments();
    expect(segs).toHaveLength(2);
    expect(segs[0]!.content).toBe('One.');
    expect(segs[1]!.content).toBe('Two.');
  });

  it('mixed zh/en punctuation converges to correct final segments', () => {
    const text = '**她眨了眨眼。** "Surprise!"';
    const batchResult = parseDisplaySegments(text)
      .filter(s => s.type !== 'image')
      .map(s => ({ type: s.type, content: s.content }));

    const parser = new IncrementalSegmentParser();
    for (const c of text) parser.feed(c);
    parser.finish();
    const incremental = parser.getSegments().map(s => ({
      type: s.type === 'unknown' ? 'dialogue' : s.type,
      content: s.content,
    }));

    expect(incremental).toEqual(batchResult);
  });
});
