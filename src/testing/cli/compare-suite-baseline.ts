#!/usr/bin/env node --import tsx
import fs from 'node:fs';
import path from 'node:path';
import type { CompanionDeltaThresholds, PrimaryCompanionMetrics } from '../companion-summary.js';
import {
  type GateMode,
  decideGateExitCodeByMode,
} from '../gate-exit-policy.js';
import type { SecondaryMetrics } from '../secondary-metrics.js';
import {
  compareSuiteSummaryAgainstBaseline,
  resolveSuiteRegressionThresholds,
  type SuiteRegressionOverrides,
} from '../suite-baseline.js';
import type { SuiteSummary } from '../suite-eval.js';
import {
  loadThresholdProfile,
} from '../threshold-profile.js';

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) continue;
    args[key] = next;
    i += 1;
  }
  return args;
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function usageAndExit(): never {
  console.error(
    'Usage: node --import tsx src/testing/cli/compare-suite-baseline.ts '
      + '--baseline <suite.summary.json|suite_dir> '
      + '--candidate <suite.summary.json|suite_dir> '
      + '[--threshold-profile <profile.json>] '
      + '[--gate-mode core|strict] '
      + '[--primary-overall-threshold <n>] '
      + '[--secondary-overall-threshold <n>] '
      + '[--full-overall-threshold <n>] '
      + '[--output <dir>] '
      + '[--exit-on-regression]',
  );
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv);
  const exitOnRegression = hasFlag(process.argv, '--exit-on-regression');
  const gateMode = parseGateMode(args['gate-mode']);
  const baselinePath = args.baseline;
  const candidatePath = args.candidate;
  if (!baselinePath || !candidatePath) {
    usageAndExit();
  }

  const baselineSummary = loadSuiteSummary(baselinePath);
  const candidateSummary = loadSuiteSummary(candidatePath);

  const thresholdProfilePath = args['threshold-profile']
    ? path.resolve(args['threshold-profile'])
    : undefined;
  const profile = thresholdProfilePath
    ? loadThresholdProfile(thresholdProfilePath)
    : undefined;

  const overrides = buildThresholdOverrides(profile, args);

  const comparison = compareSuiteSummaryAgainstBaseline(
    baselineSummary,
    candidateSummary,
    {
      gateMode,
      thresholds: overrides,
    },
  );

  const outputRoot = path.resolve(args.output ?? 'test-reports');
  const compareId = buildCompareId(new Date().toISOString());
  const outDir = path.join(outputRoot, compareId);
  fs.mkdirSync(outDir, { recursive: true });

  const files = {
    comparison: writeJson(outDir, 'suite.compare.json', comparison),
    markdown: writeMarkdown(outDir, comparison),
  };

  console.log('Suite baseline comparison complete.');
  console.log(`- gate_mode: ${comparison.gate_mode}`);
  console.log(`- gate_pass: ${comparison.gate_pass}`);
  console.log(`- pass: ${comparison.pass}`);
  console.log(`- regressions: ${comparison.regression_axes.length}`);
  if (comparison.regression_axes.length > 0) {
    console.log(`- regression_axes: ${comparison.regression_axes.join(', ')}`);
  }
  console.log(`Artifacts: ${outDir}`);

  if (exitOnRegression) {
    if (comparison.regression_axes.length > 0) {
      console.log('Regression gate failed (comparison regressions detected).');
      process.exit(21);
    }
    const decision = decideGateExitCodeByMode(gateMode, {
      primaryPass: comparison.candidate_overall.primary_pass_all,
      secondaryPass: comparison.candidate_overall.secondary_pass_all,
      fullPass: comparison.candidate_overall.full_pass_all,
    });
    if (decision.code !== 0) {
      console.log(
        `Candidate gate failed under mode=${gateMode}: code=${decision.code} reason=${decision.reason}`,
      );
      process.exit(decision.code);
    }
  }

  void files;
}

function toPrimaryFromProfile(
  profile: { felt_understood?: number; continue_chat_intent?: number; character_distinctiveness?: number } | undefined,
): Partial<PrimaryCompanionMetrics> {
  if (!profile) return {};
  return {
    felt_understood: profile.felt_understood,
    continue_chat_intent: profile.continue_chat_intent,
    character_distinctiveness: profile.character_distinctiveness,
  };
}

function toSecondaryFromProfile(
  profile: {
    memory_continuity_correctness?: number;
    proactive_timing_naturalness?: number;
    suppress_hesitate_realism?: number;
  } | undefined,
): Partial<SecondaryMetrics> {
  if (!profile) return {};
  return {
    memory_continuity_correctness: profile.memory_continuity_correctness,
    proactive_timing_naturalness: profile.proactive_timing_naturalness,
    suppress_hesitate_realism: profile.suppress_hesitate_realism,
  };
}

function toFullFromProfile(
  profile: Partial<CompanionDeltaThresholds> | undefined,
): Partial<CompanionDeltaThresholds> {
  if (!profile) return {};
  return profile;
}

function buildThresholdOverrides(
  profile: {
    primary?: Partial<PrimaryCompanionMetrics>;
    secondary?: Partial<SecondaryMetrics>;
    companion?: Partial<CompanionDeltaThresholds>;
  } | undefined,
  args: Record<string, string>,
): SuiteRegressionOverrides {
  const primary: Partial<PrimaryCompanionMetrics> = {
    ...toPrimaryFromProfile(profile?.primary),
  };
  setIfDefined(primary, 'primary_overall', parseOptionalFloat(args['primary-overall-threshold']));

  const secondary: Partial<SecondaryMetrics> = {
    ...toSecondaryFromProfile(profile?.secondary),
  };
  setIfDefined(
    secondary,
    'secondary_overall',
    parseOptionalFloat(args['secondary-overall-threshold']),
  );

  const full: Partial<CompanionDeltaThresholds & { overall: number }> = {
    ...toFullFromProfile(profile?.companion),
  };
  setIfDefined(full, 'overall', parseOptionalFloat(args['full-overall-threshold']));

  return {
    primary,
    secondary,
    full,
  };
}

function loadSuiteSummary(inputPath: string): SuiteSummary {
  const resolved = path.resolve(inputPath);
  const stat = fs.existsSync(resolved) ? fs.statSync(resolved) : null;
  if (!stat) {
    throw new Error(`Path not found: ${resolved}`);
  }

  const summaryPath = stat.isDirectory()
    ? path.join(resolved, 'suite.summary.json')
    : resolved;
  if (!fs.existsSync(summaryPath)) {
    throw new Error(`Suite summary not found: ${summaryPath}`);
  }

  const parsed = JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as SuiteSummary;
  validateSuiteSummary(parsed, summaryPath);
  return parsed;
}

function validateSuiteSummary(summary: SuiteSummary, sourcePath: string): void {
  if (!summary || typeof summary !== 'object') {
    throw new Error(`Invalid suite summary object: ${sourcePath}`);
  }
  if (!summary.overall || typeof summary.overall !== 'object') {
    throw new Error(`Invalid suite summary.overall: ${sourcePath}`);
  }
  if (!summary.mean_delta_alan_minus_st || typeof summary.mean_delta_alan_minus_st !== 'object') {
    throw new Error(`Invalid suite summary.mean_delta_alan_minus_st: ${sourcePath}`);
  }
}

function writeJson(outDir: string, filename: string, value: unknown): string {
  const out = path.join(outDir, filename);
  fs.writeFileSync(out, JSON.stringify(value, null, 2), 'utf-8');
  return out;
}

function writeMarkdown(
  outDir: string,
  comparison: ReturnType<typeof compareSuiteSummaryAgainstBaseline>,
): string {
  const lines = [
    '# Suite Baseline Comparison',
    '',
    `- gate_mode: ${comparison.gate_mode}`,
    `- gate_pass: ${comparison.gate_pass}`,
    `- pass: ${comparison.pass}`,
    `- regressions: ${comparison.regression_axes.length}`,
    `- regression_axes: ${comparison.regression_axes.join(', ') || '(none)'}`,
    '',
    '## Candidate Overall',
    '',
    `- core_pass_all: ${comparison.candidate_overall.core_pass_all}`,
    `- strict_pass_all: ${comparison.candidate_overall.strict_pass_all}`,
    '',
    '## Mean Delta Improvement (Candidate - Baseline)',
    '',
    `- primary.primary_overall: ${comparison.delta_candidate_minus_baseline.primary.primary_overall}`,
    `- secondary.secondary_overall: ${comparison.delta_candidate_minus_baseline.secondary.secondary_overall}`,
    `- full.overall: ${comparison.delta_candidate_minus_baseline.full.overall}`,
    '',
  ];
  const out = path.join(outDir, 'suite.compare.md');
  fs.writeFileSync(out, lines.join('\n'), 'utf-8');
  return out;
}

function parseGateMode(raw: string | undefined): GateMode {
  if (!raw) return 'core';
  if (raw === 'core' || raw === 'strict') return raw;
  throw new Error(`Unsupported --gate-mode: ${raw}`);
}

function parseOptionalFloat(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

function buildCompareId(nowIso: string): string {
  const ts = nowIso.replace(/[:.]/g, '-');
  return `suite-compare-${ts}`;
}

function setIfDefined<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): void {
  if (value === undefined) return;
  target[key] = value;
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
