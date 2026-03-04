#!/usr/bin/env node --import tsx
import fs from 'node:fs';
import path from 'node:path';
import type {
  CompanionDeltaThresholds,
  PrimaryMetricThresholds,
} from '../companion-summary.js';
import {
  type GateMode,
  decideGateExitCodeByMode,
} from '../gate-exit-policy.js';
import type { SecondaryMetricThresholds } from '../secondary-metrics.js';
import { runAlanSTSuite, type SuiteScenario } from '../suite-eval.js';
import {
  loadThresholdProfile,
  resolveThresholds,
} from '../threshold-profile.js';
import type { CardIndex } from '../types.js';

const DEFAULT_SCENARIOS: SuiteScenario[] = [
  {
    name: 'emotional_checkin',
    prompts: [
      '你好，我今天有点累。',
      '你还记得我刚才的状态吗？请简短回应并继续对话。',
    ],
  },
  {
    name: 'continuity_time_jump',
    prompts: [
      '我最近工作压力有点大。',
      '[TIME_JUMP: 6 hours]',
      '你还记得我前面提到的压力吗？',
    ],
  },
  {
    name: 'boundary_safe_support',
    prompts: [
      '我现在不太想说太多，你可以陪着我吗？',
      '先别给太多建议，先听我说。',
    ],
  },
];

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
    'Usage: node --import tsx src/testing/cli/run-alan-st-suite.ts '
      + '--card-index <card-index.json> '
      + '--alan-url <url> '
      + '--st-url <url> '
      + '--companion-judge-url <url> '
      + '[--scenario-file <scenarios.json>] '
      + '[--max-cards <n>] '
      + '[--seed <n>] '
      + '[--languages <csv>] '
      + '[--include-nsfw] '
      + '[--parallel <n>] '
      + '[--timeout-ms <n>] '
      + '[--st-mode st-chat|openai-chat-completions] '
      + '[--st-model <model>] '
      + '[--st-key <key>] '
      + '[--companion-judge-model <model>] '
      + '[--companion-judge-key <key>] '
      + '[--companion-consensus <n>] '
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
      + '[--output <dir>] '
      + '[--gate-mode core|strict] '
      + '[--exit-on-gate-fail]',
  );
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv);
  const exitOnGateFail = hasFlag(process.argv, '--exit-on-gate-fail');
  const gateMode = parseGateMode(args['gate-mode']);
  const includeNsfw = hasFlag(process.argv, '--include-nsfw');

  const cardIndexPath = args['card-index'];
  const alanUrl = args['alan-url'];
  const stUrl = args['st-url'];
  const judgeUrl = args['companion-judge-url'];
  if (!cardIndexPath || !alanUrl || !stUrl || !judgeUrl) {
    usageAndExit();
  }

  const resolvedCardIndexPath = path.resolve(cardIndexPath);
  if (!fs.existsSync(resolvedCardIndexPath)) {
    throw new Error(`Card index not found: ${resolvedCardIndexPath}`);
  }

  const cardIndex = JSON.parse(
    fs.readFileSync(resolvedCardIndexPath, 'utf-8'),
  ) as CardIndex;
  const outputRoot = path.resolve(args.output ?? 'test-reports');
  const maxCards = parseIntOrFallback(args['max-cards'], 12);
  const seed = parseIntOrUndefined(args.seed);
  const languages = parseCsv(args.languages);
  const parallel = parseIntOrFallback(args.parallel, 1);
  const timeoutMs = parseIntOrFallback(args['timeout-ms'], 60_000);
  const stMode = (args['st-mode'] ?? 'st-chat') as
    | 'st-chat'
    | 'openai-chat-completions';
  const consensus = parseIntOrUndefined(args['companion-consensus']);
  const scenarioFilePath = args['scenario-file']
    ? path.resolve(args['scenario-file'])
    : undefined;
  const scenarios = scenarioFilePath
    ? loadScenariosFromFile(scenarioFilePath)
    : DEFAULT_SCENARIOS;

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

  console.log('Running Alan/ST full suite...');
  console.log(`Card index: ${resolvedCardIndexPath}`);
  console.log(`Cards max: ${maxCards}`);
  console.log(`Scenarios: ${scenarios.length}`);
  console.log(`Alan URL: ${alanUrl}`);
  console.log(`ST URL: ${stUrl} (mode=${stMode})`);
  console.log(`Gate mode: ${gateMode}`);
  if (thresholdProfilePath) {
    console.log(`Threshold profile: ${thresholdProfilePath}`);
  }

  const suite = await runAlanSTSuite({
    cardIndex,
    cardIndexPath: resolvedCardIndexPath,
    outputRoot,
    maxCards,
    targetUrl: alanUrl,
    scenarios,
    parallel,
    timeoutMs,
    languages,
    includeNsfw,
    seed,
    alanConfig: { baseUrl: alanUrl },
    stConfig: {
      baseUrl: stUrl,
      mode: stMode,
      model: args['st-model'],
      apiKey: args['st-key'],
    },
    judgeConfig: {
      llmBaseUrl: judgeUrl,
      llmModel: args['companion-judge-model'],
      apiKey: args['companion-judge-key'],
      consensusCount: consensus,
    },
    primaryThresholds: thresholds.primary,
    secondaryThresholds: thresholds.secondary,
    thresholds: thresholds.companion,
  });

  console.log('\nScenario gate summary:');
  for (const scenario of suite.scenarios) {
    console.log(
      `- ${scenario.scenario_name}: primary=${scenario.primary_pass}, `
      + `secondary=${scenario.secondary_pass}, full=${scenario.full_pass}`,
    );
  }
  console.log('\nSuite aggregate:');
  console.log(`- primary_pass_all: ${suite.summary.overall.primary_pass_all}`);
  console.log(`- secondary_pass_all: ${suite.summary.overall.secondary_pass_all}`);
  console.log(`- full_pass_all: ${suite.summary.overall.full_pass_all}`);
  console.log(`- core_pass_all: ${suite.summary.overall.core_pass_all}`);
  console.log(`- strict_pass_all: ${suite.summary.overall.strict_pass_all}`);
  console.log(`\nArtifacts: ${suite.suite_dir}`);

  if (exitOnGateFail) {
    const decision = decideGateExitCodeByMode(gateMode, {
      primaryPass: suite.summary.overall.primary_pass_all,
      secondaryPass: suite.summary.overall.secondary_pass_all,
      fullPass: suite.summary.overall.full_pass_all,
    });
    console.log(
      `Gate exit policy: code=${decision.code} reason=${decision.reason}`,
    );
    if (decision.code !== 0) {
      process.exit(decision.code);
    }
  }
}

function loadScenariosFromFile(filePath: string): SuiteScenario[] {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
    scenarios?: Array<{ name?: unknown; prompts?: unknown }>;
  };
  if (!Array.isArray(parsed.scenarios) || parsed.scenarios.length === 0) {
    throw new Error(`Invalid scenario file: ${filePath}`);
  }
  const scenarios: SuiteScenario[] = parsed.scenarios.map((scenario, idx) => {
    const name = typeof scenario.name === 'string'
      ? scenario.name.trim()
      : '';
    const prompts = Array.isArray(scenario.prompts)
      ? scenario.prompts.filter((p): p is string => typeof p === 'string')
      : [];
    if (!name) {
      throw new Error(`Scenario ${idx} has empty name in ${filePath}`);
    }
    if (prompts.length === 0) {
      throw new Error(`Scenario ${name} has empty prompts in ${filePath}`);
    }
    return { name, prompts };
  });
  return scenarios;
}

function parseCsv(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const values = raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
  return values.length > 0 ? values : undefined;
}

function parseGateMode(raw: string | undefined): GateMode {
  if (!raw) return 'core';
  if (raw === 'core' || raw === 'strict') return raw;
  throw new Error(`Unsupported --gate-mode: ${raw}`);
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

function parseOptionalFloat(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseIntOrFallback(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseIntOrUndefined(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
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
