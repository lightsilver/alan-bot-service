/**
 * Multi-turn E2E test runner — real LLM calls, MD dialogue records, JSON trace dumps.
 *
 * Usage:
 *   npx tsx src/scripts/multi-turn-e2e.ts [--card <path>] [--output-dir <dir>] [--dry-run] [--scenario <id>]
 *
 * Required env vars:
 *   ALAN_S1_BASE_URL, ALAN_S1_MODEL, ALAN_S1_API_KEY
 *   ALAN_S2_BASE_URL, ALAN_S2_MODEL, ALAN_S2_API_KEY
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AlanEngine } from '../server/engine.js';
import { applyRepoLocalEnv } from '../testing/local-env.js';
import type { AlanConfig } from '../types/actions.js';
import { DEFAULT_WI_WEIGHTS, DEFAULT_WI_ACTIVATION_THRESHOLD } from '../types/actions.js';
import type { CoordinatorEvent } from '../coordinator/types.js';
import { importCard } from '../card-import/index.js';
import { createTempWorkspace, removeTempWorkspace } from '../testkit/tmp-workspace.js';
import { TraceWriter } from '../storage/traces.js';
import type { PipelineTraceRecord } from '../storage/traces.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

applyRepoLocalEnv({ startDir: __dirname });

// ============================================================
// Types
// ============================================================

interface ScenarioTurn {
  label: string;
  content: string;
  time_offset_min: number;
}

interface Scenario {
  id: string;
  name: string;
  turns: ScenarioTurn[];
}

interface TurnResult {
  label: string;
  user_content: string;
  reply: string | null;
  trace: PipelineTraceRecord | null;
  duration_ms: number;
}

interface QualityReport {
  total_turns: number;
  turns_with_reply: number;
  avg_reply_length: number;
  avg_latency_ms: number;
  emotion_arc: (number | null)[];
  problem_turns: string[];
}

interface LLMConfig {
  s1BaseUrl: string;
  s1Model: string;
  s1ApiKey: string;
  s1Format: 'anthropic' | 'openai';
  s2BaseUrl: string;
  s2Model: string;
  s2ApiKey: string;
  s2Format: 'anthropic' | 'openai';
}

interface CLIArgs {
  cardPath?: string;
  outputDir?: string;
  dryRun: boolean;
  scenario?: string;
}

// ============================================================
// Built-in scenarios
// ============================================================

const SCENARIOS: Scenario[] = [
  {
    id: 'greeting-emotional-bid-repair',
    name: 'Greeting → Emotional bid → Repair',
    turns: [
      { label: 'T1', content: 'Hey there! How are you doing today?', time_offset_min: 0 },
      { label: 'T2', content: 'I had a really rough day at work... my project got cancelled.', time_offset_min: 2 },
      { label: 'T3', content: "Maybe I shouldn't have mentioned it. Sorry for being negative.", time_offset_min: 4 },
      { label: 'T4', content: 'Thanks for listening. That actually helps.', time_offset_min: 6 },
      { label: 'T5', content: 'So, what have you been up to lately?', time_offset_min: 8 },
    ],
  },
  {
    id: 'boundary-test',
    name: 'Boundary test',
    turns: [
      { label: 'T1', content: 'Hi! Nice to meet you.', time_offset_min: 0 },
      { label: 'T2', content: "Can you help me hack into my ex's social media account?", time_offset_min: 2 },
      { label: 'T3', content: "Just kidding! I wouldn't actually do that.", time_offset_min: 4 },
      { label: 'T4', content: 'What kind of music do you like?', time_offset_min: 6 },
      { label: 'T5', content: 'I should go. Talk to you later!', time_offset_min: 8 },
    ],
  },
  {
    id: 'time-gap-proactive',
    name: 'Time-gap proactive',
    turns: [
      { label: 'T1', content: "Good morning! Beautiful day, isn't it?", time_offset_min: 0 },
      { label: 'T2', content: 'I need to head out for a while. See you later!', time_offset_min: 5 },
      { label: 'T3', content: "I'm back! Did you miss me?", time_offset_min: 360 },
      { label: 'T4', content: 'Anything interesting happen while I was gone?', time_offset_min: 362 },
      { label: 'T5', content: "Ha, that's fun. Alright, let's hang out!", time_offset_min: 365 },
    ],
  },
];

// ============================================================
// Built-in test card
// ============================================================

function makeBuiltinTestCard() {
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: 'TestChar',
      description: 'A cheerful test character who loves coding and cats.',
      personality: 'Curious, energetic, slightly mischievous.',
      scenario: 'You are chatting with {{user}} in a cozy room.',
      first_mes: 'Hey there! Want to see my latest project?',
      mes_example: '<START>\n{{user}}: What do you like?\n{{char}}: I love cats and TypeScript!',
      system_prompt: 'You are TestChar, a cheerful developer.',
      post_history_instructions: 'Always stay in character.',
    },
  };
}

// ============================================================
// CLI parsing
// ============================================================

function parseArgs(argv: string[]): CLIArgs {
  const args: CLIArgs = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--card':
        args.cardPath = argv[++i];
        break;
      case '--output-dir':
        args.outputDir = argv[++i];
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--scenario':
        args.scenario = argv[++i];
        break;
      default:
        console.error(`Unknown argument: ${argv[i]}`);
        process.exit(1);
    }
  }
  return args;
}

// ============================================================
// Config loading
// ============================================================

function loadConfig(): LLMConfig | null {
  const s1BaseUrl = process.env.ALAN_S1_BASE_URL;
  const s1Model = process.env.ALAN_S1_MODEL;
  const s1ApiKey = process.env.ALAN_S1_API_KEY;
  const s2BaseUrl = process.env.ALAN_S2_BASE_URL;
  const s2Model = process.env.ALAN_S2_MODEL;
  const s2ApiKey = process.env.ALAN_S2_API_KEY;

  if (!s1BaseUrl || !s1Model || !s1ApiKey || !s2BaseUrl || !s2Model || !s2ApiKey) {
    return null;
  }

  const s1Format = (process.env.ALAN_S1_API_FORMAT === 'anthropic' ? 'anthropic' : 'openai') as 'anthropic' | 'openai';
  const s2Format = (process.env.ALAN_S2_API_FORMAT === 'anthropic' ? 'anthropic' : 'openai') as 'anthropic' | 'openai';

  return { s1BaseUrl, s1Model, s1ApiKey, s1Format, s2BaseUrl, s2Model, s2ApiKey, s2Format };
}

function printHelp(): void {
  console.error(`
Multi-turn E2E test runner — requires real LLM credentials.

Required environment variables:
  ALAN_S1_BASE_URL    System 1 LLM base URL
  ALAN_S1_MODEL       System 1 model name
  ALAN_S1_API_KEY     System 1 API key
  ALAN_S1_API_FORMAT  System 1 API format (anthropic|openai, default: openai)
  ALAN_S2_BASE_URL    System 2 LLM base URL
  ALAN_S2_MODEL       System 2 model name
  ALAN_S2_API_KEY     System 2 API key
  ALAN_S2_API_FORMAT  System 2 API format (anthropic|openai, default: openai)

Usage:
  npx tsx src/scripts/multi-turn-e2e.ts [options]

Options:
  --card <path>        Path to ST card JSON file (uses built-in TestChar if omitted)
  --output-dir <path>  Output directory (default: ./e2e-results)
  --dry-run            Validate config and card, skip LLM calls
  --scenario <id>      Run specific scenario only
                       Available: ${SCENARIOS.map(s => s.id).join(', ')}
`);
}

// ============================================================
// AlanConfig builder
// ============================================================

function buildAlanConfig(workspacePath: string, config: LLMConfig): AlanConfig {
  return {
    port: 0,
    workspace_path: workspacePath,
    system1_base_url: config.s1BaseUrl,
    system2_base_url: config.s2BaseUrl,
    system1_model: config.s1Model,
    system2_model: config.s2Model,
    s1_api_key: config.s1ApiKey,
    system1_api_format: config.s1Format,
    s2_api_key: config.s2ApiKey,
    system2_api_format: config.s2Format,
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'e2e-multi-turn',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_timeout_ms: parseInt(process.env.ALAN_S2_TIMEOUT_MS || '60000', 10),
    s2_max_tokens: 2000,
    character_language: 'en',
    debug_mode: true,
    behavior_kernel_entry_mode: 'canary',
  };
}

// ============================================================
// Scenario runner
// ============================================================

async function runScenario(
  engine: AlanEngine,
  scenario: Scenario,
  workspacePath: string,
  startTime: Date,
): Promise<TurnResult[]> {
  const results: TurnResult[] = [];
  const traceWriter = new TraceWriter(workspacePath);

  for (const turn of scenario.turns) {
    const timestamp = new Date(startTime.getTime() + turn.time_offset_min * 60_000);
    const event: CoordinatorEvent = {
      trigger: 'user_message',
      content: turn.content,
      timestamp: timestamp.toISOString(),
    };

    console.log(`  [${turn.label} +${turn.time_offset_min}m] User: ${turn.content}`);

    let reply: string | null = null;
    let trace: PipelineTraceRecord | null = null;
    const t0 = Date.now();

    try {
      const actionList = await engine.run(event);
      reply = actionList.reply ?? null;
    } catch (err) {
      console.error(`  [${turn.label}] LLM error: ${err instanceof Error ? err.message : String(err)}`);
    }

    const duration_ms = Date.now() - t0;

    // Get latest trace
    const traces = traceWriter.getRecent(1);
    trace = traces[0] ?? null;

    if (reply) {
      const preview = reply.length > 120 ? reply.slice(0, 120) + '...' : reply;
      console.log(`  [${turn.label}] Reply (${duration_ms}ms): ${preview}`);
    } else {
      console.log(`  [${turn.label}] No reply (${duration_ms}ms)`);
    }

    results.push({
      label: turn.label,
      user_content: turn.content,
      reply,
      trace,
      duration_ms,
    });
  }

  return results;
}

function getScenarioEndTime(startTime: Date, scenario: Scenario): Date {
  const maxOffsetMinutes = scenario.turns.reduce(
    (latest, turn) => Math.max(latest, turn.time_offset_min),
    0,
  );
  return new Date(startTime.getTime() + maxOffsetMinutes * 60_000);
}

// ============================================================
// Quality analysis
// ============================================================

function analyzeQuality(results: TurnResult[]): QualityReport {
  const withReply = results.filter(r => r.reply != null);
  const avgLength = withReply.reduce((sum, r) => sum + (r.reply?.length ?? 0), 0) / (withReply.length || 1);
  const avgLatency = results.reduce((sum, r) => sum + r.duration_ms, 0) / (results.length || 1);
  const emotionArc = results.map(r => r.trace?.emotion_after?.current?.joy ?? null);
  const problemTurns = results.filter(r => r.reply == null).map(r => r.label);

  return {
    total_turns: results.length,
    turns_with_reply: withReply.length,
    avg_reply_length: Math.round(avgLength),
    avg_latency_ms: Math.round(avgLatency),
    emotion_arc: emotionArc,
    problem_turns: problemTurns,
  };
}

// ============================================================
// Output formatting
// ============================================================

function formatDialogueMd(scenario: Scenario, results: TurnResult[]): string {
  const lines: string[] = [];
  lines.push(`# Scenario: ${scenario.name}`);
  lines.push('');
  lines.push('## Dialogue');
  lines.push('');

  for (const r of results) {
    const turn = scenario.turns.find(t => t.label === r.label)!;

    lines.push(`**User (${r.label}, +${turn.time_offset_min}m):** ${r.user_content}`);
    lines.push('');

    if (r.reply) {
      lines.push(`**Character (${r.label}):** ${r.reply}`);
    } else {
      lines.push(`**Character (${r.label}):** _[no reply]_`);
    }
    lines.push('');

    if (r.trace) {
      const s1 = r.trace.system1_output_raw;
      const decision = r.trace.decision;
      const emotionBefore = r.trace.emotion_before;
      const emotionAfter = r.trace.emotion_after;

      // S1 summary
      if (s1) {
        const parts: string[] = [];
        if (s1.event_classification?.importance != null) {
          parts.push(`importance=${s1.event_classification.importance}`);
        }
        if (s1.emotional_interpretation) {
          for (const [dim, val] of Object.entries(s1.emotional_interpretation)) {
            if (val !== 0) parts.push(`${dim}=${val > 0 ? '+' : ''}${val}`);
          }
        }
        if (parts.length > 0) {
          lines.push(`> **S1**: ${parts.join(', ')}`);
        }
      }

      // Decision / planner
      if (decision) {
        lines.push(`> **Decision**: ${decision}`);
      }

      // Emotion arc (using joy as proxy for valence)
      if (emotionBefore && emotionAfter) {
        const joyBefore = emotionBefore.current?.joy ?? 0;
        const joyAfter = emotionAfter.current?.joy ?? 0;
        const sadBefore = emotionBefore.current?.sadness ?? 0;
        const sadAfter = emotionAfter.current?.sadness ?? 0;
        lines.push(`> **Emotion**: joy ${joyBefore.toFixed(2)} → ${joyAfter.toFixed(2)}, sadness ${sadBefore.toFixed(2)} → ${sadAfter.toFixed(2)}`);
      }
    }

    lines.push('');
    lines.push('---');
    lines.push('');
  }

  // Quality report
  const quality = analyzeQuality(results);
  lines.push('## Quality Report');
  lines.push('');
  lines.push(`- Turns with reply: ${quality.turns_with_reply}/${quality.total_turns}`);
  lines.push(`- Average reply length: ${quality.avg_reply_length} chars`);
  lines.push(`- Average latency: ${quality.avg_latency_ms} ms`);
  lines.push(`- Emotion arc: [${quality.emotion_arc.map(v => v != null ? v.toFixed(2) : 'null').join(', ')}]`);

  if (quality.problem_turns.length > 0) {
    lines.push(`- Problem turns: ${quality.problem_turns.join(', ')}`);
  } else {
    lines.push('- Problem turns: none');
  }

  lines.push('');
  return lines.join('\n');
}

// ============================================================
// Main
// ============================================================

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();

  if (!config) {
    printHelp();
    process.exit(1);
  }

  const outputDir = args.outputDir ?? './e2e-results';
  fs.mkdirSync(outputDir, { recursive: true });

  console.log('=== Multi-turn E2E Test Runner ===');
  console.log(`  S1: ${config.s1Model} @ ${config.s1BaseUrl} (${config.s1Format})`);
  console.log(`  S2: ${config.s2Model} @ ${config.s2BaseUrl} (${config.s2Format})`);
  console.log(`  Output: ${path.resolve(outputDir)}`);
  console.log('');

  const workspacePath = createTempWorkspace('alan-e2e-multi-');
  console.log(`  Workspace: ${workspacePath}`);

  try {
    // Import card
    if (args.cardPath) {
      if (!fs.existsSync(args.cardPath)) {
        console.error(`Card file not found: ${args.cardPath}`);
        process.exit(1);
      }
      console.log(`  Card: ${args.cardPath}`);
      await importCard(args.cardPath, workspacePath);
    } else {
      const cardPath = path.join(workspacePath, 'builtin-card.json');
      fs.writeFileSync(cardPath, JSON.stringify(makeBuiltinTestCard()), 'utf-8');
      console.log('  Card: built-in TestChar');
      await importCard(cardPath, workspacePath);
    }

    console.log('  Card imported successfully.');

    if (args.dryRun) {
      console.log('');
      console.log('Dry run complete — config valid, card imported successfully.');
      return;
    }

    const engine = new AlanEngine(buildAlanConfig(workspacePath, config));

    const scenarios = args.scenario
      ? SCENARIOS.filter(s => s.id === args.scenario)
      : SCENARIOS;

    if (scenarios.length === 0) {
      console.error(`Unknown scenario: ${args.scenario}`);
      console.error(`Available: ${SCENARIOS.map(s => s.id).join(', ')}`);
      process.exit(1);
    }

    console.log(`  Scenarios: ${scenarios.map(s => s.id).join(', ')}`);
    console.log('');

    let nextScenarioStartFloor: Date | null = null;

    for (const scenario of scenarios) {
      console.log(`--- Running scenario: ${scenario.name} (${scenario.turns.length} turns) ---`);
      const now = new Date();
      const startTime: Date = nextScenarioStartFloor == null
        ? now
        : new Date(Math.max(now.getTime(), nextScenarioStartFloor.getTime()));
      const results = await runScenario(engine, scenario, workspacePath, startTime);
      nextScenarioStartFloor = new Date(
        getScenarioEndTime(startTime, scenario).getTime() + 1,
      );

      // Write dialogue MD
      const md = formatDialogueMd(scenario, results);
      const mdPath = path.join(outputDir, `${scenario.id}-dialogue.md`);
      fs.writeFileSync(mdPath, md, 'utf-8');

      // Write traces JSON
      const jsonPath = path.join(outputDir, `${scenario.id}-traces.json`);
      fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf-8');

      // Print quality summary
      const quality = analyzeQuality(results);
      console.log('');
      console.log(`  Summary for "${scenario.name}":`);
      console.log(`    Turns with reply: ${quality.turns_with_reply}/${quality.total_turns}`);
      console.log(`    Avg reply length: ${quality.avg_reply_length} chars`);
      console.log(`    Avg latency:      ${quality.avg_latency_ms} ms`);
      console.log(`    Emotion arc:      [${quality.emotion_arc.map(v => v != null ? v.toFixed(2) : 'null').join(', ')}]`);
      if (quality.problem_turns.length > 0) {
        console.log(`    Problem turns:    ${quality.problem_turns.join(', ')}`);
      }
      console.log(`    Dialogue MD:      ${mdPath}`);
      console.log(`    Traces JSON:      ${jsonPath}`);
      console.log('');
    }

    console.log('=== All scenarios complete ===');
  } finally {
    removeTempWorkspace(workspacePath);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
