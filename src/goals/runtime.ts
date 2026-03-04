import fs from 'node:fs';
import path from 'node:path';
import type { TriggerType } from '../types/actions.js';

export type GoalSource = 'baseline' | 'mission';

export interface GoalStack {
  source: GoalSource;
  primary_goal_id: string;
  secondary_goal_id?: string;
}

export interface GoalCompletionEventCountRule {
  type: 'event_count';
  event: string;
  min_count: number;
}

export interface GoalCompletionPurchaseWithinDaysRule {
  type: 'purchase_within_days';
  days?: number;
}

export type GoalCompletionRule =
  | GoalCompletionEventCountRule
  | GoalCompletionPurchaseWithinDaysRule;

export interface GoalOnComplete {
  action?: 'switch_to_baseline' | 'disable_secondary' | 'none';
}

export interface GoalDefinition {
  id: string;
  enabled?: boolean;
  confidence_threshold?: number;
  completion?: GoalCompletionRule[];
  on_complete?: GoalOnComplete;
}

export interface GoalConfig {
  purchase_window_days?: number;
  baseline?: {
    primary_goal_id?: string;
    secondary_goal_id?: string;
  };
  goals?: Record<string, GoalDefinition>;
}

export interface GoalProgress {
  counts: Record<string, number>;
  last_purchase_at?: string;
  confidence: number;
  completed: boolean;
  updated_at: string;
}

export interface GoalUserState {
  active: GoalStack;
  mission?: {
    primary_goal_id: string;
    secondary_goal_id?: string;
  };
  progress: Record<string, GoalProgress>;
}

interface GoalStateFile {
  users: Record<string, GoalUserState>;
}

export interface GoalEvent {
  trigger: TriggerType;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface GoalApplyResult {
  active: GoalStack;
  switched_to_baseline: boolean;
  secondary_disabled: boolean;
}

const DEFAULT_BASELINE_GOAL = 'user_delight';
const DEFAULT_PURCHASE_WINDOW_DAYS = 7;

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  return value as Record<string, unknown>;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function safeParseJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

export function resolveGoalUserId(metadata?: Record<string, unknown>): string {
  const raw = metadata?.client_id;
  if (typeof raw !== 'string') return 'default';
  const normalized = raw.trim();
  return normalized.length > 0 ? normalized : 'default';
}

export class GoalRuntimeStore {
  private readonly configPath: string;
  private readonly statePath: string;
  private readonly extensionsPath: string;

  constructor(private readonly workspacePath: string) {
    this.configPath = path.join(workspacePath, 'internal', 'goals.json');
    this.statePath = path.join(workspacePath, 'internal', 'goals-state.json');
    this.extensionsPath = path.join(workspacePath, 'internal', 'extensions.json');
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
  }

  getUserState(userId: string): GoalUserState {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);
    this.saveState(state);
    return deepClone(entry);
  }

  setMission(
    userId: string,
    mission: { primary_goal_id: string; secondary_goal_id?: string },
  ): GoalUserState {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    entry.mission = {
      primary_goal_id: mission.primary_goal_id,
      secondary_goal_id: mission.secondary_goal_id,
    };
    entry.active = {
      source: 'mission',
      primary_goal_id: mission.primary_goal_id,
      secondary_goal_id: mission.secondary_goal_id,
    };

    this.saveState(state);
    return deepClone(entry);
  }

  clearMission(userId: string): GoalUserState {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    const baseline = this.resolveBaselineStack(config);
    entry.mission = undefined;
    entry.active = baseline;

    this.saveState(state);
    return deepClone(entry);
  }

  applyEvent(userId: string, event: GoalEvent): GoalApplyResult {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    const eventName = this.resolveEventName(event);
    const purchaseAt = this.resolvePurchaseAt(event);

    const activePrimary = entry.active.primary_goal_id;
    const activeSecondary = entry.active.secondary_goal_id;

    const primaryEval = this.updateAndEvaluateGoal(
      activePrimary,
      entry,
      eventName,
      purchaseAt,
      event.timestamp,
      config,
    );
    const secondaryEval = activeSecondary
      ? this.updateAndEvaluateGoal(
          activeSecondary,
          entry,
          eventName,
          purchaseAt,
          event.timestamp,
          config,
        )
      : null;

    let switchedToBaseline = false;
    let secondaryDisabled = false;

    if (entry.active.source === 'mission') {
      const primaryAction = this.getOnCompleteAction(config, activePrimary);
      if (primaryEval.completed && primaryAction === 'switch_to_baseline') {
        const baseline = this.resolveBaselineStack(config);
        entry.mission = undefined;
        entry.active = baseline;
        switchedToBaseline = true;
      } else if (activeSecondary && secondaryEval) {
        const secondaryAction = this.getOnCompleteAction(config, activeSecondary);
        if (secondaryEval.completed && secondaryAction === 'disable_secondary') {
          if (entry.mission) {
            entry.mission.secondary_goal_id = undefined;
          }
          entry.active.secondary_goal_id = undefined;
          secondaryDisabled = true;
        }
      }
    }

    this.saveState(state);
    return {
      active: deepClone(entry.active),
      switched_to_baseline: switchedToBaseline,
      secondary_disabled: secondaryDisabled,
    };
  }

  private resolveEventName(event: GoalEvent): string {
    const metaEvent = event.metadata?.goal_event;
    if (typeof metaEvent === 'string' && metaEvent.trim().length > 0) {
      return metaEvent.trim();
    }
    return event.trigger;
  }

  private resolvePurchaseAt(event: GoalEvent): string | undefined {
    const raw = event.metadata?.purchase_at;
    if (typeof raw === 'string' && raw.trim().length > 0) return raw;
    const eventName = event.metadata?.goal_event;
    if (eventName === 'purchase') return event.timestamp;
    return undefined;
  }

  private getOnCompleteAction(config: GoalConfig, goalId: string): NonNullable<GoalOnComplete['action']> {
    const action = config.goals?.[goalId]?.on_complete?.action;
    if (action === 'disable_secondary' || action === 'none') return action;
    return 'switch_to_baseline';
  }

  private updateAndEvaluateGoal(
    goalId: string,
    userState: GoalUserState,
    eventName: string,
    purchaseAt: string | undefined,
    nowIso: string,
    config: GoalConfig,
  ): GoalProgress {
    const prev = userState.progress[goalId] ?? {
      counts: {},
      confidence: 0,
      completed: false,
      updated_at: nowIso,
    };

    const next: GoalProgress = {
      counts: { ...prev.counts },
      last_purchase_at: prev.last_purchase_at,
      confidence: prev.confidence,
      completed: prev.completed,
      updated_at: nowIso,
    };

    next.counts[eventName] = (next.counts[eventName] ?? 0) + 1;
    if (purchaseAt) next.last_purchase_at = purchaseAt;

    const evaluated = this.evaluateGoal(goalId, next, nowIso, config);
    userState.progress[goalId] = evaluated;
    return evaluated;
  }

  private evaluateGoal(
    goalId: string,
    progress: GoalProgress,
    nowIso: string,
    config: GoalConfig,
  ): GoalProgress {
    const def = config.goals?.[goalId];
    if (!def || def.enabled === false) {
      return {
        ...progress,
        confidence: 0,
        completed: false,
      };
    }

    const threshold = def.confidence_threshold ?? 0.7;
    const rules = def.completion ?? [];
    if (rules.length === 0) {
      return {
        ...progress,
        confidence: 0,
        completed: false,
      };
    }

    const scores: number[] = [];
    for (const rule of rules) {
      if (rule.type === 'event_count') {
        const minCount = Math.max(1, Math.floor(rule.min_count || 1));
        const count = progress.counts[rule.event] ?? 0;
        scores.push(clamp01(count / minCount));
      } else if (rule.type === 'purchase_within_days') {
        const days = rule.days ?? config.purchase_window_days ?? DEFAULT_PURCHASE_WINDOW_DAYS;
        if (!progress.last_purchase_at) {
          scores.push(0);
        } else {
          const nowMs = new Date(nowIso).getTime();
          const purchaseMs = new Date(progress.last_purchase_at).getTime();
          if (!Number.isFinite(nowMs) || !Number.isFinite(purchaseMs) || purchaseMs > nowMs) {
            scores.push(0);
          } else {
            const diffDays = (nowMs - purchaseMs) / (24 * 60 * 60 * 1000);
            scores.push(diffDays <= days ? 1 : 0);
          }
        }
      }
    }

    const confidence = scores.length > 0 ? Math.min(...scores) : 0;
    return {
      ...progress,
      confidence,
      completed: confidence >= threshold,
    };
  }

  private ensureUserState(
    userId: string,
    config: GoalConfig,
    state: GoalStateFile,
  ): GoalUserState {
    const id = userId.trim() || 'default';
    const existing = state.users[id];
    if (existing) return existing;

    const baseline = this.resolveBaselineStack(config);
    const created: GoalUserState = {
      active: baseline,
      progress: {},
    };
    state.users[id] = created;
    return created;
  }

  private resolveBaselineStack(config: GoalConfig): GoalStack {
    const baseline = config.baseline;
    return {
      source: 'baseline',
      primary_goal_id:
        baseline?.primary_goal_id?.trim()
        || DEFAULT_BASELINE_GOAL,
      secondary_goal_id: baseline?.secondary_goal_id?.trim() || undefined,
    };
  }

  private loadConfig(): GoalConfig {
    const parsed = safeParseJson<GoalConfig>(this.configPath) ?? {};
    const ext = safeParseJson<Record<string, unknown>>(this.extensionsPath) ?? {};
    const goalSystem = asObject(ext.goal_system);
    const extBaseline = asObject(goalSystem.baseline);

    const baselinePrimary =
      typeof parsed.baseline?.primary_goal_id === 'string'
        ? parsed.baseline.primary_goal_id
        : (typeof extBaseline.primary_goal_id === 'string'
            ? extBaseline.primary_goal_id
            : DEFAULT_BASELINE_GOAL);

    const baselineSecondary =
      typeof parsed.baseline?.secondary_goal_id === 'string'
        ? parsed.baseline.secondary_goal_id
        : (typeof extBaseline.secondary_goal_id === 'string'
            ? extBaseline.secondary_goal_id
            : undefined);

    return {
      purchase_window_days:
        typeof parsed.purchase_window_days === 'number'
          ? parsed.purchase_window_days
          : DEFAULT_PURCHASE_WINDOW_DAYS,
      baseline: {
        primary_goal_id: baselinePrimary,
        secondary_goal_id: baselineSecondary,
      },
      goals: parsed.goals ?? {},
    };
  }

  private loadState(): GoalStateFile {
    return safeParseJson<GoalStateFile>(this.statePath) ?? { users: {} };
  }

  private saveState(state: GoalStateFile): void {
    fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), 'utf-8');
  }
}
