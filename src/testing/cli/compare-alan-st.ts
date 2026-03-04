#!/usr/bin/env npx tsx
import fs from 'node:fs';
import path from 'node:path';
import { runAlanSTComparison } from '../ab-eval.js';
import {
  type CompanionDeltaThresholds,
  type PrimaryMetricThresholds,
} from '../companion-summary.js';
import {
  type GateMode,
  decideGateExitCodeByMode,
} from '../gate-exit-policy.js';
import type { SecondaryMetricThresholds } from '../secondary-metrics.js';
import {
  loadThresholdProfile,
  resolveThresholds,
} from '../threshold-profile.js';
import type { TestPlan } from '../types.js';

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
    'Usage: npx tsx src/testing/cli/compare-alan-st.ts '
      + '--plan <plan.json> '
      + '--alan-url <url> '
      + '--st-url <url> '
      + '--companion-judge-url <url> '
      + '[--companion-judge-model <model>] '
      + '[--companion-judge-key <key>] '
      + '[--companion-consensus <n>] '
      + '[--exit-on-gate-fail] '
      + '[--gate-mode core|strict] '
      + '[--parallel <n>] '
      + '[--timeout-ms <n>] '
      + '[--st-mode st-chat|openai-chat-completions] '
      + '[--st-model <model>] '
      + '[--st-key <key>] '
      + '[--threshold-profile <profile.json>] '
      + '[--primary-felt-understood-threshold <n>] '
      + '[--primary-continue-chat-threshold <n>] '
      + '[--primary-character-threshold <n>] '
      + '[--companion-understanding-threshold <n>] '
      + '[--companion-reengagement-threshold <n>] '
      + '[--companion-continuity-threshold <n>] '
      + '[--companion-character-threshold <n>] '
      + '[--companion-proactivity-threshold <n>] '
      + '[--secondary-memory-threshold <n>] '
      + '[--secondary-proactive-threshold <n>] '
      + '[--secondary-hesitate-threshold <n>] '
      + '[--output <dir>]',
  );
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv);
  const exitOnGateFail = hasFlag(process.argv, '--exit-on-gate-fail');
  const gateMode = parseGateMode(args['gate-mode']);
  const planPath = args.plan;
  const alanUrl = args['alan-url'];
  const stUrl = args['st-url'];
  const judgeUrl = args['companion-judge-url'];
  if (!planPath || !alanUrl || !stUrl || !judgeUrl) {
    usageAndExit();
  }

  const resolvedPlanPath = path.resolve(planPath);
  const outputRoot = path.resolve(args.output ?? 'test-reports');
  const plan: TestPlan = JSON.parse(fs.readFileSync(resolvedPlanPath, 'utf-8'));
  const parallel = args.parallel ? parseInt(args.parallel, 10) : undefined;
  const timeoutMs = args['timeout-ms'] ? parseInt(args['timeout-ms'], 10) : undefined;
  const stMode = (args['st-mode'] ?? 'st-chat') as
    | 'st-chat'
    | 'openai-chat-completions';
  const stModel = args['st-model'];
  const stKey = args['st-key'];
  const consensus = args['companion-consensus']
    ? parseInt(args['companion-consensus'], 10)
    : undefined;
  const thresholdProfilePath = args['threshold-profile']
    ? path.resolve(args['threshold-profile'])
    : undefined;
  const thresholdProfile = thresholdProfilePath
    ? loadThresholdProfile(thresholdProfilePath)
    : undefined;
  const thresholds = resolveThresholds(thresholdProfile, {
    primary: parsePrimaryThresholdOverrides(args),
    secondary: parseSecondaryThresholdOverrides(args),
    companion: parseCompanionThresholdOverrides(args),
  });

  console.log('Running API-first Alan/ST comparison...');
  console.log(`Plan: ${resolvedPlanPath}`);
  console.log(`Alan URL: ${alanUrl}`);
  console.log(`ST URL: ${stUrl} (mode=${stMode})`);
  console.log(`Gate mode: ${gateMode}`);
  if (thresholdProfilePath) {
    console.log(`Threshold profile: ${thresholdProfilePath}`);
  }

  const bundle = await runAlanSTComparison({
    plan,
    planPath: resolvedPlanPath,
    outputRoot,
    alanConfig: { baseUrl: alanUrl },
    stConfig: {
      baseUrl: stUrl,
      apiKey: stKey,
      mode: stMode,
      model: stModel,
    },
    judgeConfig: {
      llmBaseUrl: judgeUrl,
      llmModel: args['companion-judge-model'],
      apiKey: args['companion-judge-key'],
      consensusCount: consensus,
    },
    parallel,
    timeoutMs,
    thresholds: thresholds.companion,
    primaryThresholds: thresholds.primary,
    secondaryThresholds: thresholds.secondary,
  });

  const d = bundle.comparison.primary.delta_alan_minus_st;
  console.log('\nPrimary companion deltas (Alan - ST):');
  console.log(`- felt_understood: ${d.felt_understood}`);
  console.log(`- continue_chat_intent: ${d.continue_chat_intent}`);
  console.log(`- character_distinctiveness: ${d.character_distinctiveness}`);
  console.log(`- primary_overall: ${d.primary_overall}`);
  console.log(`- primary_pass: ${bundle.comparison.primary_pass}`);
  if (bundle.comparison.primary_failed_axes.length > 0) {
    console.log(
      `- primary_failed_axes: ${bundle.comparison.primary_failed_axes.join(', ')}`,
    );
  }

  const s = bundle.comparison.secondary.delta_alan_minus_st;
  console.log('\nSecondary deltas (Alan - ST):');
  console.log(
    `- memory_continuity_correctness: ${s.memory_continuity_correctness}`,
  );
  console.log(`- proactive_timing_naturalness: ${s.proactive_timing_naturalness}`);
  console.log(`- suppress_hesitate_realism: ${s.suppress_hesitate_realism}`);
  console.log(`- secondary_overall: ${s.secondary_overall}`);
  console.log(`- secondary_pass: ${bundle.comparison.secondary_pass}`);
  if (bundle.comparison.secondary_failed_axes.length > 0) {
    console.log(
      `- secondary_failed_axes: ${bundle.comparison.secondary_failed_axes.join(', ')}`,
    );
  }

  if (exitOnGateFail) {
    const decision = decideGateExitCodeByMode(gateMode, {
      primaryPass: bundle.comparison.primary_pass,
      secondaryPass: bundle.comparison.secondary_pass,
      fullPass: bundle.comparison.full.pass,
    });
    console.log(
      `\nGate exit policy: code=${decision.code} reason=${decision.reason}`,
    );
    if (decision.code !== 0) {
      process.exit(decision.code);
    }
  }
  console.log(`\nArtifacts: ${bundle.run_dir}`);
}

function parseSecondaryThresholdOverrides(
  args: Record<string, string>,
): Partial<SecondaryMetricThresholds> {
  const out: Partial<SecondaryMetricThresholds> = {};
  setIfDefined(
    out,
    'memory_continuity_correctness',
    parseOptionalFloat(args['secondary-memory-threshold']),
  );
  setIfDefined(
    out,
    'proactive_timing_naturalness',
    parseOptionalFloat(args['secondary-proactive-threshold']),
  );
  setIfDefined(
    out,
    'suppress_hesitate_realism',
    parseOptionalFloat(args['secondary-hesitate-threshold']),
  );
  return out;
}

function parsePrimaryThresholdOverrides(
  args: Record<string, string>,
): Partial<PrimaryMetricThresholds> {
  const out: Partial<PrimaryMetricThresholds> = {};
  setIfDefined(
    out,
    'felt_understood',
    parseOptionalFloat(args['primary-felt-understood-threshold']),
  );
  setIfDefined(
    out,
    'continue_chat_intent',
    parseOptionalFloat(args['primary-continue-chat-threshold']),
  );
  setIfDefined(
    out,
    'character_distinctiveness',
    parseOptionalFloat(args['primary-character-threshold']),
  );
  return out;
}

function parseCompanionThresholdOverrides(
  args: Record<string, string>,
): Partial<CompanionDeltaThresholds> {
  const out: Partial<CompanionDeltaThresholds> = {};
  setIfDefined(
    out,
    'perceived_understanding',
    parseOptionalFloat(args['companion-understanding-threshold']),
  );
  setIfDefined(
    out,
    'reengagement_intent',
    parseOptionalFloat(args['companion-reengagement-threshold']),
  );
  setIfDefined(
    out,
    'relational_continuity',
    parseOptionalFloat(args['companion-continuity-threshold']),
  );
  setIfDefined(
    out,
    'character_distinctiveness',
    parseOptionalFloat(args['companion-character-threshold']),
  );
  setIfDefined(
    out,
    'non_intrusive_proactivity',
    parseOptionalFloat(args['companion-proactivity-threshold']),
  );
  return out;
}

function parseOptionalFloat(
  raw: string | undefined,
): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseGateMode(raw: string | undefined): GateMode {
  if (!raw) return 'core';
  if (raw === 'core' || raw === 'strict') return raw;
  throw new Error(`Unsupported --gate-mode: ${raw}`);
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
