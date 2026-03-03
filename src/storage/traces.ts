/**
 * TraceWriter — append pipeline trace records as JSONL in workspace internal/.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Action, BehaviorDecision, CoordinatorMetrics, TriggerType } from '../types/actions.js';
import type { EmotionSnapshot, ImpulseResult, System1Output } from '../types/index.js';

export interface TraceWIScore {
  id: string;
  text: number;
  semantic: number;
  state: number;
  temporal: number;
  combined: number;
}

export interface PipelineTraceRecord {
  trace_id: string;
  timestamp: string;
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
}

export class TraceWriter {
  private internalDir: string;
  private traceFilePath: string;

  constructor(workspacePath: string) {
    this.internalDir = path.join(workspacePath, 'internal');
    this.traceFilePath = path.join(this.internalDir, 'debug-traces.jsonl');
    fs.mkdirSync(this.internalDir, { recursive: true });
  }

  write(record: PipelineTraceRecord): void {
    fs.mkdirSync(this.internalDir, { recursive: true });
    fs.appendFileSync(this.traceFilePath, `${JSON.stringify(record)}\n`);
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
