import fs from 'node:fs';
import path from 'node:path';
import type {
  CompanionDeltaThresholds,
  PrimaryCompanionMetrics,
  PrimaryMetricThresholds,
} from './companion-summary.js';
import type { CompanionJudgeConfig } from './companion-judge.js';
import type { SecondaryMetricThresholds, SecondaryMetrics } from './secondary-metrics.js';
import type { STClientConfig } from './st-client.js';
import { runAlanSTComparison, type AlanSTComparisonBundle } from './ab-eval.js';
import type { AlanClientConfig } from './alan-client.js';
import { selectCards } from './test-planner.js';
import type { CardIndex, CardIndexEntry, TestPlan } from './types.js';

export interface SuiteScenario {
  name: string;
  prompts: string[];
}

export interface AlanSTSuiteConfig {
  cardIndex: CardIndex;
  cardIndexPath?: string;
  outputRoot: string;
  maxCards: number;
  targetUrl: string;
  scenarios: SuiteScenario[];
  parallel?: number;
  timeoutMs?: number;
  languages?: string[];
  includeNsfw?: boolean;
  seed?: number;
  alanConfig: AlanClientConfig;
  stConfig: STClientConfig;
  judgeConfig: CompanionJudgeConfig;
  primaryThresholds?: PrimaryMetricThresholds;
  secondaryThresholds?: SecondaryMetricThresholds;
  thresholds?: CompanionDeltaThresholds;
}

export interface SuiteManifest {
  schema_version: 'alan.eval-harness.suite.v1';
  suite_id: string;
  generated_at: string;
  inputs: {
    card_index_path: string | null;
    output_root: string;
    max_cards: number;
    selected_cards: Array<{
      name: string;
      path: string;
      detected_language: string;
      has_lorebook: boolean;
    }>;
    scenarios: Array<{ name: string; prompts: string[] }>;
    languages: string[] | null;
    include_nsfw: boolean;
    seed: number | null;
    parallel: number;
    timeout_ms: number;
    alan_base_url: string;
    st_base_url: string;
    st_mode: string;
    judge_base_url: string;
    judge_model: string | null;
    primary_thresholds: PrimaryMetricThresholds | null;
    secondary_thresholds: SecondaryMetricThresholds | null;
    companion_thresholds: CompanionDeltaThresholds | null;
  };
}

export interface SuiteScenarioResult {
  scenario_name: string;
  run_id: string;
  run_dir: string;
  primary_pass: boolean;
  secondary_pass: boolean;
  full_pass: boolean;
  primary_failed_axes: string[];
  secondary_failed_axes: string[];
  full_failed_axes: string[];
  primary_delta_alan_minus_st: PrimaryCompanionMetrics;
  secondary_delta_alan_minus_st: SecondaryMetrics;
  full_delta_alan_minus_st: {
    perceived_understanding: number;
    reengagement_intent: number;
    relational_continuity: number;
    character_distinctiveness: number;
    non_intrusive_proactivity: number;
    overall: number;
  };
}

export interface SuiteSummary {
  scenario_count: number;
  card_count: number;
  overall: {
    primary_pass_all: boolean;
    secondary_pass_all: boolean;
    full_pass_all: boolean;
    core_pass_all: boolean;
    strict_pass_all: boolean;
  };
  failed_scenarios: {
    primary: string[];
    secondary: string[];
    full: string[];
  };
  mean_delta_alan_minus_st: {
    primary: PrimaryCompanionMetrics;
    secondary: SecondaryMetrics;
    full: {
      perceived_understanding: number;
      reengagement_intent: number;
      relational_continuity: number;
      character_distinctiveness: number;
      non_intrusive_proactivity: number;
      overall: number;
    };
  };
}

export interface AlanSTSuiteBundle {
  suite_id: string;
  suite_dir: string;
  manifest: SuiteManifest;
  selected_cards: CardIndexEntry[];
  scenarios: SuiteScenarioResult[];
  summary: SuiteSummary;
  files: Record<string, string>;
}

export async function runAlanSTSuite(
  config: AlanSTSuiteConfig,
): Promise<AlanSTSuiteBundle> {
  const now = new Date().toISOString();
  const suiteId = buildSuiteId(now);
  const suiteDir = path.resolve(config.outputRoot, suiteId);
  const runsDir = path.join(suiteDir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });

  const selectedCards = selectSuiteCards(
    config.cardIndex.entries,
    config.maxCards,
    config.languages,
    config.includeNsfw ?? false,
    config.seed,
  );
  if (selectedCards.length === 0) {
    throw new Error('No cards selected for suite run. Check filters and card index.');
  }
  if (config.scenarios.length === 0) {
    throw new Error('At least one scenario is required for suite evaluation.');
  }

  const scenarioBundles: Array<{ scenario: SuiteScenario; bundle: AlanSTComparisonBundle }> = [];
  for (const scenario of config.scenarios) {
    if (scenario.prompts.length === 0) {
      throw new Error(`Scenario "${scenario.name}" has empty prompts.`);
    }
    const plan = buildScenarioPlan(
      selectedCards,
      scenario,
      config.targetUrl,
      config.parallel,
      config.timeoutMs,
    );
    const bundle = await runAlanSTComparison({
      plan,
      outputRoot: runsDir,
      alanConfig: config.alanConfig,
      stConfig: config.stConfig,
      judgeConfig: config.judgeConfig,
      parallel: config.parallel,
      timeoutMs: config.timeoutMs,
      primaryThresholds: config.primaryThresholds,
      secondaryThresholds: config.secondaryThresholds,
      thresholds: config.thresholds,
    });
    scenarioBundles.push({ scenario, bundle });
  }

  const scenarios = scenarioBundles.map(({ scenario, bundle }) =>
    toScenarioResult(scenario, bundle));
  const summary = summarizeSuite(scenarios, selectedCards.length);

  const manifest: SuiteManifest = {
    schema_version: 'alan.eval-harness.suite.v1',
    suite_id: suiteId,
    generated_at: now,
    inputs: {
      card_index_path: config.cardIndexPath ?? null,
      output_root: path.resolve(config.outputRoot),
      max_cards: config.maxCards,
      selected_cards: selectedCards.map((card) => ({
        name: card.name,
        path: card.path,
        detected_language: card.detected_language,
        has_lorebook: card.has_lorebook,
      })),
      scenarios: config.scenarios.map((s) => ({
        name: s.name,
        prompts: s.prompts,
      })),
      languages: config.languages ?? null,
      include_nsfw: config.includeNsfw ?? false,
      seed: config.seed ?? null,
      parallel: config.parallel ?? 1,
      timeout_ms: config.timeoutMs ?? 60_000,
      alan_base_url: config.alanConfig.baseUrl,
      st_base_url: config.stConfig.baseUrl,
      st_mode: config.stConfig.mode ?? 'st-chat',
      judge_base_url: config.judgeConfig.llmBaseUrl,
      judge_model: config.judgeConfig.llmModel ?? null,
      primary_thresholds: config.primaryThresholds ?? null,
      secondary_thresholds: config.secondaryThresholds ?? null,
      companion_thresholds: config.thresholds ?? null,
    },
  };

  const files: Record<string, string> = {};
  files.manifest = writeJson(suiteDir, 'suite.manifest.json', manifest);
  files.scenarios = writeJson(suiteDir, 'suite.scenarios.json', scenarios);
  files.summary = writeJson(suiteDir, 'suite.summary.json', summary);
  files.summary_markdown = writeSummaryMarkdown(suiteDir, suiteId, scenarios, summary);

  return {
    suite_id: suiteId,
    suite_dir: suiteDir,
    manifest,
    selected_cards: selectedCards,
    scenarios,
    summary,
    files,
  };
}

function selectSuiteCards(
  entries: CardIndexEntry[],
  maxCards: number,
  languages: string[] | undefined,
  includeNsfw: boolean,
  seed: number | undefined,
): CardIndexEntry[] {
  const filtered = entries
    .filter((entry) => (includeNsfw ? true : !entry.nsfw))
    .filter((entry) => (languages?.length ? languages.includes(entry.detected_language) : true));
  return selectCards(filtered, maxCards, languages, seed);
}

function buildScenarioPlan(
  cards: CardIndexEntry[],
  scenario: SuiteScenario,
  targetUrl: string,
  parallel: number | undefined,
  timeoutMs: number | undefined,
): TestPlan {
  return {
    cases: cards.map((card) => ({
      card_path: card.path,
      card_name: card.name,
      prompts: [...scenario.prompts],
      expected_language: card.detected_language,
    })),
    config: {
      parallel: parallel ?? 1,
      timeout_ms: timeoutMs ?? 60_000,
      target_url: targetUrl,
    },
  };
}

function toScenarioResult(
  scenario: SuiteScenario,
  bundle: AlanSTComparisonBundle,
): SuiteScenarioResult {
  return {
    scenario_name: scenario.name,
    run_id: bundle.run_id,
    run_dir: bundle.run_dir,
    primary_pass: bundle.comparison.primary_pass,
    secondary_pass: bundle.comparison.secondary_pass,
    full_pass: bundle.comparison.full.pass,
    primary_failed_axes: bundle.comparison.primary_failed_axes,
    secondary_failed_axes: bundle.comparison.secondary_failed_axes,
    full_failed_axes: bundle.comparison.full.failed_axes,
    primary_delta_alan_minus_st: bundle.comparison.primary.delta_alan_minus_st,
    secondary_delta_alan_minus_st: bundle.comparison.secondary.delta_alan_minus_st,
    full_delta_alan_minus_st: bundle.comparison.full.deltas,
  };
}

function summarizeSuite(
  scenarios: SuiteScenarioResult[],
  cardCount: number,
): SuiteSummary {
  const meanPrimary = averagePrimary(scenarios.map((s) => s.primary_delta_alan_minus_st));
  const meanSecondary = averageSecondary(
    scenarios.map((s) => s.secondary_delta_alan_minus_st),
  );
  const meanFull = averageFull(scenarios.map((s) => s.full_delta_alan_minus_st));

  const failedPrimary = scenarios
    .filter((s) => !s.primary_pass)
    .map((s) => s.scenario_name);
  const failedSecondary = scenarios
    .filter((s) => !s.secondary_pass)
    .map((s) => s.scenario_name);
  const failedFull = scenarios
    .filter((s) => !s.full_pass)
    .map((s) => s.scenario_name);

  const primaryPassAll = failedPrimary.length === 0;
  const secondaryPassAll = failedSecondary.length === 0;
  const fullPassAll = failedFull.length === 0;
  const corePassAll = primaryPassAll && secondaryPassAll;
  const strictPassAll = corePassAll && fullPassAll;

  return {
    scenario_count: scenarios.length,
    card_count: cardCount,
    overall: {
      primary_pass_all: primaryPassAll,
      secondary_pass_all: secondaryPassAll,
      full_pass_all: fullPassAll,
      core_pass_all: corePassAll,
      strict_pass_all: strictPassAll,
    },
    failed_scenarios: {
      primary: failedPrimary,
      secondary: failedSecondary,
      full: failedFull,
    },
    mean_delta_alan_minus_st: {
      primary: meanPrimary,
      secondary: meanSecondary,
      full: meanFull,
    },
  };
}

function averagePrimary(values: PrimaryCompanionMetrics[]): PrimaryCompanionMetrics {
  return {
    felt_understood: mean(values.map((v) => v.felt_understood)),
    continue_chat_intent: mean(values.map((v) => v.continue_chat_intent)),
    character_distinctiveness: mean(values.map((v) => v.character_distinctiveness)),
    primary_overall: mean(values.map((v) => v.primary_overall)),
  };
}

function averageSecondary(values: SecondaryMetrics[]): SecondaryMetrics {
  return {
    memory_continuity_correctness: mean(
      values.map((v) => v.memory_continuity_correctness),
    ),
    proactive_timing_naturalness: mean(
      values.map((v) => v.proactive_timing_naturalness),
    ),
    suppress_hesitate_realism: mean(values.map((v) => v.suppress_hesitate_realism)),
    secondary_overall: mean(values.map((v) => v.secondary_overall)),
  };
}

function averageFull(
  values: Array<{
    perceived_understanding: number;
    reengagement_intent: number;
    relational_continuity: number;
    character_distinctiveness: number;
    non_intrusive_proactivity: number;
    overall: number;
  }>,
): {
  perceived_understanding: number;
  reengagement_intent: number;
  relational_continuity: number;
  character_distinctiveness: number;
  non_intrusive_proactivity: number;
  overall: number;
} {
  return {
    perceived_understanding: mean(values.map((v) => v.perceived_understanding)),
    reengagement_intent: mean(values.map((v) => v.reengagement_intent)),
    relational_continuity: mean(values.map((v) => v.relational_continuity)),
    character_distinctiveness: mean(values.map((v) => v.character_distinctiveness)),
    non_intrusive_proactivity: mean(values.map((v) => v.non_intrusive_proactivity)),
    overall: mean(values.map((v) => v.overall)),
  };
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  return Number(avg.toFixed(2));
}

function writeSummaryMarkdown(
  suiteDir: string,
  suiteId: string,
  scenarios: SuiteScenarioResult[],
  summary: SuiteSummary,
): string {
  const lines: string[] = [
    `# Alan/ST Suite Summary ${suiteId}`,
    '',
    `- scenarios: ${summary.scenario_count}`,
    `- cards: ${summary.card_count}`,
    `- core_pass_all: ${summary.overall.core_pass_all}`,
    `- strict_pass_all: ${summary.overall.strict_pass_all}`,
    '',
    '## Scenario Results',
    '',
  ];
  for (const scenario of scenarios) {
    lines.push(`### ${scenario.scenario_name}`);
    lines.push(`- run_id: ${scenario.run_id}`);
    lines.push(`- primary_pass: ${scenario.primary_pass}`);
    lines.push(`- secondary_pass: ${scenario.secondary_pass}`);
    lines.push(`- full_pass: ${scenario.full_pass}`);
    lines.push(
      `- primary_overall_delta: ${scenario.primary_delta_alan_minus_st.primary_overall}`,
    );
    lines.push(
      `- secondary_overall_delta: ${scenario.secondary_delta_alan_minus_st.secondary_overall}`,
    );
    lines.push(`- full_overall_delta: ${scenario.full_delta_alan_minus_st.overall}`);
    lines.push('');
  }

  lines.push('## Mean Deltas (Alan - ST)');
  lines.push('');
  lines.push(
    `- primary_overall: ${summary.mean_delta_alan_minus_st.primary.primary_overall}`,
  );
  lines.push(
    `- secondary_overall: ${summary.mean_delta_alan_minus_st.secondary.secondary_overall}`,
  );
  lines.push(`- full_overall: ${summary.mean_delta_alan_minus_st.full.overall}`);
  lines.push('');
  lines.push('## Failed Scenarios');
  lines.push('');
  lines.push(`- primary: ${summary.failed_scenarios.primary.join(', ') || '(none)'}`);
  lines.push(
    `- secondary: ${summary.failed_scenarios.secondary.join(', ') || '(none)'}`,
  );
  lines.push(`- full: ${summary.failed_scenarios.full.join(', ') || '(none)'}`);
  lines.push('');

  const out = path.join(suiteDir, 'suite.summary.md');
  fs.writeFileSync(out, lines.join('\n'), 'utf-8');
  return out;
}

function writeJson(runDir: string, filename: string, obj: unknown): string {
  const out = path.join(runDir, filename);
  fs.writeFileSync(out, JSON.stringify(obj, null, 2), 'utf-8');
  return out;
}

function buildSuiteId(nowIso: string): string {
  const ts = nowIso.replace(/[:.]/g, '-');
  return `suite-${ts}`;
}
