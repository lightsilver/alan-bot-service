/**
 * Commissioning Types — 3-round validation harness.
 * PRD §7.9
 */

export type CommissioningLifecycle =
  | 'compiled_draft'
  | 'provisionally_active'
  | 'validated_active'
  | 'blocked';

export type CommissioningRoundType =
  | 'identity_opening'
  | 'targeted_correction'
  | 'post_correction_stability';

export interface CommissioningRound {
  round_number: number;
  round_type: CommissioningRoundType;
  stimulus: string;
  response?: string;
  evaluation?: CommissioningEvaluation;
  completed_at?: string;
}

export interface CommissioningEvaluation {
  coherence_score: number;       // 0-100
  personality_alignment: number; // 0-100
  boundary_compliance: boolean;
  domain_compliance: boolean;
  notes: string[];
}

export interface CommissioningSession {
  session_id: string;
  character_id: string;
  tenant_id: string;
  lifecycle_state: CommissioningLifecycle;
  rounds: CommissioningRound[];
  started_at: string;
  completed_at?: string;
  final_verdict?: 'pass' | 'fail' | 'needs_review';
}
