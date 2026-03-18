/**
 * Source Provenance & Confidence — per-field metadata tracking for imported character fields.
 * PRD §7.3
 */

export type ProvenanceSource =
  | 'user_input'
  | 'template_anchor'
  | 'st_card'
  | 'st_worldbook'
  | 'st_preset'
  | 'system_inferred'
  | 'safe_default'
  | 'tenant_policy_override'
  | 'domain_policy_override'
  | 'user_confirmed'
  | 'admin_edited';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type ReviewState = 'accepted' | 'blocked' | 'overridden' | 'review_needed';

export interface FieldProvenance {
  source: ProvenanceSource;
  confidence: ConfidenceLevel;
  review_state: ReviewState;
  original_value?: unknown;
  mapped_value?: unknown;
  notes?: string;
}

export type ProvenanceMap = Record<string, FieldProvenance>;

export function createProvenance(
  source: ProvenanceSource,
  confidence: ConfidenceLevel,
  review_state: ReviewState = 'accepted',
): FieldProvenance {
  return { source, confidence, review_state };
}

export function createProvenanceWithMapping(
  source: ProvenanceSource,
  confidence: ConfidenceLevel,
  original_value: unknown,
  mapped_value: unknown,
  review_state: ReviewState = 'accepted',
): FieldProvenance {
  return { source, confidence, review_state, original_value, mapped_value };
}

export function aggregateConfidence(map: ProvenanceMap): ConfidenceLevel {
  const entries = Object.values(map);
  if (entries.length === 0) return 'low';

  const lowCount = entries.filter(e => e.confidence === 'low').length;
  const highCount = entries.filter(e => e.confidence === 'high').length;

  if (lowCount > entries.length * 0.3) return 'low';
  if (highCount > entries.length * 0.7) return 'high';
  return 'medium';
}

export function countReviewNeeded(map: ProvenanceMap): number {
  return Object.values(map).filter(e => e.review_state === 'review_needed').length;
}

export function countBlockingIssues(map: ProvenanceMap): number {
  return Object.values(map).filter(e => e.review_state === 'blocked').length;
}
