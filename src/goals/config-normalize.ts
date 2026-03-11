import type { GoalConfig } from './runtime.js';

export function asGoalConfigObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function normalizeGoalConfigResult(raw: unknown): {
  config: GoalConfig;
  warnings: string[];
} {
  const warnings: string[] = [];
  const obj = asGoalConfigObject(raw);
  const baselineRaw = asGoalConfigObject(obj.baseline);
  const goalsRaw = asGoalConfigObject(obj.goals);

  const hasBaselinePrimary = typeof baselineRaw.primary_goal_id === 'string'
    && baselineRaw.primary_goal_id.trim().length > 0;
  const baselinePrimary = hasBaselinePrimary
    ? String(baselineRaw.primary_goal_id).trim()
    : 'user_delight';
  if (!hasBaselinePrimary) {
    warnings.push('baseline.primary_goal_id missing; fallback to "user_delight".');
  }

  const baselineSecondary = typeof baselineRaw.secondary_goal_id === 'string'
    && baselineRaw.secondary_goal_id.trim().length > 0
    ? baselineRaw.secondary_goal_id.trim()
    : undefined;

  const normalizedGoals: Record<string, Record<string, unknown>> = {};
  if (Object.keys(goalsRaw).length === 0) {
    warnings.push('goals is empty; runtime will only use baseline defaults.');
  }
  for (const [goalId, value] of Object.entries(goalsRaw)) {
    const def = asGoalConfigObject(value);
    const id = typeof def.id === 'string' && def.id.trim().length > 0
      ? def.id.trim()
      : goalId;

    const next: Record<string, unknown> = {
      ...def,
      id,
    };

    const promptGuidance = def.prompt_guidance;
    if (typeof promptGuidance === 'string') {
      const normalized = promptGuidance.trim();
      next.prompt_guidance = normalized;
      if (normalized.length > 280) {
        warnings.push(
          `goal "${id}" prompt_guidance is long (${normalized.length}); runtime trims to 280 chars.`,
        );
      }
    } else if (promptGuidance && typeof promptGuidance === 'object') {
      const guideObj = asGoalConfigObject(promptGuidance);
      const normalizedGuidance: Record<string, string> = {};
      for (const key of ['default', 'zh', 'en', 'ja'] as const) {
        const val = guideObj[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          const normalized = val.trim();
          normalizedGuidance[key] = normalized;
          if (normalized.length > 280) {
            warnings.push(
              `goal "${id}" prompt_guidance.${key} is long (${normalized.length}); runtime trims to 280 chars.`,
            );
          }
        }
      }
      if (Object.keys(normalizedGuidance).length > 0) {
        next.prompt_guidance = normalizedGuidance;
      } else {
        delete next.prompt_guidance;
        warnings.push(
          `goal "${id}" prompt_guidance object has no valid keys (default/zh/en/ja); ignored.`,
        );
      }
    } else {
      delete next.prompt_guidance;
      warnings.push(`goal "${id}" has no prompt_guidance; only mode-level guidance will apply.`);
    }

    normalizedGoals[id] = next;
  }

  const purchaseWindow = typeof obj.purchase_window_days === 'number'
    && Number.isFinite(obj.purchase_window_days)
    && obj.purchase_window_days > 0
    ? obj.purchase_window_days
    : 7;
  if (purchaseWindow !== obj.purchase_window_days) {
    warnings.push('purchase_window_days invalid; fallback to 7.');
  }

  return {
    config: {
      purchase_window_days: purchaseWindow,
      baseline: {
        primary_goal_id: baselinePrimary,
        secondary_goal_id: baselineSecondary,
      },
      goals: normalizedGoals as unknown as GoalConfig['goals'],
    },
    warnings: Array.from(new Set(warnings)),
  };
}

export function normalizeGoalConfig(raw: unknown): GoalConfig {
  return normalizeGoalConfigResult(raw).config;
}
