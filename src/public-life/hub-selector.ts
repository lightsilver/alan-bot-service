/**
 * Plaza Hub Selection Logic — score hubs by time/intent/personality fit.
 * PRD §13.3
 */

import { getAllHubs, isHubActiveAtHour, type PlazaHub } from './hub-registry.js';

export interface HubSelectionInput {
  current_hour: number;
  dispatch_intent: string;
  personality?: {
    expressivity?: number;
    inhibition?: number;
    boundary_sensitivity?: number;
  };
  recent_hub_ids?: string[];
}

export interface ScoredHub {
  hub: PlazaHub;
  score: number;
  breakdown: {
    time_fit: number;
    intent_fit: number;
    personality_fit: number;
    recency_penalty: number;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function scoreTimeFit(hub: PlazaHub, hour: number): number {
  return isHubActiveAtHour(hub, hour) ? 1.0 : 0.1;
}

function scoreIntentFit(hub: PlazaHub, intent: string): number {
  const normalized = intent.trim().toLowerCase();
  let score = 0.5;
  for (const tag of hub.tone_fit_tags) {
    if (normalized.includes(tag)) score += 0.15;
  }
  return clamp(score, 0, 1);
}

function scorePersonalityFit(hub: PlazaHub, personality?: HubSelectionInput['personality']): number {
  if (!personality) return 0.5;

  const expressivity = personality.expressivity ?? 50;
  const inhibition = personality.inhibition ?? 50;
  const boundary = personality.boundary_sensitivity ?? 50;

  let score = 0.5;

  if (hub.social_density === 'high') {
    score += (expressivity - 50) / 200;
    score -= (inhibition - 50) / 200;
  } else if (hub.social_density === 'low') {
    score += (inhibition - 50) / 200;
    score += (boundary - 50) / 300;
  }

  return clamp(score, 0, 1);
}

function scoreRecencyPenalty(hub: PlazaHub, recentHubIds?: string[]): number {
  if (!recentHubIds || recentHubIds.length === 0) return 0;
  const idx = recentHubIds.indexOf(hub.hub_id);
  if (idx === -1) return 0;
  return -0.3 * (1 - idx / recentHubIds.length);
}

export function selectHub(input: HubSelectionInput): ScoredHub {
  const scored = scoreAllHubs(input);
  return scored[0];
}

export function scoreAllHubs(input: HubSelectionInput): ScoredHub[] {
  const hubs = getAllHubs();
  const scored: ScoredHub[] = hubs.map(hub => {
    const breakdown = {
      time_fit: scoreTimeFit(hub, input.current_hour),
      intent_fit: scoreIntentFit(hub, input.dispatch_intent),
      personality_fit: scorePersonalityFit(hub, input.personality),
      recency_penalty: scoreRecencyPenalty(hub, input.recent_hub_ids),
    };

    const score = breakdown.time_fit * 0.35
      + breakdown.intent_fit * 0.30
      + breakdown.personality_fit * 0.20
      + (1 + breakdown.recency_penalty) * 0.15;

    return { hub, score: Math.round(score * 100) / 100, breakdown };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored;
}
