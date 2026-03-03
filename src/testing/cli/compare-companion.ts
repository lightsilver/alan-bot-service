#!/usr/bin/env npx tsx
import fs from 'node:fs';
import path from 'node:path';
import {
  compareCompanionSummaries,
  DEFAULT_COMPANION_DELTA_THRESHOLDS,
  type CompanionDeltaThresholds,
  type CompanionSummary,
} from '../companion-summary.js';

function parseArgs(argv: string[]) {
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

function readJsonFile<T>(filePath: string): T {
  const absPath = path.resolve(filePath);
  const raw = fs.readFileSync(absPath, 'utf-8');
  return JSON.parse(raw) as T;
}

function parseThresholds(raw: string | undefined): CompanionDeltaThresholds {
  if (!raw) return DEFAULT_COMPANION_DELTA_THRESHOLDS;
  const user = JSON.parse(raw) as Partial<CompanionDeltaThresholds>;
  return {
    perceived_understanding:
      user.perceived_understanding
      ?? DEFAULT_COMPANION_DELTA_THRESHOLDS.perceived_understanding,
    reengagement_intent:
      user.reengagement_intent
      ?? DEFAULT_COMPANION_DELTA_THRESHOLDS.reengagement_intent,
    relational_continuity:
      user.relational_continuity
      ?? DEFAULT_COMPANION_DELTA_THRESHOLDS.relational_continuity,
    character_distinctiveness:
      user.character_distinctiveness
      ?? DEFAULT_COMPANION_DELTA_THRESHOLDS.character_distinctiveness,
    non_intrusive_proactivity:
      user.non_intrusive_proactivity
      ?? DEFAULT_COMPANION_DELTA_THRESHOLDS.non_intrusive_proactivity,
  };
}

function printUsageAndExit(): never {
  console.error(
    'Usage: npx tsx src/testing/cli/compare-companion.ts '
      + '--baseline <summary.json> --candidate <summary.json> '
      + '[--thresholds \'{"perceived_understanding":0.5,...}\']',
  );
  process.exit(1);
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.baseline || !args.candidate) {
    printUsageAndExit();
  }

  const baseline = readJsonFile<CompanionSummary>(args.baseline);
  const candidate = readJsonFile<CompanionSummary>(args.candidate);
  const thresholds = parseThresholds(args.thresholds);

  const comparison = compareCompanionSummaries(
    baseline,
    candidate,
    thresholds,
  );

  console.log(JSON.stringify({
    pass: comparison.pass,
    baseline,
    candidate,
    deltas: comparison.deltas,
    thresholds: comparison.thresholds,
    failed_axes: comparison.failed_axes,
  }, null, 2));

  if (comparison.pass) {
    console.log('\nCompanion A/B gate: PASS');
    process.exit(0);
  }

  console.error(
    `\nCompanion A/B gate: FAIL (${comparison.failed_axes.join(', ')})`,
  );
  process.exit(2);
}

main();
