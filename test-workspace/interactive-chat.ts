/**
 * Interactive REPL for chatting with a character and observing all 3 messaging
 * features (segmentation, merging, proactive scheduling) in real time.
 *
 * Usage:
 *   npx tsx test-workspace/interactive-chat.ts
 *
 * Environment variables (same as launch.ts, plus):
 *   ALAN_PROACTIVE=1              — enable proactive mode (default off)
 *   ALAN_PROACTIVE_BASE_MINUTES=2 — faster ticks for testing
 *
 * Commands:
 *   <text>       — send as user message
 *   !status      — show emotion / impulse / scheduler state
 *   !proactive   — force a proactive tick immediately
 *   Ctrl+C       — quit
 */

import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { importCard } from '../src/card-import/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspacePath = path.join(__dirname, 'data');
const cardPath = path.join(__dirname, 'test-card.json');

// ── Env vars (before dynamic import) ─────────────────────────
process.env.ALAN_PORT = '7099';
process.env.ALAN_WORKSPACE = workspacePath;
process.env.ALAN_S1_BASE_URL  ??= 'https://coding.dashscope.aliyuncs.com/apps/anthropic';
process.env.ALAN_S2_BASE_URL  ??= 'https://coding.dashscope.aliyuncs.com/apps/anthropic';
process.env.ALAN_S1_MODEL     ??= 'glm-4.7';
process.env.ALAN_S2_MODEL     ??= 'MiniMax-M2.5';
process.env.ALAN_S1_API_KEY   ??= 'sk-sp-2b91f8df849d4a17a51269d2901aef6b';
process.env.ALAN_S2_API_KEY   ??= 'sk-sp-2b91f8df849d4a17a51269d2901aef6b';
process.env.ALAN_EMBEDDING_URL     ??= 'https://api.siliconflow.cn';
process.env.ALAN_EMBEDDING_API_KEY ??= 'sk-qylxcddwteqbqdmptzhtxhqlgyhmcgwlszaybqibwcpeatsd';
process.env.ALAN_EMBEDDING_MODEL   ??= 'Qwen/Qwen3-Embedding-4B';
process.env.ALAN_CHARACTER_LANGUAGE ??= 'zh';
process.env.ALAN_S2_MAX_TOKENS     ??= '2000';
process.env.ALAN_FIRE_THRESHOLD    ??= '0.3';

const proactiveEnabled = process.env.ALAN_PROACTIVE === '1';
const proactiveBaseMinutes = Number(process.env.ALAN_PROACTIVE_BASE_MINUTES) || 2;

// When proactive is enabled, set a dummy event bus URL so the scheduler starts.
// We intercept fetch below to handle heartbeat/events without a real server.
if (proactiveEnabled) {
  process.env.ALAN_EVENT_BUS_URL = 'http://localhost:19900';
  process.env.ALAN_PROACTIVE_BASE_MINUTES = String(proactiveBaseMinutes);
}

// ── Colours (ANSI) ───────────────────────────────────────────
const C = {
  reset: '\x1b[0m',
  dim:   '\x1b[2m',
  bold:  '\x1b[1m',
  cyan:  '\x1b[36m',
  green: '\x1b[32m',
  yellow:'\x1b[33m',
  magenta:'\x1b[35m',
  red:   '\x1b[31m',
  blue:  '\x1b[34m',
};

// ── Types ────────────────────────────────────────────────────
import type { ActionList } from '../src/coordinator/types.js';
import type { AlanEngine } from '../src/server/engine.js';

let engine: AlanEngine;
let lastResult: ActionList | null = null;

// ── Proactive fetch intercept ────────────────────────────────
// When proactive mode is on, fake event-bus responses so the scheduler
// can run without a real server.
if (proactiveEnabled) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

    // Heartbeat → 200 OK
    if (url.includes('localhost:19900') && url.includes('heartbeat')) {
      return new Response('OK', { status: 200 });
    }
    // Event poll → empty array
    if (url.includes('localhost:19900') && url.includes('/events')) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    // Agent register → 200 OK
    if (url.includes('localhost:19900') && url.includes('/agents/register')) {
      return new Response('OK', { status: 200 });
    }
    return realFetch(input, init);
  };
}

// ── Display helpers ──────────────────────────────────────────

function printDiagnostics(result: ActionList): void {
  const { decision, reply, segments, delivery_mode, impulse, emotion } = result;

  // Reply text
  console.log(`\n${C.green}${C.bold}[Reply]${C.reset} ${reply ?? '(no reply — suppressed)'}`);

  // Segments
  if (segments && segments.length > 0) {
    console.log(`${C.cyan}[Segments]${C.reset} ${segments.length} part(s), mode: ${C.bold}${delivery_mode}${C.reset}`);
    for (const seg of segments) {
      const delayStr = seg.delay_ms === 0 ? 'immediate' : `+${seg.delay_ms}ms`;
      console.log(`  ${C.dim}${delayStr}${C.reset}  ${seg.content.slice(0, 60)}${seg.content.length > 60 ? '...' : ''}`);
    }
  }

  // Decision + impulse
  const fireIcon = impulse.fired ? `${C.red}FIRED${C.reset}` : `${C.dim}suppressed${C.reset}`;
  console.log(`${C.yellow}[Impulse]${C.reset} value=${impulse.value.toFixed(3)} threshold=${impulse.fire_threshold} ${fireIcon}  decision=${decision}`);

  // Emotion snapshot
  const em = emotion.current;
  const dims = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'] as const;
  const bars = dims.map(d => {
    const v = em[d];
    const filled = Math.round(v * 10);
    const bar = '\u2588'.repeat(filled) + '\u2591'.repeat(10 - filled);
    return `${d.padEnd(8)} ${bar} ${v.toFixed(2)}`;
  }).join('\n  ');
  console.log(`${C.magenta}[Emotion]${C.reset}\n  ${bars}`);

  // Proactive scheduler
  const sched = (engine as unknown as { proactiveScheduler?: { lastScheduledMs?: number } }).proactiveScheduler;
  if (sched?.lastScheduledMs) {
    const mins = (sched.lastScheduledMs / 60_000).toFixed(1);
    console.log(`${C.blue}[Proactive]${C.reset} next check in ~${mins} min`);
  }
  console.log();
}

function printStatus(): void {
  if (!lastResult) {
    console.log(`${C.dim}No messages exchanged yet.${C.reset}\n`);
    return;
  }
  printDiagnostics(lastResult);
}

// ── Main ─────────────────────────────────────────────────────

async function main() {
  // Step 1: Import card
  console.log(`${C.cyan}[launch]${C.reset} Importing card...`);
  const result = await importCard(cardPath, workspacePath, {
    embeddingConfig: {
      baseUrl: process.env.ALAN_EMBEDDING_URL!,
      apiKey: process.env.ALAN_EMBEDDING_API_KEY,
      model: process.env.ALAN_EMBEDDING_MODEL,
    },
  });
  console.log(`${C.cyan}[launch]${C.reset} Card imported: ${result.detected_language}, ${result.wi_count} WI entries`);

  // Step 2: Dynamic import (picks up env vars set above)
  const { loadConfig } = await import('../src/server/config.js');
  const { AlanEngine } = await import('../src/server/engine.js');

  const config = loadConfig();
  engine = new AlanEngine(config);

  console.log(`${C.green}${C.bold}Alan Interactive Chat${C.reset}`);
  console.log(`${C.dim}Type a message to chat. Commands: !status  !proactive  Ctrl+C to quit${C.reset}`);
  if (proactiveEnabled) {
    console.log(`${C.blue}Proactive mode ON${C.reset} (base ${proactiveBaseMinutes} min)`);
  }
  console.log();

  // Step 3: REPL
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: `${C.bold}you>${C.reset} `,
  });

  rl.prompt();

  rl.on('line', async (line: string) => {
    const input = line.trim();
    if (!input) { rl.prompt(); return; }

    if (input === '!status') {
      printStatus();
      rl.prompt();
      return;
    }

    if (input === '!proactive') {
      if (!proactiveEnabled) {
        console.log(`${C.dim}Proactive mode is off. Set ALAN_PROACTIVE=1 to enable.${C.reset}\n`);
        rl.prompt();
        return;
      }
      console.log(`${C.blue}[proactive]${C.reset} Forcing proactive tick (time_passage)...`);
      try {
        const proactiveResult = await engine.run({
          trigger: 'heartbeat',
          content: '[时间流逝]',
          timestamp: new Date().toISOString(),
        });
        lastResult = proactiveResult;
        printDiagnostics(proactiveResult);
      } catch (err) {
        console.error(`${C.red}[error]${C.reset} Proactive tick failed:`, err);
      }
      rl.prompt();
      return;
    }

    // Regular chat message
    try {
      const chatResult = await engine.inbox.submit({
        trigger: 'user_message',
        content: input,
        timestamp: new Date().toISOString(),
      });
      lastResult = chatResult;
      printDiagnostics(chatResult);
    } catch (err) {
      console.error(`${C.red}[error]${C.reset}`, err);
    }
    rl.prompt();
  });

  rl.on('close', () => {
    console.log(`\n${C.dim}Bye!${C.reset}`);
    engine.destroy();
    process.exit(0);
  });
}

main().catch(err => {
  console.error('[interactive-chat] Fatal:', err);
  process.exit(1);
});
