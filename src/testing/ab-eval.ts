import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AlanClientConfig } from './alan-client.js';
import {
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
  DEFAULT_PRIMARY_DELTA_THRESHOLDS,
  compareCompanionSummaries,
  comparePrimaryCompanionMetrics,
  passesPrimaryGate,
  summarizeCompanionVerdicts,
  type CompanionDeltaThresholds,
  type CompanionSummary,
  type CompanionSummaryComparison,
  type PrimaryCompanionComparison,
  type PrimaryMetricThresholds,
} from './companion-summary.js';
import type { CompanionJudgeConfig } from './companion-judge.js';
import { runCompanionEvaluation, runTests } from './test-runner.js';
import type { STClientConfig } from './st-client.js';
import type { CompanionVerdict, TestPlan, TestResult } from './types.js';
import {
  DEFAULT_SECONDARY_DELTA_THRESHOLDS,
  compareSecondaryMetrics,
  passesSecondaryGate,
  summarizeSecondaryMetrics,
  type SecondaryMetricThresholds,
  type SecondaryMetrics,
  type SecondaryMetricsComparison,
} from './secondary-metrics.js';

export interface ReproManifest {
  schema_version: 'alan.eval-harness.ab.v1';
  run_id: string;
  generated_at: string;
  host: {
    platform: string;
    node_version: string;
    hostname: string;
  };
  git: {
    branch: string;
    commit: string;
  };
  inputs: {
    plan_path: string | null;
    plan_sha256: string;
    parallel: number;
    timeout_ms: number;
    alan_base_url: string;
    st_base_url: string;
    st_mode: string;
    judge_base_url: string;
    judge_model: string | null;
    primary_thresholds: PrimaryMetricThresholds;
    companion_thresholds: CompanionDeltaThresholds;
    secondary_thresholds: SecondaryMetricThresholds;
  };
}

export interface SystemRunArtifacts {
  target: 'alan' | 'st';
  results: TestResult[];
  companion_verdicts: CompanionVerdict[];
  companion_summary: CompanionSummary;
  secondary_metrics: SecondaryMetrics;
}

export interface AlanSTComparisonBundle {
  run_id: string;
  run_dir: string;
  manifest: ReproManifest;
  alan: SystemRunArtifacts;
  st: SystemRunArtifacts;
  comparison: {
    primary: PrimaryCompanionComparison;
    primary_pass: boolean;
    primary_failed_axes: Array<keyof PrimaryMetricThresholds>;
    full: CompanionSummaryComparison;
    secondary: SecondaryMetricsComparison;
    secondary_pass: boolean;
    secondary_failed_axes: Array<keyof SecondaryMetricThresholds>;
  };
  files: Record<string, string>;
}

export interface AlanSTComparisonConfig {
  plan: TestPlan;
  planPath?: string;
  outputRoot: string;
  alanConfig: AlanClientConfig;
  stConfig: STClientConfig;
  judgeConfig: CompanionJudgeConfig;
  parallel?: number;
  timeoutMs?: number;
  primaryThresholds?: PrimaryMetricThresholds;
  thresholds?: CompanionDeltaThresholds;
  secondaryThresholds?: SecondaryMetricThresholds;
}

export async function runAlanSTComparison(
  config: AlanSTComparisonConfig,
): Promise<AlanSTComparisonBundle> {
  const now = new Date().toISOString();
  const parallel = config.parallel ?? config.plan.config.parallel ?? 1;
  const timeoutMs = config.timeoutMs ?? config.plan.config.timeout_ms ?? 60_000;
  const primaryThresholds =
    config.primaryThresholds ?? DEFAULT_PRIMARY_DELTA_THRESHOLDS;
  const companionThresholds =
    config.thresholds ?? DEFAULT_COMPANION_DELTA_THRESHOLDS;
  const secondaryThresholds =
    config.secondaryThresholds ?? DEFAULT_SECONDARY_DELTA_THRESHOLDS;
  const planJson = JSON.stringify(config.plan, null, 2);
  const planSha256 = sha256(planJson);
  const runId = buildRunId(now, planSha256);
  const runDir = path.resolve(config.outputRoot, runId);
  fs.mkdirSync(runDir, { recursive: true });

  const manifest: ReproManifest = {
    schema_version: 'alan.eval-harness.ab.v1',
    run_id: runId,
    generated_at: now,
    host: {
      platform: process.platform,
      node_version: process.version,
      hostname: os.hostname(),
    },
    git: getGitInfo(process.cwd()),
    inputs: {
      plan_path: config.planPath ?? null,
      plan_sha256: planSha256,
      parallel,
      timeout_ms: timeoutMs,
      alan_base_url: config.alanConfig.baseUrl,
      st_base_url: config.stConfig.baseUrl,
      st_mode: config.stConfig.mode ?? 'st-chat',
      judge_base_url: config.judgeConfig.llmBaseUrl,
      judge_model: config.judgeConfig.llmModel ?? null,
      primary_thresholds: primaryThresholds,
      companion_thresholds: companionThresholds,
      secondary_thresholds: secondaryThresholds,
    },
  };

  const alanResults = await runTests(config.plan, {
    target: 'alan',
    alanConfig: config.alanConfig,
    parallel,
    timeout_ms: timeoutMs,
  });
  const stResults = await runTests(config.plan, {
    target: 'st',
    stConfig: config.stConfig,
    parallel,
    timeout_ms: timeoutMs,
  });

  const alanVerdicts = await runCompanionEvaluation(config.plan, alanResults, {
    judge: config.judgeConfig,
  });
  const stVerdicts = await runCompanionEvaluation(config.plan, stResults, {
    judge: config.judgeConfig,
  });

  const alanSummary = summarizeCompanionVerdicts(alanVerdicts);
  const stSummary = summarizeCompanionVerdicts(stVerdicts);
  const alanSecondary = summarizeSecondaryMetrics(alanResults);
  const stSecondary = summarizeSecondaryMetrics(stResults);

  const primaryComparison = comparePrimaryCompanionMetrics(alanSummary, stSummary);
  const fullComparison = compareCompanionSummaries(
    stSummary,
    alanSummary,
    companionThresholds,
  );
  const secondaryComparison = compareSecondaryMetrics(alanSecondary, stSecondary);
  const secondaryGate = passesSecondaryGate(
    secondaryComparison,
    secondaryThresholds,
  );
  const primaryGate = passesPrimaryGate(primaryComparison, primaryThresholds);
  const primaryPass = primaryGate.pass;

  const outputFiles = writeBundleFiles(runDir, {
    manifest,
    plan: config.plan,
    alanResults,
    stResults,
    alanVerdicts,
    stVerdicts,
    alanSummary,
    stSummary,
    alanSecondary,
    stSecondary,
    primaryComparison,
    fullComparison,
    secondaryComparison,
    secondaryPass: secondaryGate.pass,
    secondaryFailedAxes: secondaryGate.failed_axes,
    primaryFailedAxes: primaryGate.failed_axes,
    primaryPass,
  });

  return {
    run_id: runId,
    run_dir: runDir,
    manifest,
    alan: {
      target: 'alan',
      results: alanResults,
      companion_verdicts: alanVerdicts,
      companion_summary: alanSummary,
      secondary_metrics: alanSecondary,
    },
    st: {
      target: 'st',
      results: stResults,
      companion_verdicts: stVerdicts,
      companion_summary: stSummary,
      secondary_metrics: stSecondary,
    },
    comparison: {
      primary: primaryComparison,
      primary_pass: primaryPass,
      primary_failed_axes: primaryGate.failed_axes,
      full: fullComparison,
      secondary: secondaryComparison,
      secondary_pass: secondaryGate.pass,
      secondary_failed_axes: secondaryGate.failed_axes,
    },
    files: outputFiles,
  };
}

function writeBundleFiles(
  runDir: string,
  data: {
    manifest: ReproManifest;
    plan: TestPlan;
    alanResults: TestResult[];
    stResults: TestResult[];
    alanVerdicts: CompanionVerdict[];
    stVerdicts: CompanionVerdict[];
    alanSummary: CompanionSummary;
    stSummary: CompanionSummary;
    alanSecondary: SecondaryMetrics;
    stSecondary: SecondaryMetrics;
    primaryComparison: PrimaryCompanionComparison;
    fullComparison: CompanionSummaryComparison;
    secondaryComparison: SecondaryMetricsComparison;
    secondaryPass: boolean;
    secondaryFailedAxes: Array<keyof SecondaryMetricThresholds>;
    primaryFailedAxes: Array<keyof PrimaryMetricThresholds>;
    primaryPass: boolean;
  },
): Record<string, string> {
  const files: Record<string, string> = {};
  files.manifest = writeJson(runDir, 'manifest.json', data.manifest);
  files.plan_snapshot = writeJson(runDir, 'plan.snapshot.json', data.plan);
  files.alan_results = writeJson(runDir, 'alan.results.json', data.alanResults);
  files.st_results = writeJson(runDir, 'st.results.json', data.stResults);
  files.alan_companion_verdicts = writeJson(
    runDir,
    'alan.companion.verdicts.json',
    data.alanVerdicts,
  );
  files.st_companion_verdicts = writeJson(
    runDir,
    'st.companion.verdicts.json',
    data.stVerdicts,
  );
  files.alan_companion_summary = writeJson(
    runDir,
    'alan.companion.summary.json',
    data.alanSummary,
  );
  files.st_companion_summary = writeJson(
    runDir,
    'st.companion.summary.json',
    data.stSummary,
  );
  files.alan_secondary_metrics = writeJson(
    runDir,
    'alan.secondary.metrics.json',
    data.alanSecondary,
  );
  files.st_secondary_metrics = writeJson(
    runDir,
    'st.secondary.metrics.json',
    data.stSecondary,
  );
  files.comparison = writeJson(runDir, 'comparison.json', {
    primary: data.primaryComparison,
    primary_pass: data.primaryPass,
    primary_failed_axes: data.primaryFailedAxes,
    full: data.fullComparison,
    secondary: data.secondaryComparison,
    secondary_pass: data.secondaryPass,
    secondary_failed_axes: data.secondaryFailedAxes,
  });
  files.summary_markdown = writeMarkdown(runDir, {
    runId: data.manifest.run_id,
    primaryComparison: data.primaryComparison,
    primaryPass: data.primaryPass,
    primaryFailedAxes: data.primaryFailedAxes,
    fullComparison: data.fullComparison,
    secondaryComparison: data.secondaryComparison,
    secondaryPass: data.secondaryPass,
    secondaryFailedAxes: data.secondaryFailedAxes,
  });
  return files;
}

function writeJson(runDir: string, filename: string, obj: unknown): string {
  const out = path.join(runDir, filename);
  fs.writeFileSync(out, JSON.stringify(obj, null, 2), 'utf-8');
  return out;
}

function writeMarkdown(
  runDir: string,
  data: {
    runId: string;
    primaryComparison: PrimaryCompanionComparison;
    primaryPass: boolean;
    primaryFailedAxes: Array<keyof PrimaryMetricThresholds>;
    fullComparison: CompanionSummaryComparison;
    secondaryComparison: SecondaryMetricsComparison;
    secondaryPass: boolean;
    secondaryFailedAxes: Array<keyof SecondaryMetricThresholds>;
  },
): string {
  const s = data.secondaryComparison.delta_alan_minus_st;
  const md = [
    `# Alan/ST API-first Comparison ${data.runId}`,
    '',
    '## Primary Companion Metrics',
    '',
    `- felt_understood (Alan-ST): ${data.primaryComparison.delta_alan_minus_st.felt_understood}`,
    `- continue_chat_intent (Alan-ST): ${data.primaryComparison.delta_alan_minus_st.continue_chat_intent}`,
    `- character_distinctiveness (Alan-ST): ${data.primaryComparison.delta_alan_minus_st.character_distinctiveness}`,
    `- primary_overall (Alan-ST): ${data.primaryComparison.delta_alan_minus_st.primary_overall}`,
    `- primary_pass: ${data.primaryPass}`,
    `- primary_failed_axes: ${data.primaryFailedAxes.join(', ') || '(none)'}`,
    '',
    '## Full Companion Gate',
    '',
    `- pass: ${data.fullComparison.pass}`,
    `- failed_axes: ${data.fullComparison.failed_axes.join(', ') || '(none)'}`,
    '',
    '## Secondary Metrics Gate (Objective Heuristics)',
    '',
    `- memory_continuity_correctness (Alan-ST): ${s.memory_continuity_correctness}`,
    `- proactive_timing_naturalness (Alan-ST): ${s.proactive_timing_naturalness}`,
    `- suppress_hesitate_realism (Alan-ST): ${s.suppress_hesitate_realism}`,
    `- secondary_overall (Alan-ST): ${s.secondary_overall}`,
    `- secondary_pass: ${data.secondaryPass}`,
    `- secondary_failed_axes: ${data.secondaryFailedAxes.join(', ') || '(none)'}`,
    '',
  ].join('\n');

  const out = path.join(runDir, 'summary.md');
  fs.writeFileSync(out, md, 'utf-8');
  return out;
}

function buildRunId(nowIso: string, planSha256: string): string {
  const ts = nowIso.replace(/[:.]/g, '-');
  return `ab-${ts}-${planSha256.slice(0, 8)}`;
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function getGitInfo(cwd: string): { branch: string; commit: string } {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd,
      encoding: 'utf-8',
    }).trim();
    const commit = execSync('git rev-parse HEAD', {
      cwd,
      encoding: 'utf-8',
    }).trim();
    return { branch, commit };
  } catch {
    return { branch: 'unknown', commit: 'unknown' };
  }
}
