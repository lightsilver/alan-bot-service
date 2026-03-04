import { describe, expect, it } from 'vitest';
import {
  comparePrimaryCompanionMetrics,
  compareCompanionSummaries,
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
  passesPrimaryGate,
  summarizeCompanionVerdicts,
  toPrimaryCompanionMetrics,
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

  it('summarizes verdict list into aggregate metrics', () => {
    const summary = summarizeCompanionVerdicts([
      {
        case_index: 0,
        card_name: 'A',
        scores: {
          perceived_understanding: 4,
          reengagement_intent: 5,
          relational_continuity: 4,
          character_distinctiveness: 3,
          non_intrusive_proactivity: 5,
        },
        overall: 4.2,
        notes: '',
      },
      {
        case_index: 1,
        card_name: 'B',
        scores: {
          perceived_understanding: 2,
          reengagement_intent: 3,
          relational_continuity: 4,
          character_distinctiveness: 5,
          non_intrusive_proactivity: 3,
        },
        overall: 3.4,
        notes: '',
      },
    ]);

    expect(summary.sample_count).toBe(2);
    expect(summary.perceived_understanding).toBe(3);
    expect(summary.character_distinctiveness).toBe(4);
    expect(summary.overall).toBe(3.8);
  });

  it('compares primary companion metrics for Alan vs ST', () => {
    const alan = {
      sample_count: 20,
      perceived_understanding: 3.8,
      reengagement_intent: 3.7,
      relational_continuity: 3.1,
      character_distinctiveness: 3.5,
      non_intrusive_proactivity: 4.0,
      overall: 3.7,
    };
    const st = {
      sample_count: 20,
      perceived_understanding: 3.2,
      reengagement_intent: 3.4,
      relational_continuity: 3.0,
      character_distinctiveness: 3.1,
      non_intrusive_proactivity: 4.2,
      overall: 3.5,
    };

    const alanPrimary = toPrimaryCompanionMetrics(alan);
    expect(alanPrimary.primary_overall).toBeCloseTo(3.67, 2);

    const compared = comparePrimaryCompanionMetrics(alan, st);
    expect(compared.delta_alan_minus_st.felt_understood).toBe(0.6);
    expect(compared.delta_alan_minus_st.continue_chat_intent).toBe(0.3);
    expect(compared.delta_alan_minus_st.character_distinctiveness).toBe(0.4);
  });

  it('returns failed primary axes when thresholds are not met', () => {
    const alan = {
      sample_count: 5,
      perceived_understanding: 4.0,
      reengagement_intent: 3.9,
      relational_continuity: 3.6,
      character_distinctiveness: 3.8,
      non_intrusive_proactivity: 4.0,
      overall: 3.9,
    };
    const st = {
      sample_count: 5,
      perceived_understanding: 3.8,
      reengagement_intent: 3.8,
      relational_continuity: 3.4,
      character_distinctiveness: 3.7,
      non_intrusive_proactivity: 4.0,
      overall: 3.7,
    };
    const compared = comparePrimaryCompanionMetrics(alan, st);
    const gate = passesPrimaryGate(compared, {
      felt_understood: 0.3,
      continue_chat_intent: 0.3,
      character_distinctiveness: 0.2,
    });
    expect(gate.pass).toBe(false);
    expect(gate.failed_axes).toEqual([
      'felt_understood',
      'continue_chat_intent',
      'character_distinctiveness',
    ]);
  });
});
