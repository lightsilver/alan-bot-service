import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { System1Output } from '../types/index.js';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function mapLegacySystem1ToBehaviorInterpretation(input: {
  trigger: 'user_message' | 'direct_message';
  system1: System1Output;
}): EventInterpretationOutput {
  const emotions = input.system1.emotional_interpretation ?? {};
  const joy = Number(emotions.joy ?? 0);
  const sadness = Number(emotions.sadness ?? 0);
  const anger = Number(emotions.anger ?? 0);
  const anxiety = Number(emotions.anxiety ?? 0);
  const longing = Number(emotions.longing ?? 0);
  const trust = Number(emotions.trust ?? 0);

  const hurtLoad = sadness + anger + anxiety;
  const stance = trust >= 0.12 && hurtLoad >= 0.18
    ? 'accept_repair_but_mark_hurt'
    : trust <= 0.08 && hurtLoad >= 0.24
      ? 'hurt_and_withdrawing'
      : 'soft_approach';
  const replyPressure = stance === 'soft_approach'
    ? 'low'
    : stance === 'accept_repair_but_mark_hurt'
      ? 'medium'
      : 'low';
  const deliveryBias = stance === 'hurt_and_withdrawing'
    ? 'minimal'
    : 'short_split';

  return {
    event_interpretation: {
      timing_read: input.trigger,
      interaction_read: input.system1.event_classification.type,
      primary_meaning: input.system1.cognitive_projection || input.system1.event_classification.type,
      significance: Number(input.system1.event_classification.importance ?? 0),
    },
    signals: {
      warmth: clamp((joy + trust) * 10, 0, 100),
      engagement: clamp((longing + joy) * 10, 0, 100),
      repair: clamp(trust * 10, 0, 100),
      boundary: clamp((anger + anxiety) * 10, 0, 100),
    },
    affect_delta_hint: {
      valence: clamp((joy + trust - sadness - anger - anxiety) * 20, -100, 100),
      arousal: clamp((Math.abs(anger) + Math.abs(anxiety) + Math.abs(longing) + Math.abs(joy)) * 20, 0, 100),
      tags: Object.fromEntries(
        Object.entries(emotions)
          .filter(([, value]) => typeof value === 'number' && value > 0)
          .map(([key, value]) => [key, clamp(Number(value) * 100, 0, 100)]),
      ),
    },
    relationship_delta_hint: {
      trust: clamp(trust * 10, -8, 8),
      safety: clamp((trust - anxiety - anger) * 10, -15, 15),
      rupture_load: clamp(-(trust * 5) + ((anger + sadness) * 10), -20, 20),
      interaction_momentum: input.trigger === 'user_message' ? 6 : 0,
      initiative_habit: 0,
    },
    behavior_hint: {
      stance,
      urgency: clamp(Number(input.system1.event_classification.importance ?? 0) * 100, 0, 100),
      reply_pressure: replyPressure,
      delivery_bias: deliveryBias,
      await_reply_from_user: input.trigger === 'user_message',
    },
  };
}
