import type { ArtifactBundle, ArtifactDescriptor, ArtifactType } from '../../types/actions.js';
import type { ReplyBehaviorPlan } from '../planner/index.js';

export type { ArtifactBundle, ArtifactDescriptor, ArtifactType };

export function buildArtifactBundle(plan: Pick<ReplyBehaviorPlan, 'media_payload_blueprint'>): ArtifactBundle | null {
  const payload = plan.media_payload_blueprint;
  if (!payload.enabled) return null;

  return {
    presentation: payload.delivery_presentation,
    artifacts: [
      {
        type: payload.artifact_type,
        intent: payload.artifact_intent,
        source_mode: payload.source_mode,
      },
    ],
  };
}
