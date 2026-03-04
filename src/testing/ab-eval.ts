import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AlanClientConfig } from './alan-client.js';
import {
  compareCompanionSummaries,
  comparePrimaryCompanionMetrics,
  summarizeCompanionVerdicts,
  type CompanionDeltaThresholds,
  type CompanionSummary,
  type CompanionSummaryComparison,
  type PrimaryCompanionComparison,
} from './companion-summary.js';
import type { CompanionJudgeConfig } from './companion-judge.js';
import { runCompanionEvaluation, runTests } from './test-runner.js';
import type { STClientConfig } from './st-client.js';
import type { CompanionVerdict, TestPlan, TestResult } from './types.js';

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
  };
}

export interface SystemRunArtifacts {
  target: 'alan' | 'st';
  results: TestResult[];
  companion_verdicts: CompanionVerdict[];
  companion_summary: CompanionSummary;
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
    full: CompanionSummaryComparison;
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
  thresholds?: CompanionDeltaThresholds;
}

export async function runAlanSTComparison(
  config: AlanSTComparisonConfig,
): Promise<AlanSTComparisonBundle> {
  const now = new Date().toISOString();
  const parallel = config.parallel ?? config.plan.config.parallel ?? 1;
  const timeoutMs = config.timeoutMs ?? config.plan.config.timeout_ms ?? 60_000;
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

  const primaryComparison = comparePrimaryCompanionMetrics(alanSummary, stSummary);
  const fullComparison = compareCompanionSummaries(
    stSummary,
    alanSummary,
    config.thresholds,
  );
  const primaryPass = (
    primaryComparison.delta_alan_minus_st.felt_understood >= 0
    && primaryComparison.delta_alan_minus_st.continue_chat_intent >= 0
    && primaryComparison.delta_alan_minus_st.character_distinctiveness >= 0
  );

  const outputFiles = writeBundleFiles(runDir, {
    manifest,
    plan: config.plan,
    alanResults,
    stResults,
    alanVerdicts,
    stVerdicts,
    alanSummary,
    stSummary,
    primaryComparison,
    fullComparison,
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
    },
    st: {
      target: 'st',
      results: stResults,
      companion_verdicts: stVerdicts,
      companion_summary: stSummary,
    },
    comparison: {
      primary: primaryComparison,
      primary_pass: primaryPass,
      full: fullComparison,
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
    primaryComparison: PrimaryCompanionComparison;
    fullComparison: CompanionSummaryComparison;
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
  files.comparison = writeJson(runDir, 'comparison.json', {
    primary: data.primaryComparison,
    primary_pass: data.primaryPass,
    full: data.fullComparison,
  });
  files.summary_markdown = writeMarkdown(runDir, {
    runId: data.manifest.run_id,
    primaryComparison: data.primaryComparison,
    primaryPass: data.primaryPass,
    fullComparison: data.fullComparison,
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
    fullComparison: CompanionSummaryComparison;
  },
): string {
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
    '',
    '## Full Companion Gate',
    '',
    `- pass: ${data.fullComparison.pass}`,
    `- failed_axes: ${data.fullComparison.failed_axes.join(', ') || '(none)'}`,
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
