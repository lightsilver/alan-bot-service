import type { ReplyBehaviorPlan } from '../planner/index.js';

export interface NormalizedCognitiveModifierProposal {
  tag: string;
  intensity: number;
  ttl_hours: number;
  rationale: string;
  accepted: boolean;
  rejection_reason?: 'invalid_tag' | 'invalid_intensity' | 'invalid_ttl' | 'duplicate_tag';
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function materializeCognitiveModifierProposals(
  proposals: ReplyBehaviorPlan['cognitive_modifier_proposals'],
): {
  accepted: NormalizedCognitiveModifierProposal[];
  rejected: NormalizedCognitiveModifierProposal[];
} {
  const accepted: NormalizedCognitiveModifierProposal[] = [];
  const rejected: NormalizedCognitiveModifierProposal[] = [];
  const seen = new Set<string>();

  for (const proposal of proposals) {
    const tag = proposal.tag.trim();
    if (!tag) {
      rejected.push({
        tag,
        intensity: proposal.intensity,
        ttl_hours: proposal.ttl_hours,
        rationale: proposal.rationale,
        accepted: false,
        rejection_reason: 'invalid_tag',
      });
      continue;
    }
    if (seen.has(tag)) {
      rejected.push({
        tag,
        intensity: proposal.intensity,
        ttl_hours: proposal.ttl_hours,
        rationale: proposal.rationale,
        accepted: false,
        rejection_reason: 'duplicate_tag',
      });
      continue;
    }
    if (!Number.isFinite(proposal.intensity) || proposal.intensity < 0 || proposal.intensity > 100) {
      rejected.push({
        tag,
        intensity: proposal.intensity,
        ttl_hours: proposal.ttl_hours,
        rationale: proposal.rationale,
        accepted: false,
        rejection_reason: 'invalid_intensity',
      });
      continue;
    }
    if (!Number.isFinite(proposal.ttl_hours) || proposal.ttl_hours <= 0) {
      rejected.push({
        tag,
        intensity: proposal.intensity,
        ttl_hours: proposal.ttl_hours,
        rationale: proposal.rationale,
        accepted: false,
        rejection_reason: 'invalid_ttl',
      });
      continue;
    }

    seen.add(tag);
    accepted.push({
      tag,
      intensity: clamp(proposal.intensity, 0, 100),
      ttl_hours: Math.max(0.25, Math.min(72, proposal.ttl_hours)),
      rationale: proposal.rationale.trim(),
      accepted: true,
    });
  }

  return { accepted, rejected };
}
