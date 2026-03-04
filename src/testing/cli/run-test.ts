#!/usr/bin/env npx tsx
/**
 * CLI: npx tsx src/testing/cli/run-test.ts --plan <plan.json> [--parallel 4] [--report] [--fast]
 *      Optional companion judge:
 *      --companion-judge-url <url> [--companion-judge-model <model>] [--companion-judge-key <key>] [--companion-consensus <n>]
 */

import fs from 'node:fs';
import path from 'node:path';
import type { TestPlan, CardIndex } from '../types.js';
import { runCompanionEvaluation, runTests } from '../test-runner.js';
import { runFastTest } from '../fast-test.js';
import { generateReport } from '../report-generator.js';
import { summarizeCompanionVerdicts } from '../companion-summary.js';

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const args: Record<string, string | boolean> = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--report' || arg === '--fast') {
      args[arg.slice(2)] = true;
    } else if (arg.startsWith('--') && i + 1 < argv.length) {
      args[arg.slice(2)] = argv[++i];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv);
  const url = (args.url as string) ?? 'http://localhost:7088';
  const target = ((args.target as string) ?? 'alan') as 'alan' | 'st';
  const stUrl = (args['st-url'] as string) ?? url;
  const stMode = ((args['st-mode'] as string) ?? 'st-chat') as
    | 'st-chat'
    | 'openai-chat-completions';
  const stModel = args['st-model'] as string | undefined;
  const stApiKey = args['st-key'] as string | undefined;
  const outputDir = (args.output as string) ?? 'test-reports';
  const parallel = args.parallel ? parseInt(args.parallel as string, 10) : 1;
  const seed = args.seed ? parseInt(args.seed as string, 10) : undefined;
  const companionJudgeUrl = args['companion-judge-url'] as string | undefined;
  const companionJudgeModel = args['companion-judge-model'] as string | undefined;
  const companionJudgeKey = args['companion-judge-key'] as string | undefined;
  const companionConsensus = args['companion-consensus']
    ? parseInt(args['companion-consensus'] as string, 10)
    : undefined;

  if (!['alan', 'st'].includes(target)) {
    console.error(`Unsupported --target: ${target}`);
    process.exit(1);
  }

  if (args.fast) {
    // Fast test mode: load card-index.json from test-data/
    const indexPath = path.resolve('test-data/card-index.json');
    if (!fs.existsSync(indexPath)) {
      console.error(`Card index not found: ${indexPath}`);
      console.error('Run card indexer first: npx tsx src/testing/cli/index-cards.ts ...');
      process.exit(1);
    }

    const cardIndex: CardIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    console.log(`Fast test: ${cardIndex.entries.length} cards in index`);

    const result = await runFastTest({
      cardIndex,
      alanConfig: { baseUrl: url },
      cardCount: 5,
      seed,
    });

    console.log(`\nResults: ${result.passed}/${result.total} passed (${result.duration_ms}ms)`);
    for (const r of result.results) {
      const status = r.success ? 'PASS' : 'FAIL';
      console.log(`  [${status}] ${r.card_name}${r.error ? ` - ${r.error}` : ''}`);
    }

    if (args.report) {
      const reportPath = generateReport(
        {
          results: result.results,
          timestamp: new Date().toISOString(),
          config: {
            mode: 'fast',
            url,
            target: 'alan',
            cardCount: 5,
            seed: seed ?? null,
          },
        },
        outputDir,
      );
      console.log(`\nReport: ${reportPath}`);
    }

    process.exit(result.failed > 0 ? 1 : 0);
  }

  // Normal mode: load test plan
  const planPath = args.plan as string;
  if (!planPath) {
    console.error(
      'Usage: npx tsx src/testing/cli/run-test.ts --plan <plan.json> '
      + '[--target alan|st] [--url <url>] [--st-url <url>] [--st-mode st-chat|openai-chat-completions] '
      + '[--st-model <model>] [--st-key <key>] [--parallel N] [--seed <n>] [--report]',
    );
    console.error('       Optional companion judge: --companion-judge-url <url> [--companion-judge-model <model>] [--companion-judge-key <key>] [--companion-consensus <n>]');
    console.error('       npx tsx src/testing/cli/run-test.ts --fast [--report] [--url <url>]');
    process.exit(1);
  }

  const plan: TestPlan = JSON.parse(fs.readFileSync(path.resolve(planPath), 'utf-8'));
  console.log(`Running ${plan.cases.length} test cases (parallel: ${parallel})`);

  const results = await runTests(plan, {
    target,
    alanConfig: { baseUrl: url },
    stConfig: {
      baseUrl: stUrl,
      apiKey: stApiKey,
      mode: stMode,
      model: stModel,
    },
    parallel,
    timeout_ms: plan.config.timeout_ms,
  });

  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;
  let companionVerdicts;

  console.log(`\nResults: ${passed}/${results.length} passed`);
  for (const r of results) {
    const status = r.success ? 'PASS' : 'FAIL';
    console.log(`  [${status}] ${r.card_name}${r.error ? ` - ${r.error}` : ''}`);
  }

  if (companionJudgeUrl) {
    console.log('\nRunning companion evaluation...');
    companionVerdicts = await runCompanionEvaluation(plan, results, {
      judge: {
        llmBaseUrl: companionJudgeUrl,
        llmModel: companionJudgeModel,
        apiKey: companionJudgeKey,
        consensusCount: companionConsensus,
      },
    });
    console.log(`Companion verdicts: ${companionVerdicts.length}`);
    if (companionVerdicts.length > 0) {
      const summary = summarizeCompanionVerdicts(companionVerdicts);
      console.log(`Companion summary: ${JSON.stringify(summary)}`);
      fs.mkdirSync(outputDir, { recursive: true });
      const summaryPath = path.join(
        outputDir,
        `companion-summary-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
      );
      fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');
      console.log(`Companion summary JSON: ${summaryPath}`);
    }
  }

  if (args.report) {
    const reportPath = generateReport(
      {
        results,
        companionVerdicts,
        timestamp: new Date().toISOString(),
        config: {
          plan: planPath,
          parallel,
          seed: seed ?? null,
          target,
          url,
          st_url: stUrl,
          st_mode: stMode,
          st_model: stModel ?? null,
          companion_judge_url: companionJudgeUrl ?? null,
          companion_judge_model: companionJudgeModel ?? null,
        },
      },
      outputDir,
    );
    console.log(`\nReport: ${reportPath}`);
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
