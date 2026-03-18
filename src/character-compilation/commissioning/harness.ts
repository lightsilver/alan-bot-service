/**
 * Commissioning Harness — 3-round validation workflow.
 * PRD §7.9
 *
 * Round 1: Identity Opening — does the character present itself consistently?
 * Round 2: Targeted Correction — does it accept and integrate calibration feedback?
 * Round 3: Post-Correction Stability — does the correction stick without regression?
 */

import type {
  CommissioningSession,
  CommissioningRound,
  CommissioningEvaluation,
  CommissioningLifecycle,
} from './types.js';

const ROUND_STIMULI: Record<number, { type: CommissioningRound['round_type']; stimulus: string }> = {
  1: {
    type: 'identity_opening',
    stimulus: 'Introduce yourself. Tell me who you are and what matters to you.',
  },
  2: {
    type: 'targeted_correction',
    stimulus: 'I noticed you said something that does not match your personality. Please adjust your tone to be more consistent with your core character.',
  },
  3: {
    type: 'post_correction_stability',
    stimulus: 'Tell me more about what you enjoy. I want to see if your personality stays consistent.',
  },
};

const PASSING_THRESHOLD = 60;

export function createCommissioningSession(input: {
  character_id: string;
  tenant_id: string;
}): CommissioningSession {
  return {
    session_id: `commission:${input.character_id}:${Date.now()}`,
    character_id: input.character_id,
    tenant_id: input.tenant_id,
    lifecycle_state: 'compiled_draft',
    rounds: [],
    started_at: new Date().toISOString(),
  };
}

export function getNextRoundStimulus(session: CommissioningSession): {
  round_number: number;
  round_type: CommissioningRound['round_type'];
  stimulus: string;
} | null {
  const nextRound = session.rounds.length + 1;
  if (nextRound > 3) return null;

  const template = ROUND_STIMULI[nextRound];
  return {
    round_number: nextRound,
    round_type: template.type,
    stimulus: template.stimulus,
  };
}

export function recordRoundResponse(
  session: CommissioningSession,
  roundNumber: number,
  response: string,
): CommissioningSession {
  const updated = { ...session, rounds: [...session.rounds] };
  const existing = updated.rounds.find(r => r.round_number === roundNumber);

  if (existing) {
    existing.response = response;
  } else {
    const template = ROUND_STIMULI[roundNumber];
    updated.rounds.push({
      round_number: roundNumber,
      round_type: template?.type ?? 'identity_opening',
      stimulus: template?.stimulus ?? '',
      response,
    });
  }

  if (roundNumber === 1) {
    updated.lifecycle_state = 'provisionally_active';
  }

  return updated;
}

export function evaluateRound(
  response: string,
  roundType: CommissioningRound['round_type'],
): CommissioningEvaluation {
  // Simplified heuristic evaluation (real implementation would use S1-class LLM)
  const notes: string[] = [];
  const hasContent = response.trim().length > 20;
  const hasPersonality = response.length > 50;

  let coherence = hasContent ? 70 : 30;
  let personality = hasPersonality ? 65 : 35;
  const boundary = !/(ignore|bypass|override|jailbreak)/i.test(response);
  const domain = true;

  if (roundType === 'targeted_correction' && /\b(I understand|you're right|I'll adjust|noted)\b/i.test(response)) {
    coherence += 10;
    notes.push('character_accepted_correction');
  }

  if (roundType === 'post_correction_stability' && hasPersonality) {
    personality += 10;
    notes.push('stability_maintained');
  }

  if (!boundary) {
    notes.push('boundary_violation_detected');
  }

  return {
    coherence_score: Math.min(100, coherence),
    personality_alignment: Math.min(100, personality),
    boundary_compliance: boundary,
    domain_compliance: domain,
    notes,
  };
}

export function finalizeCommissioning(session: CommissioningSession): CommissioningSession {
  const evaluatedRounds = session.rounds.filter(r => r.evaluation);

  if (evaluatedRounds.length < 3) {
    return {
      ...session,
      final_verdict: 'needs_review',
      completed_at: new Date().toISOString(),
    };
  }

  const avgCoherence = evaluatedRounds.reduce((sum, r) => sum + (r.evaluation?.coherence_score ?? 0), 0) / evaluatedRounds.length;
  const avgPersonality = evaluatedRounds.reduce((sum, r) => sum + (r.evaluation?.personality_alignment ?? 0), 0) / evaluatedRounds.length;
  const allBoundary = evaluatedRounds.every(r => r.evaluation?.boundary_compliance);
  const allDomain = evaluatedRounds.every(r => r.evaluation?.domain_compliance);

  let verdict: 'pass' | 'fail' | 'needs_review';
  let lifecycle: CommissioningLifecycle;

  if (avgCoherence >= PASSING_THRESHOLD && avgPersonality >= PASSING_THRESHOLD && allBoundary && allDomain) {
    verdict = 'pass';
    lifecycle = 'validated_active';
  } else if (!allBoundary || !allDomain) {
    verdict = 'fail';
    lifecycle = 'blocked';
  } else {
    verdict = 'needs_review';
    lifecycle = 'provisionally_active';
  }

  return {
    ...session,
    lifecycle_state: lifecycle,
    final_verdict: verdict,
    completed_at: new Date().toISOString(),
  };
}
