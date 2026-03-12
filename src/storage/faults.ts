/**
 * FaultInjectionStore — persist debug fault-injection flags in workspace/internal/.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { BehaviorDecision } from '../types/actions.js';

export interface FaultInjectionState {
  enabled: boolean;
  force_s1_degraded: boolean;
  force_s2_degraded: boolean;
  disable_wi: boolean;
  extra_latency_ms: number;
  force_decision: BehaviorDecision | null;
  force_reply_text: string | null;
}

export const DEFAULT_FAULTS: FaultInjectionState = {
  enabled: false,
  force_s1_degraded: false,
  force_s2_degraded: false,
  disable_wi: false,
  extra_latency_ms: 0,
  force_decision: null,
  force_reply_text: null,
};

function clampLatency(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(15_000, Math.trunc(v)));
}

function normalizeDecision(v: unknown): BehaviorDecision | null {
  if (v === 'reply' || v === 'hesitate' || v === 'suppress') return v;
  return null;
}

function normalizeText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeFaultInjectionState(
  input: Partial<FaultInjectionState>,
): FaultInjectionState {
  return {
    enabled: input.enabled === true,
    force_s1_degraded: input.force_s1_degraded === true,
    force_s2_degraded: input.force_s2_degraded === true,
    disable_wi: input.disable_wi === true,
    extra_latency_ms: clampLatency(input.extra_latency_ms ?? 0),
    force_decision: normalizeDecision(input.force_decision),
    force_reply_text: normalizeText(input.force_reply_text),
  };
}

export class FaultInjectionStore {
  private internalDir: string;
  private filePath: string;

  constructor(workspacePath: string) {
    this.internalDir = path.join(workspacePath, 'internal');
    this.filePath = path.join(this.internalDir, 'debug-faults.json');
    fs.mkdirSync(this.internalDir, { recursive: true });
  }

  get(): FaultInjectionState {
    if (!fs.existsSync(this.filePath)) return { ...DEFAULT_FAULTS };
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<FaultInjectionState>;
      return this.normalize(raw);
    } catch {
      return { ...DEFAULT_FAULTS };
    }
  }

  set(partial: Partial<FaultInjectionState>): FaultInjectionState {
    const next = this.normalize({ ...this.get(), ...partial });
    fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2), 'utf-8');
    return next;
  }

  reset(): FaultInjectionState {
    fs.writeFileSync(this.filePath, JSON.stringify(DEFAULT_FAULTS, null, 2), 'utf-8');
    return { ...DEFAULT_FAULTS };
  }

  private normalize(input: Partial<FaultInjectionState>): FaultInjectionState {
    return normalizeFaultInjectionState(input);
  }
}
