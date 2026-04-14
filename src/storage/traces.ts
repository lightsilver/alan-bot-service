/**
 * TraceWriter — append pipeline trace records as JSONL in workspace internal/.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Action, BehaviorDecision, CoordinatorMetrics, TriggerType } from '../types/actions.js';
import type { DebugCapabilityLevel, DebugRunKind, TraceStageEnvelope } from '../types/debug.js';
import type { EmotionSnapshot, ImpulseResult, System1Output } from '../types/index.js';
import type { BehaviorKernelEntryAudit } from '../behavior/entry-guard.js';
import type { GoalAuditEntry, GoalStack } from '../goals/runtime.js';
import type { BehaviorPublicLifeBridgeResult } from '../server/behavior-public-life-bridge.js';
import { pushDebugTraceLog } from '../server/debug-trace-log-buffer.js';
import { appendSyntheticRawProcessLog } from '../server/raw-process-log-buffer.js';

export interface TraceWIScore {
  id: string;
  text: number;
  semantic: number;
  state: number;
  temporal: number;
  combined: number;
}

/** Max size (in bytes) for any single prompt field in a trace record. */
const MAX_PROMPT_BYTES = 100_000;

function truncatePrompt(value: TracePromptMessages): TracePromptMessages {
  const json = JSON.stringify(value);
  if (json.length <= MAX_PROMPT_BYTES) return value;
  // Truncate the system prompt and message contents individually
  const truncated: TracePromptMessages = {
    system: value.system.length > MAX_PROMPT_BYTES / 2
      ? value.system.slice(0, MAX_PROMPT_BYTES / 2) + '...[TRUNCATED]'
      : value.system,
    messages: value.messages.map(m => ({
      role: m.role,
      content: m.content.length > MAX_PROMPT_BYTES / 4
        ? m.content.slice(0, MAX_PROMPT_BYTES / 4) + '...[TRUNCATED]'
        : m.content,
    })),
  };
  return truncated;
}

function truncateString(value: string): string {
  if (value.length <= MAX_PROMPT_BYTES) return value;
  return value.slice(0, MAX_PROMPT_BYTES) + '...[TRUNCATED]';
}

export interface TracePromptMessages {
  system: string;
  messages: Array<{ role: string; content: string }>;
}

export interface PipelineTraceRecord {
  trace_id: string;
  timestamp: string;
  trace_version?: number;
  run_kind?: DebugRunKind;
  debug_capability_level?: DebugCapabilityLevel;
  stage_envelope?: TraceStageEnvelope;
  event: {
    trigger: TriggerType;
    content: string;
    metadata?: Record<string, unknown>;
  };
  decision: BehaviorDecision;
  actions: Action[];
  action_types: string[];
  impulse: ImpulseResult;
  emotion_before: EmotionSnapshot;
  emotion_after: EmotionSnapshot;
  system1_output_raw: System1Output;
  /** Full S1 input prompt (system + messages) */
  s1_input?: TracePromptMessages;
  /** Full S2 input prompt (system + messages) */
  s2_input?: TracePromptMessages;
  /** Full S2 output (raw reply text) */
  s2_output?: string;
  wi: {
    total_entries: number;
    candidate_ids: string[];
    activated_ids: string[];
    candidate_scores: TraceWIScore[];
  };
  fault_injection: {
    enabled: boolean;
    applied: string[];
  };
  metrics: CoordinatorMetrics;
  reply: string | null;
  kernel_entry?: BehaviorKernelEntryAudit;
  goal_runtime?: {
    user_id: string;
    before: GoalStack;
    after: GoalStack;
    switched_to_baseline: boolean;
    secondary_disabled: boolean;
    transition?: GoalAuditEntry;
  };
  public_life_bridge?: BehaviorPublicLifeBridgeResult;
}

export class TraceWriter {
  private internalDir: string;
  private traceFilePath: string;

  constructor(workspacePath: string) {
    this.internalDir = path.join(workspacePath, 'internal');
    this.traceFilePath = path.join(this.internalDir, 'debug-traces.jsonl');
    fs.mkdirSync(this.internalDir, { recursive: true });
  }

  private serialize(record: PipelineTraceRecord): string {
    const toWrite = { ...record };
    if (toWrite.s1_input) toWrite.s1_input = truncatePrompt(toWrite.s1_input);
    if (toWrite.s2_input) toWrite.s2_input = truncatePrompt(toWrite.s2_input);
    if (toWrite.s2_output) toWrite.s2_output = truncateString(toWrite.s2_output);
    return JSON.stringify(toWrite);
  }

  write(record: PipelineTraceRecord): void {
    fs.mkdirSync(this.internalDir, { recursive: true });
    fs.appendFileSync(this.traceFilePath, `${this.serialize(record)}\n`);
    pushDebugTraceLog({
      timestamp: record.timestamp,
      level: 'info',
      trace_id: record.trace_id,
      stage: 'event',
      message: 'Pipeline event recorded',
      data: {
        trigger: record.event.trigger,
        run_kind: record.run_kind,
        debug_capability_level: record.debug_capability_level,
      },
    });
    pushDebugTraceLog({
      timestamp: record.timestamp,
      level: 'info',
      trace_id: record.trace_id,
      stage: 'wi',
      message: 'World info resolution captured',
      data: {
        total_entries: record.wi.total_entries,
        candidate_count: record.wi.candidate_ids.length,
        activated_count: record.wi.activated_ids.length,
      },
    });
    pushDebugTraceLog({
      timestamp: record.timestamp,
      level: 'info',
      trace_id: record.trace_id,
      stage: 'decision',
      message: 'Behavior decision completed',
      data: {
        decision: record.decision,
        action_types: record.action_types,
      },
    });
    pushDebugTraceLog({
      timestamp: record.timestamp,
      level: 'info',
      trace_id: record.trace_id,
      stage: 'reply',
      message: 'Reply assembled',
      data: {
        has_s1_input: Boolean(record.s1_input),
        has_s2_input: Boolean(record.s2_input),
        reply_chars: record.reply?.length ?? 0,
      },
    });
    appendSyntheticRawProcessLog({
      stream: 'stdout',
      text:
        `[debug-trace] trace_id=${record.trace_id} stage=event ` +
        `trigger=${record.event.trigger} decision=${record.decision}`,
    });
    appendSyntheticRawProcessLog({
      stream: 'stdout',
      text:
        `[debug-trace] trace_id=${record.trace_id} stage=wi ` +
        `candidate_count=${record.wi.candidate_ids.length} ` +
        `activated_count=${record.wi.activated_ids.length} ` +
        `wi_expansion_count=${Array.isArray(record.system1_output_raw?.wi_expansion) ? record.system1_output_raw.wi_expansion.length : 0}`,
    });
    appendSyntheticRawProcessLog({
      stream: 'stdout',
      text:
        `[debug-trace] trace_id=${record.trace_id} stage=reply ` +
        `reply_chars=${record.reply?.length ?? 0} ` +
        `has_s1_input=${record.s1_input ? 'true' : 'false'} ` +
        `has_s2_input=${record.s2_input ? 'true' : 'false'}`,
    });
  }

  patchById(traceId: string, patch: Partial<PipelineTraceRecord>): boolean {
    if (!traceId || !fs.existsSync(this.traceFilePath)) return false;
    const content = fs.readFileSync(this.traceFilePath, 'utf-8');
    if (!content.trim()) return false;

    const lines = content.split('\n');
    let patched = false;
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]?.trim();
      if (!line) continue;
      try {
        const record = JSON.parse(line) as PipelineTraceRecord;
        if (record.trace_id !== traceId) continue;
        lines[i] = this.serialize({
          ...record,
          ...patch,
        } as PipelineTraceRecord);
        patched = true;
        break;
      } catch {
        // Ignore malformed JSONL lines.
      }
    }

    if (!patched) return false;
    const next = lines.filter((line, index, arr) => line.length > 0 || index < arr.length - 1).join('\n');
    fs.writeFileSync(this.traceFilePath, next.endsWith('\n') ? next : `${next}\n`);
    return true;
  }

  getRecent(n: number): PipelineTraceRecord[] {
    const safeN = Number.isFinite(n) ? Math.max(1, Math.min(200, Math.trunc(n))) : 20;
    if (!fs.existsSync(this.traceFilePath)) return [];
    const content = fs.readFileSync(this.traceFilePath, 'utf-8').trim();
    if (!content) return [];

    const lines = content.split('\n');
    const traces: PipelineTraceRecord[] = [];
    for (let i = lines.length - 1; i >= 0 && traces.length < safeN; i--) {
      try {
        traces.push(JSON.parse(lines[i]) as PipelineTraceRecord);
      } catch {
        // Ignore malformed JSONL lines.
      }
    }
    return traces;
  }

  getById(traceId: string): PipelineTraceRecord | null {
    if (!traceId || !fs.existsSync(this.traceFilePath)) return null;
    const content = fs.readFileSync(this.traceFilePath, 'utf-8').trim();
    if (!content) return null;

    const lines = content.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const record = JSON.parse(lines[i]) as PipelineTraceRecord;
        if (record.trace_id === traceId) return record;
      } catch {
        // Ignore malformed JSONL lines.
      }
    }
    return null;
  }
}
