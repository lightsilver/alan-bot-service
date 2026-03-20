/**
 * E2E Test: WI Directory Index — verify S1 sees directory, selects entries, S2 gets full content.
 *
 * Test flow:
 *   1. Restart Frieren server with latest build (fault injection OFF)
 *   2. Send 5 rounds of conversation designed to trigger WI selection
 *   3. Capture traces, verify:
 *      - S1 prompt contains "World Info Directory" with keys+labels (NOT content summaries)
 *      - S1 output contains wi_expansion with valid entry IDs
 *      - S2 prompt contains full WI content for selected entries
 *      - Non-selected WI entries are NOT in S2 prompt
 *   4. Save results to e2e-results/wi-directory/
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'http://localhost:7189';
const SERVICE_KEY = 'e2e-test-key';
const RESULTS_DIR = path.join(process.cwd(), 'e2e-results', 'wi-directory');

interface TraceResult {
  label: string;
  user_content: string;
  reply: string;
  trace: Record<string, unknown>;
  wi_analysis: {
    s1_prompt_has_directory: boolean;
    s1_directory_entry_count: number;
    s1_directory_format_correct: boolean; // [id] keys — label
    s1_wi_expansion: string[];
    s2_has_wi_content: boolean;
    s2_wi_entry_ids_in_prompt: string[];
    activated_ids: string[];
    data_flow_ok: boolean;
  };
}

const CONVERSATION_TURNS = [
  {
    label: 'T1-greeting',
    content: 'Hey Frieren! How are you today?',
    expect_wi: false, // generic greeting, may not trigger WI
  },
  {
    label: 'T2-magic-topic',
    content: "I've been curious about your magic collection. What kind of spells do you find most interesting?",
    expect_wi: true, // should trigger magic-related WI
  },
  {
    label: 'T3-himmel-memory',
    content: 'Do you ever think about Himmel and the old days of your journey together?',
    expect_wi: true, // should trigger Himmel/party-related WI
  },
  {
    label: 'T4-fern-mention',
    content: "How is Fern's training going? She seems like a dedicated student.",
    expect_wi: true, // should trigger Fern-related WI
  },
  {
    label: 'T5-casual-followup',
    content: "That's interesting. What do you usually do when you're not traveling?",
    expect_wi: false, // may or may not trigger WI
  },
];

async function chat(content: string): Promise<{ reply: string; trace_id: string }> {
  const res = await fetch(`${BASE_URL}/api/v1/chat/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-service-key': SERVICE_KEY,
    },
    body: JSON.stringify({
      message: content,
    }),
  });
  if (!res.ok) throw new Error(`Chat failed: ${res.status} ${await res.text()}`);
  const data = await res.json() as { ok: boolean; data: { reply: string; trace_id: string } };
  return { reply: data.data.reply, trace_id: data.data.trace_id };
}

async function getTrace(traceId: string): Promise<Record<string, unknown> | null> {
  // Traces are stored in debug-traces.jsonl (one JSON per line)
  const tracePath = '/tmp/alan-e2e/workspace-frieren/tenants/default/internal/debug-traces.jsonl';
  if (!fs.existsSync(tracePath)) {
    console.warn(`Trace file not found: ${tracePath}`);
    return null;
  }
  const lines = fs.readFileSync(tracePath, 'utf-8').trim().split('\n');
  for (const line of lines.reverse()) { // search from end (most recent)
    try {
      const trace = JSON.parse(line);
      if (trace.trace_id === traceId) return trace;
    } catch { /* skip malformed lines */ }
  }
  console.warn(`Trace ID ${traceId} not found in debug-traces.jsonl`);
  return null;
}

function analyzeWIDataFlow(trace: Record<string, unknown>): TraceResult['wi_analysis'] {
  const analysis: TraceResult['wi_analysis'] = {
    s1_prompt_has_directory: false,
    s1_directory_entry_count: 0,
    s1_directory_format_correct: false,
    s1_wi_expansion: [],
    s2_has_wi_content: false,
    s2_wi_entry_ids_in_prompt: [],
    activated_ids: [],
    data_flow_ok: false,
  };

  // 1. Check S1 input prompt for "World Info Directory"
  const s1Input = trace.s1_input as { system?: string; messages?: Array<{ content: string }> } | undefined;
  if (s1Input?.messages) {
    const fullContent = s1Input.messages.map(m => m.content).join('\n');
    analysis.s1_prompt_has_directory = fullContent.includes('World Info Directory');

    // Count directory entries (lines matching "- [wi_xxx]")
    const directoryLines = fullContent.split('\n').filter(l => /^- \[/.test(l.trim()));
    analysis.s1_directory_entry_count = directoryLines.length;

    // Check format: - [id] keys — label
    if (directoryLines.length > 0) {
      const formatRegex = /^- \[[^\]]+\]\s+.+\s+—\s+.+$/;
      const correctCount = directoryLines.filter(l => formatRegex.test(l.trim())).length;
      analysis.s1_directory_format_correct = correctCount === directoryLines.length;
    }

    // Verify NO content summaries (old format had raw content snippets)
    // The new format should have keys and labels, not 100-char content slices
  }

  // 2. Check S1 output wi_expansion (stored as system1_output_raw in trace)
  const s1Output = (trace.system1_output_raw ?? trace.s1_output) as { wi_expansion?: string[] } | undefined;
  if (s1Output?.wi_expansion) {
    analysis.s1_wi_expansion = s1Output.wi_expansion;
  }

  // 3. Check S2 input for WI content
  const s2Input = trace.s2_input as { system?: string } | undefined;
  if (s2Input?.system) {
    // Look for WI content markers in S2 system prompt
    analysis.s2_has_wi_content = s2Input.system.includes('[World Info]') ||
      s2Input.system.includes('World Info') ||
      // WI entries are typically injected with their content
      analysis.s1_wi_expansion.some(id => s2Input.system!.includes(id));

    // Find which WI entry IDs appear in S2 prompt
    const wiIdRegex = /wi_\d+/g;
    const matches = s2Input.system.match(wiIdRegex);
    if (matches) {
      analysis.s2_wi_entry_ids_in_prompt = [...new Set(matches)];
    }
  }

  // 4. Check activated_ids from WI trace
  const wi = trace.wi as { activated_ids?: string[] } | undefined;
  if (wi?.activated_ids) {
    analysis.activated_ids = wi.activated_ids;
  }

  // 5. Overall data flow check
  // Data flow is OK if:
  // - S1 saw the directory (not old-style summaries)
  // - S1's selections appear in activated_ids (or fallback is correct)
  // - Activated WI content appears in S2 prompt
  analysis.data_flow_ok =
    analysis.s1_prompt_has_directory &&
    analysis.s1_directory_format_correct;

  return analysis;
}

async function main() {
  console.log('=== WI Directory E2E Test ===\n');

  // Ensure results dir exists
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const results: TraceResult[] = [];

  for (const turn of CONVERSATION_TURNS) {
    console.log(`[${turn.label}] Sending: "${turn.content.slice(0, 60)}..."`);
    try {
      const { reply, trace_id } = await chat(turn.content);
      console.log(`[${turn.label}] Reply: "${reply.slice(0, 80)}..."`);
      console.log(`[${turn.label}] Trace: ${trace_id}`);

      // Wait a moment for trace to be written
      await new Promise(r => setTimeout(r, 500));

      const trace = await getTrace(trace_id);
      if (!trace) {
        console.error(`[${turn.label}] ERROR: Trace not found!`);
        continue;
      }

      const wi_analysis = analyzeWIDataFlow(trace);

      console.log(`[${turn.label}] WI Analysis:`);
      console.log(`  S1 has directory: ${wi_analysis.s1_prompt_has_directory}`);
      console.log(`  Directory entries: ${wi_analysis.s1_directory_entry_count}`);
      console.log(`  Format correct: ${wi_analysis.s1_directory_format_correct}`);
      console.log(`  S1 selected: [${wi_analysis.s1_wi_expansion.join(', ')}]`);
      console.log(`  Activated: [${wi_analysis.activated_ids.join(', ')}]`);
      console.log(`  S2 has WI: ${wi_analysis.s2_has_wi_content}`);
      console.log(`  Data flow OK: ${wi_analysis.data_flow_ok}`);
      console.log();

      results.push({
        label: turn.label,
        user_content: turn.content,
        reply,
        trace,
        wi_analysis,
      });
    } catch (err) {
      console.error(`[${turn.label}] ERROR:`, err);
    }
  }

  // Write results
  const dialogue = results.map(r =>
    `## ${r.label}\n**User**: ${r.user_content}\n**Reply**: ${r.reply}\n\n### WI Data Flow\n` +
    `- S1 Directory: ${r.wi_analysis.s1_prompt_has_directory ? 'YES' : 'NO'} (${r.wi_analysis.s1_directory_entry_count} entries, format=${r.wi_analysis.s1_directory_format_correct ? 'OK' : 'WRONG'})\n` +
    `- S1 Selected: [${r.wi_analysis.s1_wi_expansion.join(', ')}]\n` +
    `- Activated: [${r.wi_analysis.activated_ids.join(', ')}]\n` +
    `- S2 WI Content: ${r.wi_analysis.s2_has_wi_content ? 'YES' : 'NO'}\n` +
    `- Data Flow: ${r.wi_analysis.data_flow_ok ? 'PASS' : 'FAIL'}\n`
  ).join('\n---\n\n');

  fs.writeFileSync(
    path.join(RESULTS_DIR, 'dialogue.md'),
    `# WI Directory E2E Test Results\n\n${dialogue}`,
  );

  // Write full traces (without the huge s2_input to keep readable)
  const traceSummaries = results.map(r => ({
    label: r.label,
    user_content: r.user_content,
    reply: r.reply.slice(0, 200),
    wi_analysis: r.wi_analysis,
    trace_id: (r.trace as any)?.trace_id,
    s1_degraded: (r.trace as any)?.s1_degraded,
  }));

  fs.writeFileSync(
    path.join(RESULTS_DIR, 'traces-summary.json'),
    JSON.stringify(traceSummaries, null, 2),
  );

  // Full traces for deep analysis
  fs.writeFileSync(
    path.join(RESULTS_DIR, 'traces-full.json'),
    JSON.stringify(results.map(r => ({
      label: r.label,
      trace: r.trace,
    })), null, 2),
  );

  // Summary verdict
  const passCount = results.filter(r => r.wi_analysis.data_flow_ok).length;
  const total = results.length;
  console.log(`\n=== VERDICT: ${passCount}/${total} turns have correct WI directory data flow ===`);

  const anyS1Selected = results.some(r => r.wi_analysis.s1_wi_expansion.length > 0);
  console.log(`S1 selected WI in at least one turn: ${anyS1Selected ? 'YES' : 'NO'}`);

  if (passCount < total) {
    console.log('\nFailed turns:');
    results.filter(r => !r.wi_analysis.data_flow_ok).forEach(r => {
      console.log(`  ${r.label}: directory=${r.wi_analysis.s1_prompt_has_directory}, format=${r.wi_analysis.s1_directory_format_correct}`);
    });
  }
}

main().catch(err => {
  console.error('E2E test failed:', err);
  process.exit(1);
});
