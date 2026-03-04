import fs from 'node:fs';
import path from 'node:path';
import type { TriggerType } from '../types/actions.js';

export type GoalSource = 'baseline' | 'mission';
export type ProactiveGoalTriggerType =
  | 'emotion'
  | 'idle'
  | 'night_checkin'
  | 'commitment_due';

export interface GoalStack {
  source: GoalSource;
  primary_goal_id: string;
  secondary_goal_id?: string;
}

export type GoalAuditReason =
  | 'mission_set'
  | 'mission_cleared'
  | 'mission_swapped'
  | 'mission_invalid_reset_to_baseline'
  | 'primary_completed_switch_to_baseline'
  | 'secondary_completed_disabled';

export interface GoalAuditEntry {
  id: string;
  timestamp: string;
  user_id: string;
  reason: GoalAuditReason;
  trigger?: TriggerType;
  event_name?: string;
  before: GoalStack;
  after: GoalStack;
  details?: Record<string, unknown>;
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

export interface GoalProactivePolicy {
  priority_bias_by_type?: Partial<Record<ProactiveGoalTriggerType, number>>;
  suppress_types?: ProactiveGoalTriggerType[];
}

export interface GoalPromptGuidance {
  default?: string;
  zh?: string;
  en?: string;
  ja?: string;
}

export interface GoalDefinition {
  id: string;
  enabled?: boolean;
  confidence_threshold?: number;
  completion?: GoalCompletionRule[];
  on_complete?: GoalOnComplete;
  proactive?: GoalProactivePolicy;
  prompt_guidance?: string | GoalPromptGuidance;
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
  audit_log: GoalAuditEntry[];
  last_audit?: GoalAuditEntry;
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
  before_active: GoalStack;
  active: GoalStack;
  switched_to_baseline: boolean;
  secondary_disabled: boolean;
  transition?: GoalAuditEntry;
}

export interface GoalSwapResult {
  state: GoalUserState;
  swapped: boolean;
  transition?: GoalAuditEntry;
}

export interface GoalAuditQuery {
  limit?: number;
  reason?: GoalAuditReason;
}

export interface ActiveGoalProactiveInfluence {
  user_id: string;
  source: GoalSource;
  primary_goal_id: string;
  secondary_goal_id?: string;
  primary_prompt_hint?: string;
  secondary_prompt_hint?: string;
  priority_bias_by_type: Partial<Record<ProactiveGoalTriggerType, number>>;
  suppress_types: ProactiveGoalTriggerType[];
}

const DEFAULT_BASELINE_GOAL = 'user_delight';
const DEFAULT_PURCHASE_WINDOW_DAYS = 7;
const MAX_AUDIT_LOG_ENTRIES = 200;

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
  const clientRaw = metadata?.client_id;
  if (typeof clientRaw === 'string' && clientRaw.trim().length > 0) {
    return clientRaw.trim();
  }
  const goalRaw = metadata?.goal_user_id;
  if (typeof goalRaw === 'string' && goalRaw.trim().length > 0) {
    return goalRaw.trim();
  }
  return 'default';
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

  getUserAudit(userId: string, query: GoalAuditQuery = {}): GoalAuditEntry[] {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);
    this.saveState(state);

    const reason = query.reason;
    const limitRaw = Number.isFinite(query.limit) ? Number(query.limit) : 20;
    const limit = Math.max(1, Math.min(200, Math.trunc(limitRaw)));
    const filtered = typeof reason === 'string'
      ? entry.audit_log.filter((row) => row.reason === reason)
      : entry.audit_log;
    const latestFirst = [...filtered].reverse();
    return deepClone(latestFirst.slice(0, limit));
  }

  setMission(
    userId: string,
    mission: { primary_goal_id: string; secondary_goal_id?: string },
  ): GoalUserState {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    const primaryGoalId = mission.primary_goal_id?.trim();
    const secondaryGoalId = mission.secondary_goal_id?.trim() || undefined;
    if (!primaryGoalId) {
      throw new Error('primary_goal_id is required');
    }
    if (secondaryGoalId && secondaryGoalId === primaryGoalId) {
      throw new Error('secondary_goal_id must differ from primary_goal_id');
    }
    this.assertMissionGoalSelectable(config, primaryGoalId, 'primary');
    if (secondaryGoalId) {
      this.assertMissionGoalSelectable(config, secondaryGoalId, 'secondary');
    }

    const before = deepClone(entry.active);
    const nextMission = {
      primary_goal_id: primaryGoalId,
      secondary_goal_id: secondaryGoalId,
    };
    entry.mission = nextMission;
    entry.active = {
      source: 'mission',
      primary_goal_id: primaryGoalId,
      secondary_goal_id: secondaryGoalId,
    };
    this.appendAuditEntry(
      entry,
      this.buildAuditEntry({
        userId,
        timestamp: new Date().toISOString(),
        reason: 'mission_set',
        before,
        after: entry.active,
        details: {
          mission: nextMission,
        },
      }),
    );

    this.saveState(state);
    return deepClone(entry);
  }

  clearMission(userId: string): GoalUserState {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    const before = deepClone(entry.active);
    const baseline = this.resolveBaselineStack(config);
    entry.mission = undefined;
    entry.active = baseline;
    this.appendAuditEntry(
      entry,
      this.buildAuditEntry({
        userId,
        timestamp: new Date().toISOString(),
        reason: 'mission_cleared',
        before,
        after: entry.active,
      }),
    );

    this.saveState(state);
    return deepClone(entry);
  }

  swapMissionGoals(userId: string): GoalSwapResult {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    if (
      entry.active.source !== 'mission'
      || !entry.active.secondary_goal_id
    ) {
      return {
        state: deepClone(entry),
        swapped: false,
      };
    }

    const before = deepClone(entry.active);
    const nextPrimary = entry.active.secondary_goal_id;
    const nextSecondary = entry.active.primary_goal_id;

    entry.active.primary_goal_id = nextPrimary;
    entry.active.secondary_goal_id = nextSecondary;

    if (entry.mission) {
      entry.mission.primary_goal_id = nextPrimary;
      entry.mission.secondary_goal_id = nextSecondary;
    }

    const transition = this.buildAuditEntry({
      userId,
      timestamp: new Date().toISOString(),
      reason: 'mission_swapped',
      before,
      after: entry.active,
    });
    this.appendAuditEntry(entry, transition);
    this.saveState(state);

    return {
      state: deepClone(entry),
      swapped: true,
      transition,
    };
  }

  getActiveProactiveInfluence(
    userId: string,
    language: 'zh' | 'en' | 'ja' = 'en',
  ): ActiveGoalProactiveInfluence {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);
    this.saveState(state);

    const primaryDef = config.goals?.[entry.active.primary_goal_id];
    const secondaryDef = entry.active.secondary_goal_id
      ? config.goals?.[entry.active.secondary_goal_id]
      : undefined;

    const biasByType: Partial<Record<ProactiveGoalTriggerType, number>> = {};
    const suppressSet = new Set<ProactiveGoalTriggerType>();

    const applyGoalPolicy = (
      def: GoalDefinition | undefined,
      weight: number,
    ): void => {
      if (!def || def.enabled === false) return;
      const policy = def.proactive;
      if (!policy) return;

      const entries = Object.entries(policy.priority_bias_by_type ?? {}) as Array<
        [ProactiveGoalTriggerType, number]
      >;
      for (const [type, bias] of entries) {
        if (!this.isProactiveTriggerType(type)) continue;
        if (!Number.isFinite(bias)) continue;
        const prev = biasByType[type] ?? 0;
        biasByType[type] = this.clampProactiveBias(prev + bias * weight);
      }

      for (const type of policy.suppress_types ?? []) {
        if (!this.isProactiveTriggerType(type)) continue;
        suppressSet.add(type);
      }
    };

    applyGoalPolicy(primaryDef, 1);
    applyGoalPolicy(secondaryDef, 0.5);

    return {
      user_id: userId,
      source: entry.active.source,
      primary_goal_id: entry.active.primary_goal_id,
      secondary_goal_id: entry.active.secondary_goal_id,
      primary_prompt_hint: this.resolvePromptGuidance(primaryDef, language),
      secondary_prompt_hint: this.resolvePromptGuidance(secondaryDef, language),
      priority_bias_by_type: biasByType,
      suppress_types: Array.from(suppressSet),
    };
  }

  applyEvent(userId: string, event: GoalEvent): GoalApplyResult {
    const config = this.loadConfig();
    const state = this.loadState();
    const entry = this.ensureUserState(userId, config, state);

    const beforeActive = deepClone(entry.active);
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
    let transition: GoalAuditEntry | undefined;

    if (entry.active.source === 'mission') {
      const primaryAction = this.getOnCompleteAction(config, activePrimary);
      if (primaryEval.completed && primaryAction === 'switch_to_baseline') {
        const baseline = this.resolveBaselineStack(config);
        entry.mission = undefined;
        entry.active = baseline;
        switchedToBaseline = true;
        transition = this.buildAuditEntry({
          userId,
          timestamp: event.timestamp,
          reason: 'primary_completed_switch_to_baseline',
          trigger: event.trigger,
          eventName,
          before: beforeActive,
          after: entry.active,
          details: {
            goal_id: activePrimary,
            confidence: primaryEval.confidence,
            threshold: config.goals?.[activePrimary]?.confidence_threshold ?? 0.7,
          },
        });
      } else if (activeSecondary && secondaryEval) {
        const secondaryAction = this.getOnCompleteAction(config, activeSecondary);
        if (secondaryEval.completed && secondaryAction === 'disable_secondary') {
          if (entry.mission) {
            entry.mission.secondary_goal_id = undefined;
          }
          entry.active.secondary_goal_id = undefined;
          secondaryDisabled = true;
          transition = this.buildAuditEntry({
            userId,
            timestamp: event.timestamp,
            reason: 'secondary_completed_disabled',
            trigger: event.trigger,
            eventName,
            before: beforeActive,
            after: entry.active,
            details: {
              goal_id: activeSecondary,
              confidence: secondaryEval.confidence,
              threshold: config.goals?.[activeSecondary]?.confidence_threshold ?? 0.7,
            },
          });
        }
      }
    }

    if (transition) {
      this.appendAuditEntry(entry, transition);
    }

    this.saveState(state);
    return {
      before_active: beforeActive,
      active: deepClone(entry.active),
      switched_to_baseline: switchedToBaseline,
      secondary_disabled: secondaryDisabled,
      transition: transition ? deepClone(transition) : undefined,
    };
  }

  private resolveEventName(event: GoalEvent): string {
    const metaEvent = event.metadata?.goal_event;
    if (typeof metaEvent === 'string' && metaEvent.trim().length > 0) {
      return metaEvent.trim();
    }
    return event.trigger;
  }

  private isProactiveTriggerType(value: string): value is ProactiveGoalTriggerType {
    return value === 'emotion'
      || value === 'idle'
      || value === 'night_checkin'
      || value === 'commitment_due';
  }

  private clampProactiveBias(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(3, Math.max(-3, value));
  }

  private resolvePromptGuidance(
    def: GoalDefinition | undefined,
    language: 'zh' | 'en' | 'ja',
  ): string | undefined {
    if (!def || def.enabled === false) return undefined;
    const raw = def.prompt_guidance;
    const text = typeof raw === 'string'
      ? raw
      : raw?.[language] ?? raw?.default ?? raw?.en;
    if (typeof text !== 'string') return undefined;
    const normalized = text.trim();
    if (normalized.length === 0) return undefined;
    return normalized.slice(0, 280);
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

  private assertMissionGoalSelectable(
    config: GoalConfig,
    goalId: string,
    role: 'primary' | 'secondary',
  ): void {
    const def = config.goals?.[goalId];
    if (!def) {
      throw new Error(`${role}_goal_id "${goalId}" is not defined in goals config`);
    }
    if (def.enabled === false) {
      throw new Error(`${role}_goal_id "${goalId}" is disabled`);
    }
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
    if (existing) {
      const transition = this.normalizeUserState(id, existing, config);
      if (transition) {
        this.appendAuditEntry(existing, transition);
      }
      return existing;
    }

    const baseline = this.resolveBaselineStack(config);
    const created: GoalUserState = {
      active: baseline,
      progress: {},
      audit_log: [],
    };
    state.users[id] = created;
    return created;
  }

  private normalizeUserState(
    userId: string,
    state: GoalUserState,
    config: GoalConfig,
  ): GoalAuditEntry | undefined {
    if (!state.active || typeof state.active.primary_goal_id !== 'string') {
      state.active = this.resolveBaselineStack(config);
    }
    if (state.active.source !== 'baseline' && state.active.source !== 'mission') {
      state.active.source = 'baseline';
    }
    const primaryGoalId = state.active.primary_goal_id.trim();
    if (primaryGoalId.length === 0) {
      state.active = this.resolveBaselineStack(config);
    } else {
      state.active.primary_goal_id = primaryGoalId;
    }
    if (typeof state.active.secondary_goal_id !== 'string' || state.active.secondary_goal_id.trim().length === 0) {
      state.active.secondary_goal_id = undefined;
    } else {
      state.active.secondary_goal_id = state.active.secondary_goal_id.trim();
    }
    if (!state.progress || typeof state.progress !== 'object') {
      state.progress = {};
    }
    if (!Array.isArray(state.audit_log)) {
      state.audit_log = [];
    }
    if (state.last_audit && typeof state.last_audit !== 'object') {
      state.last_audit = undefined;
    }

    if (state.active.source !== 'mission') {
      state.mission = undefined;
      return undefined;
    }

    const before = deepClone(state.active);
    let validationError: string | undefined;
    try {
      this.assertMissionGoalSelectable(config, state.active.primary_goal_id, 'primary');
      if (state.active.secondary_goal_id) {
        if (state.active.secondary_goal_id === state.active.primary_goal_id) {
          throw new Error('secondary_goal_id must differ from primary_goal_id');
        }
        this.assertMissionGoalSelectable(config, state.active.secondary_goal_id, 'secondary');
      }
    } catch (err) {
      validationError = err instanceof Error ? err.message : String(err);
    }

    if (!validationError) {
      state.mission = {
        primary_goal_id: state.active.primary_goal_id,
        secondary_goal_id: state.active.secondary_goal_id,
      };
      return undefined;
    }

    const baseline = this.resolveBaselineStack(config);
    state.active = baseline;
    state.mission = undefined;
    return this.buildAuditEntry({
      userId,
      timestamp: new Date().toISOString(),
      reason: 'mission_invalid_reset_to_baseline',
      before,
      after: baseline,
      details: {
        error: validationError,
      },
    });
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

  private buildAuditEntry(input: {
    userId: string;
    timestamp: string;
    reason: GoalAuditReason;
    before: GoalStack;
    after: GoalStack;
    trigger?: TriggerType;
    eventName?: string;
    details?: Record<string, unknown>;
  }): GoalAuditEntry {
    return {
      id: `goal-audit-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      timestamp: input.timestamp,
      user_id: input.userId,
      reason: input.reason,
      trigger: input.trigger,
      event_name: input.eventName,
      before: deepClone(input.before),
      after: deepClone(input.after),
      details: input.details ? deepClone(input.details) : undefined,
    };
  }

  private appendAuditEntry(state: GoalUserState, entry: GoalAuditEntry): void {
    const nextLog = [...state.audit_log, entry];
    state.audit_log = nextLog.slice(-MAX_AUDIT_LOG_ENTRIES);
    state.last_audit = entry;
  }
}
