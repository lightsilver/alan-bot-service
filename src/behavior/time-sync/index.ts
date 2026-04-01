import { expireAwaitContractInState } from '../await-contract/manager.js';
import type { RuntimeState } from '../state/types.js';

export interface TimeSyncResult {
  next_state: RuntimeState;
  debug: {
    dt_hours: number;
    await_contract_effect: {
      breach_level: 'none' | 'soft' | 'hard';
    };
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function diffHours(from: string | null, to: string): number {
  if (!from) return 0;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return ms / 3_600_000;
}

function decayTag(value: number, dtHours: number, rate = 4): number {
  return clamp(value - dtHours * rate, 0, 100);
}

export function runTimeSync(state: RuntimeState, input: { now: string }): TimeSyncResult {
  let next: RuntimeState = structuredClone(state);
  const settledAnchor = state.temporal_context.last_state_settled_at
    ?? state.temporal_context.last_character_message_at
    ?? state.temporal_context.last_user_message_at;
  const dtHours = diffHours(settledAnchor, input.now);

  next.current_emotion_state.arousal = clamp(state.current_emotion_state.arousal - dtHours * 6, 0, 100);
  next.current_emotion_state.valence = clamp(
    state.current_emotion_state.valence - Math.sign(state.current_emotion_state.valence) * dtHours * 2,
    -100,
    100,
  );

  const nextTags: Record<string, number> = {};
  for (const [tag, value] of Object.entries(state.current_emotion_state.sparse_tags)) {
    const decayed = decayTag(value, dtHours, tag === 'longing' ? 2 : 4);
    if (decayed > 0) nextTags[tag] = decayed;
  }
  next.current_emotion_state.sparse_tags = nextTags;

  next.cognitive_modifiers = state.cognitive_modifiers
    .map((modifier) => ({
      ...modifier,
      intensity: clamp(modifier.intensity - dtHours * 3, 0, 100),
      ttl_hours: Math.max(0, modifier.ttl_hours - dtHours),
    }))
    .filter((modifier) => modifier.ttl_hours > 0 && modifier.intensity > 0);

  let breachLevel: 'none' | 'soft' | 'hard' = 'none';
  if (state.await_contract.status === 'active' && state.await_contract.target === 'user') {
    const nowMs = new Date(input.now).getTime();
    const softMs = new Date(state.await_contract.temporal_bounds.soft_expires_at).getTime();
    const hardMs = new Date(state.await_contract.temporal_bounds.hard_expires_at).getTime();

    if (nowMs > hardMs) breachLevel = 'hard';
    else if (nowMs > softMs) breachLevel = 'soft';

    if (breachLevel === 'soft') {
      next.relationship_profile.safety_score = clamp(state.relationship_profile.safety_score - 6, 0, 100);
      next.temporal_context.interaction_momentum = clamp(state.temporal_context.interaction_momentum - 8, 0, 100);
      next.current_emotion_state.sparse_tags.anxiety = clamp((next.current_emotion_state.sparse_tags.anxiety ?? 0) + 12, 0, 100);
    }

    if (breachLevel === 'hard') {
      // Scale emotional impact by attachment_need: 1.0 at 50, 1.4 at 70, 0.6 at 30
      const attachmentScale = state.personality_profile.attachment_need / 50;
      next.relationship_profile.safety_score = clamp(state.relationship_profile.safety_score - 16, 0, 100);
      next.relationship_profile.trust_score = clamp(state.relationship_profile.trust_score - 3, 0, 100);
      next.relationship_profile.rupture_load = clamp(state.relationship_profile.rupture_load + 16, 0, 100);
      next.temporal_context.interaction_momentum = clamp(state.temporal_context.interaction_momentum - 22, 0, 100);
      next.current_emotion_state.sparse_tags.anxiety = clamp((next.current_emotion_state.sparse_tags.anxiety ?? 0) + Math.round(29 * attachmentScale), 0, 100);
      next.current_emotion_state.sparse_tags.hurt = clamp((next.current_emotion_state.sparse_tags.hurt ?? 0) + Math.round(18 * attachmentScale), 0, 100);
      next.current_emotion_state.valence = clamp(state.current_emotion_state.valence - Math.round(18 * attachmentScale), -100, 100);
      next.current_emotion_state.arousal = clamp(state.current_emotion_state.arousal + Math.round(22 * attachmentScale), 0, 100);
      if (!next.cognitive_modifiers.some((modifier) => modifier.tag === 'feeling_ignored')) {
        next.cognitive_modifiers.push({
          tag: 'feeling_ignored',
          intensity: 64,
          ttl_hours: 24,
        });
      }
      next = expireAwaitContractInState(next).next_state;
    }
  }

  next.temporal_context.last_state_settled_at = input.now;

  return {
    next_state: next,
    debug: {
      dt_hours: Number(dtHours.toFixed(3)),
      await_contract_effect: {
        breach_level: breachLevel,
      },
    },
  };
}
