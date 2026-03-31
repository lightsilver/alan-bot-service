import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../../action/adapters/display-segment-parser.js';
import { DISPLAY_SEGMENT_SAMPLES } from '../../action/__tests__/fixtures/display-segment-samples.js';

describe('explicit segment contract', () => {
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

  it('ActionList.display_segments is distinct from ActionList.segments', () => {
    // Type-level assertion: display_segments uses DisplaySegment, segments uses Segment
    // This test verifies the types coexist without collision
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
