import { describe, expect, it } from 'vitest';
import {
  compareSuiteSummaryAgainstBaseline,
  DEFAULT_SUITE_REGRESSION_THRESHOLDS,
  resolveSuiteRegressionThresholds,
} from '../suite-baseline.js';

describe('suite baseline comparison', () => {
  it('does not report regression when baseline equals candidate with default thresholds', () => {
    const baseline = makeSummary({
      corePass: true,
      strictPass: true,
      primaryOverall: 0.12,
      secondaryOverall: 0.08,
      fullOverall: 0.09,
    });
    const candidate = makeSummary({
      corePass: true,
      strictPass: true,
      primaryOverall: 0.12,
      secondaryOverall: 0.08,
      fullOverall: 0.09,
    });

    const compared = compareSuiteSummaryAgainstBaseline(baseline, candidate, {
      gateMode: 'strict',
    });
    expect(compared.gate_pass).toBe(true);
    expect(compared.pass).toBe(true);
    expect(compared.regression_axes).toHaveLength(0);
  });

  it('passes when candidate improves and strict gate passes', () => {
    const baseline = makeSummary({
      corePass: true,
      strictPass: true,
      primaryOverall: 0.1,
      secondaryOverall: 0.05,
      fullOverall: 0.08,
    });
    const candidate = makeSummary({
      corePass: true,
      strictPass: true,
      primaryOverall: 0.3,
      secondaryOverall: 0.2,
      fullOverall: 0.25,
    });

    const compared = compareSuiteSummaryAgainstBaseline(baseline, candidate, {
      gateMode: 'strict',
      thresholds: {
        full: {
          perceived_understanding: 0,
          reengagement_intent: 0,
          relational_continuity: 0,
          character_distinctiveness: 0,
          non_intrusive_proactivity: -0.1,
          overall: 0,
        },
      },
    });

    expect(compared.gate_pass).toBe(true);
    expect(compared.pass).toBe(true);
    expect(compared.regressions).toHaveLength(0);
    expect(compared.delta_candidate_minus_baseline.primary.primary_overall).toBe(0.2);
  });

  it('fails on strict mode when full gate fails and detects regressions', () => {
    const baseline = makeSummary({
      corePass: true,
      strictPass: true,
      primaryOverall: 0.2,
      secondaryOverall: 0.1,
      fullOverall: 0.15,
    });
    const candidate = makeSummary({
      corePass: true,
      strictPass: false,
      primaryOverall: 0.18,
      secondaryOverall: 0.1,
      fullOverall: 0.05,
    });

    const compared = compareSuiteSummaryAgainstBaseline(baseline, candidate, {
      gateMode: 'strict',
      thresholds: {
        primary: {
          primary_overall: 0,
        },
        full: {
          overall: 0,
        },
      },
    });

    expect(compared.gate_pass).toBe(false);
    expect(compared.pass).toBe(false);
    expect(compared.regression_axes).toContain('primary.primary_overall');
    expect(compared.regression_axes).toContain('full.overall');
  });

  it('resolves defaults and does not overwrite with undefined', () => {
    const resolved = resolveSuiteRegressionThresholds({
      primary: {
        primary_overall: undefined,
      },
      full: {
        overall: undefined,
      },
    });
    expect(resolved.primary.primary_overall).toBe(
      DEFAULT_SUITE_REGRESSION_THRESHOLDS.primary.primary_overall,
    );
    expect(resolved.full.overall).toBe(
      DEFAULT_SUITE_REGRESSION_THRESHOLDS.full.overall,
    );
  });
});

function makeSummary(input: {
  corePass: boolean;
  strictPass: boolean;
  primaryOverall: number;
  secondaryOverall: number;
  fullOverall: number;
}) {
  return {
    scenario_count: 3,
    card_count: 10,
    overall: {
      primary_pass_all: true,
      secondary_pass_all: true,
      full_pass_all: input.strictPass,
      core_pass_all: input.corePass,
      strict_pass_all: input.strictPass,
    },
    failed_scenarios: {
      primary: [],
      secondary: [],
      full: input.strictPass ? [] : ['scenario_x'],
    },
    mean_delta_alan_minus_st: {
      primary: {
        felt_understood: input.primaryOverall,
        continue_chat_intent: input.primaryOverall,
        character_distinctiveness: input.primaryOverall,
        primary_overall: input.primaryOverall,
      },
      secondary: {
        memory_continuity_correctness: input.secondaryOverall,
        proactive_timing_naturalness: input.secondaryOverall,
        suppress_hesitate_realism: input.secondaryOverall,
        secondary_overall: input.secondaryOverall,
      },
      full: {
        perceived_understanding: input.fullOverall,
        reengagement_intent: input.fullOverall,
        relational_continuity: input.fullOverall,
        character_distinctiveness: input.fullOverall,
        non_intrusive_proactivity: input.fullOverall,
        overall: input.fullOverall,
      },
    },
  };
}
