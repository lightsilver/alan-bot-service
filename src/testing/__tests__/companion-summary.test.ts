import { describe, expect, it } from 'vitest';
import {
  compareCompanionSummaries,
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
} from '../companion-summary.js';

describe('compareCompanionSummaries', () => {
  it('passes when candidate satisfies all v1 deltas', () => {
    const baseline = {
      sample_count: 20,
      perceived_understanding: 3.1,
      reengagement_intent: 3.2,
      relational_continuity: 2.9,
      character_distinctiveness: 3.4,
      non_intrusive_proactivity: 4.1,
      overall: 3.3,
    };

    const candidate = {
      sample_count: 20,
      perceived_understanding: 3.7,
      reengagement_intent: 3.7,
      relational_continuity: 3.5,
      character_distinctiveness: 3.8,
      non_intrusive_proactivity: 4.0,
      overall: 3.7,
    };

    const compared = compareCompanionSummaries(baseline, candidate);
    expect(compared.pass).toBe(true);
    expect(compared.failed_axes).toHaveLength(0);
    expect(compared.deltas.perceived_understanding).toBeCloseTo(0.6, 5);
    expect(compared.thresholds).toEqual(DEFAULT_COMPANION_DELTA_THRESHOLDS);
  });

  it('fails when candidate drops too much on non-intrusive proactivity', () => {
    const baseline = {
      sample_count: 12,
      perceived_understanding: 3.6,
      reengagement_intent: 3.5,
      relational_continuity: 3.4,
      character_distinctiveness: 3.2,
      non_intrusive_proactivity: 4.2,
      overall: 3.5,
    };
    const candidate = {
      sample_count: 12,
      perceived_understanding: 4.2,
      reengagement_intent: 4.0,
      relational_continuity: 3.9,
      character_distinctiveness: 3.7,
      non_intrusive_proactivity: 4.0 - 0.3,
      overall: 3.8,
    };

    const compared = compareCompanionSummaries(baseline, candidate);
    expect(compared.pass).toBe(false);
    expect(compared.failed_axes).toContain('non_intrusive_proactivity');
  });
});
