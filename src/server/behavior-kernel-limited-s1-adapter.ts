import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { System1Output } from '../types/index.js';
import type { ResolvedDomainPolicy } from '../behavior/domain-policy/index.js';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function hasTaskConfirmationIntent(input: System1Output): boolean {
  const meaning = `${input.cognitive_projection} ${input.event_classification.type}`.toLowerCase();
  const confirmCue =
    meaning.includes('confirm')
    || meaning.includes('confirmation')
    || meaning.includes('agree')
    || meaning.includes('accept')
    || meaning.includes('okay')
    || meaning.includes('ok')
    || meaning.includes('proceed');
  const concreteNextStepCue =
    meaning.includes('next step')
    || meaning.includes('plan')
    || meaning.includes('instruction')
    || meaning.includes('do that')
    || meaning.includes('go ahead');
  const curiosityCue =
    meaning.includes('question')
    || meaning.includes('curious')
    || meaning.includes('follow-up')
    || meaning.includes('follow up')
    || meaning.includes('wonder')
    || meaning.includes('ask');
  return confirmCue && concreteNextStepCue && !curiosityCue;
}

function hasRepairBidIntent(input: System1Output): boolean {
  const meaning = `${input.cognitive_projection} ${input.event_classification.type}`.toLowerCase();
  const repairReachCue =
    meaning.includes('trying to reconnect')
    || meaning.includes('actively trying to reconnect')
    || meaning.includes('mend')
    || meaning.includes('gentler again')
    || meaning.includes('softer again')
    || meaning.includes('make this gentler')
    || meaning.includes('make this better')
    || meaning.includes('make this right')
    || meaning.includes('ease back into this')
    || meaning.includes('closer again');
  const blockingCue =
    meaning.includes('question')
    || meaning.includes('curious')
    || meaning.includes('follow-up')
    || meaning.includes('follow up')
    || meaning.includes('next step')
    || meaning.includes('plan');
  return repairReachCue && !blockingCue;
}

function hasProtestBidIntent(input: System1Output): boolean {
  const meaning = `${input.cognitive_projection} ${input.event_classification.type}`.toLowerCase();
  const protestCue =
    meaning.includes('did not sit right')
    || meaning.includes("didn't sit right")
    || meaning.includes('did not feel good')
    || meaning.includes("didn't feel good")
    || meaning.includes('pushing back')
    || meaning.includes('push back')
    || meaning.includes('not okay with that')
    || meaning.includes('staying in contact')
    || meaning.includes('still here but');
  const blockingCue =
    meaning.includes('trying to reconnect')
    || meaning.includes('actively trying to reconnect')
    || meaning.includes('mend')
    || meaning.includes('dismissive')
    || meaning.includes('leave me alone')
    || meaning.includes('go away');
  return protestCue && !blockingCue;
}

export function mapLegacySystem1ToBehaviorInterpretation(input: {
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized' | 'system_event' | 'social_notification';
  system1: System1Output;
  domain_policy?: ResolvedDomainPolicy;
}): EventInterpretationOutput {
  const emotions = input.system1.emotional_interpretation ?? {};
  const joy = Number(emotions.joy ?? 0);
  const sadness = Number(emotions.sadness ?? 0);
  const anger = Number(emotions.anger ?? 0);
  const anxiety = Number(emotions.anxiety ?? 0);
  const longing = Number(emotions.longing ?? 0);
  const trust = Number(emotions.trust ?? 0);

  const hurtLoad = sadness + anger + anxiety;
  const meaning = input.system1.cognitive_projection || input.system1.event_classification.type;
  const lowerMeaning = meaning.toLowerCase();
  const chargedAmbiguity =
    lowerMeaning.includes('flirt')
    || lowerMeaning.includes('sexual')
    || lowerMeaning.includes('intimate')
    || lowerMeaning.includes('attached');
  const therapeuticBoundaryBoost = input.domain_policy?.s1_policy.interpretation_profile === 'therapeutic_support' && chargedAmbiguity
    ? 12
    : 0;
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
      primary_meaning: input.domain_policy?.s1_policy.interpretation_profile === 'therapeutic_support' && chargedAmbiguity
        ? `${input.domain_policy.s1_policy.semantic_frame}:${meaning}`
        : meaning,
      significance: Number(input.system1.event_classification.importance ?? 0),
    },
    signals: {
      warmth: clamp((joy + trust) * 10, 0, 100),
      engagement: clamp((longing + joy) * 10, 0, 100),
      repair: clamp(trust * 10, 0, 100),
      boundary: clamp(((anger + anxiety) * 10) + therapeuticBoundaryBoost, 0, 100),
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
      task_confirmation_intent: hasTaskConfirmationIntent(input.system1),
      repair_bid_intent: hasRepairBidIntent(input.system1),
      protest_bid_intent: hasProtestBidIntent(input.system1),
    },
  };
}
