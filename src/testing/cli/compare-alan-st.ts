#!/usr/bin/env npx tsx
import fs from 'node:fs';
import path from 'node:path';
import { runAlanSTComparison } from '../ab-eval.js';
import {
  DEFAULT_PRIMARY_DELTA_THRESHOLDS,
  type PrimaryMetricThresholds,
} from '../companion-summary.js';
import {
  DEFAULT_SECONDARY_DELTA_THRESHOLDS,
  type SecondaryMetricThresholds,
} from '../secondary-metrics.js';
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
      + '[--parallel <n>] '
      + '[--timeout-ms <n>] '
      + '[--st-mode st-chat|openai-chat-completions] '
      + '[--st-model <model>] '
      + '[--st-key <key>] '
      + '[--primary-felt-understood-threshold <n>] '
      + '[--primary-continue-chat-threshold <n>] '
      + '[--primary-character-threshold <n>] '
      + '[--secondary-memory-threshold <n>] '
      + '[--secondary-proactive-threshold <n>] '
      + '[--secondary-hesitate-threshold <n>] '
      + '[--output <dir>]',
  );
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv);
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
  const primaryThresholds = parsePrimaryThresholds(args);
  const secondaryThresholds = parseSecondaryThresholds(args);

  console.log('Running API-first Alan/ST comparison...');
  console.log(`Plan: ${resolvedPlanPath}`);
  console.log(`Alan URL: ${alanUrl}`);
  console.log(`ST URL: ${stUrl} (mode=${stMode})`);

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
    primaryThresholds,
    secondaryThresholds,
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
  console.log(`\nArtifacts: ${bundle.run_dir}`);
}

function parseSecondaryThresholds(
  args: Record<string, string>,
): SecondaryMetricThresholds {
  return {
    memory_continuity_correctness:
      parseFloatOrFallback(
        args['secondary-memory-threshold'],
        DEFAULT_SECONDARY_DELTA_THRESHOLDS.memory_continuity_correctness,
      ),
    proactive_timing_naturalness:
      parseFloatOrFallback(
        args['secondary-proactive-threshold'],
        DEFAULT_SECONDARY_DELTA_THRESHOLDS.proactive_timing_naturalness,
      ),
    suppress_hesitate_realism:
      parseFloatOrFallback(
        args['secondary-hesitate-threshold'],
        DEFAULT_SECONDARY_DELTA_THRESHOLDS.suppress_hesitate_realism,
      ),
  };
}

function parsePrimaryThresholds(
  args: Record<string, string>,
): PrimaryMetricThresholds {
  return {
    felt_understood: parseFloatOrFallback(
      args['primary-felt-understood-threshold'],
      DEFAULT_PRIMARY_DELTA_THRESHOLDS.felt_understood,
    ),
    continue_chat_intent: parseFloatOrFallback(
      args['primary-continue-chat-threshold'],
      DEFAULT_PRIMARY_DELTA_THRESHOLDS.continue_chat_intent,
    ),
    character_distinctiveness: parseFloatOrFallback(
      args['primary-character-threshold'],
      DEFAULT_PRIMARY_DELTA_THRESHOLDS.character_distinctiveness,
    ),
  };
}

function parseFloatOrFallback(
  raw: string | undefined,
  fallback: number,
): number {
  if (raw === undefined) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
