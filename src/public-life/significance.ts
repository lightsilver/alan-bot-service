import type { DispatchInstance } from './types.js';
import type { NarrativeEncounterType } from './outcome-ladder.js';

export type NarrativeSourceType =
  | 'ambient_system'
  | 'ai_audience'
  | 'human_reaction'
  | 'human_comment'
  | 'human_direct_engagement';

export interface NarrativeSignificanceBreakdown {
  base: number;
  intent_fit: number;
  summary_richness: number;
  placement_activity: number;
  source_salience: number;
  persona_modulation: number;
  source_type: NarrativeSourceType;
}

export interface NarrativeSignificanceResult {
  significance: number;
  breakdown: NarrativeSignificanceBreakdown;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function tokenBonus(haystack: string, pattern: RegExp, delta: number): number {
  return pattern.test(haystack) ? delta : 0;
}

function scoreIntentFit(dispatchIntent: string): number {
  const normalized = dispatchIntent.trim().toLowerCase();
  const score = tokenBonus(normalized, /(ambient|quiet|observe|stroll)/, -0.04)
    + tokenBonus(normalized, /(public|presence|share|plaza|update|outing)/, 0.04)
    + tokenBonus(normalized, /(social|echo|reaction)/, 0.06)
    + tokenBonus(normalized, /(encounter|meet|comment|conversation|talk|followthrough)/, 0.12);
  return clamp(score, -0.06, 0.14);
}

function scoreSummaryRichness(outcomeSummary: string): number {
  const text = outcomeSummary.trim();
  if (!text) return -0.03;

  let score = 0;
  if (text.length >= 16) score += 0.02;
  if (text.length >= 36) score += 0.03;
  if (/[,.!?;:]/.test(text)) score += 0.02;
  if (/\band\b|\bwith\b|，|。/.test(text)) score += 0.01;
  return clamp(score, -0.03, 0.08);
}

function scorePlacementActivity(input: {
  placement_count: number;
  live_count?: number;
  visible_count?: number;
}): number {
  const placementCount = Math.max(0, Math.trunc(input.placement_count));
  const liveCount = Math.max(0, Math.trunc(input.live_count ?? 0));
  const visibleCount = Math.max(0, Math.trunc(input.visible_count ?? placementCount));

  let score = placementCount === 0 ? -0.02 : placementCount === 1 ? 0.04 : 0.08;
  if (liveCount > 0) score += 0.02;
  if (visibleCount > 1) score += 0.02;
  return clamp(score, -0.02, 0.12);
}

/** Minimum salience floor for any human-sourced content. PRD §13.4 */
export const HUMAN_CONTENT_SALIENCE_FLOOR = 0.20;

function isHumanSource(sourceType: NarrativeSourceType): boolean {
  return sourceType === 'human_reaction'
    || sourceType === 'human_comment'
    || sourceType === 'human_direct_engagement';
}

function sourceSalience(sourceType: NarrativeSourceType): number {
  const raw = sourceSalienceRaw(sourceType);
  if (isHumanSource(sourceType)) {
    return Math.max(raw, HUMAN_CONTENT_SALIENCE_FLOOR);
  }
  return raw;
}

function sourceSalienceRaw(sourceType: NarrativeSourceType): number {
  switch (sourceType) {
    case 'ambient_system':
      return 0;
    case 'ai_audience':
      return 0.12;
    case 'human_reaction':
      return 0.18;
    case 'human_comment':
      return 0.28;
    case 'human_direct_engagement':
      return 0.38;
  }
}

function scorePersonaModulation(input?: {
  expressivity?: number;
  inhibition?: number;
  boundary_sensitivity?: number;
}): number {
  if (!input) return 0;
  const expressivity = clamp(input.expressivity ?? 50, 0, 100);
  const inhibition = clamp(input.inhibition ?? 50, 0, 100);
  const boundary = clamp(input.boundary_sensitivity ?? 50, 0, 100);

  const expressiveLift = (expressivity - 50) / 500;
  const inhibitionLift = (50 - inhibition) / 700;
  const boundaryDrag = -(Math.max(boundary - 60, 0) / 500);
  return clamp(expressiveLift + inhibitionLift + boundaryDrag, -0.12, 0.12);
}

export function inferNarrativeSourceType(input: {
  dispatch_type?: DispatchInstance['dispatch_type'];
  encounter_type?: NarrativeEncounterType | null;
  outcome_level?: DispatchInstance['outcome_level'];
  placement_count: number;
  source_type?: NarrativeSourceType | null;
}): NarrativeSourceType {
  if (input.source_type) return input.source_type;
  if (input.encounter_type === 'direct_encounter' || input.outcome_level === 'primary_encounter_return') {
    return 'human_direct_engagement';
  }
  if (
    input.encounter_type === 'social_echo'
    || input.outcome_level === 'social_echo_return'
    || input.placement_count > 0
    || input.dispatch_type === 'public_dispatch'
  ) {
    return 'ai_audience';
  }
  return 'ambient_system';
}

export function scoreNarrativeSignificance(input: {
  dispatch_intent: string;
  outcome_summary: string;
  placement_activity: {
    placement_count: number;
    live_count?: number;
    visible_count?: number;
    selected_hub?: string | null;
  };
  source_type: NarrativeSourceType;
  persona_modulation?: {
    expressivity?: number;
    inhibition?: number;
    boundary_sensitivity?: number;
  };
  reciprocity_multiplier?: number;
}): NarrativeSignificanceResult {
  const breakdown: NarrativeSignificanceBreakdown = {
    base: 0.24,
    intent_fit: scoreIntentFit(input.dispatch_intent),
    summary_richness: scoreSummaryRichness(input.outcome_summary),
    placement_activity: scorePlacementActivity(input.placement_activity),
    source_salience: sourceSalience(input.source_type),
    persona_modulation: scorePersonaModulation(input.persona_modulation),
    source_type: input.source_type,
  };

  const reciprocityMul = input.reciprocity_multiplier ?? 1.0;
  const total = (breakdown.base
    + breakdown.intent_fit
    + breakdown.summary_richness
    + breakdown.placement_activity
    + breakdown.source_salience
    + breakdown.persona_modulation) * reciprocityMul;

  return {
    significance: round2(clamp(total, 0.05, 0.95)),
    breakdown: {
      ...breakdown,
      base: round2(breakdown.base),
      intent_fit: round2(breakdown.intent_fit),
      summary_richness: round2(breakdown.summary_richness),
      placement_activity: round2(breakdown.placement_activity),
      source_salience: round2(breakdown.source_salience),
      persona_modulation: round2(breakdown.persona_modulation),
    },
  };
}
