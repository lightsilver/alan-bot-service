/**
 * Behavior Decision Logic — PRD v6.0 §6.3.1
 */

import type { ImpulseResult, SuppressionFatigue } from '../types/index.js';
import type { TriggerType, BehaviorDecision } from '../types/actions.js';

/**
 * Decide behavior based on impulse, trigger type, and suppression state.
 *
 * heartbeat / cron / social_notification / fact_sync / system_event:
 *   impulse >= threshold → reply
 *   else → suppress
 *
 * user_message / direct_message:
 *   3-stage decision:
 *   high impulse   -> reply
 *   medium impulse -> hesitate
 *   low impulse    -> suppress
 *
 *   When consecutive hesitate exceeds cap, force reply/suppress to avoid
 *   indefinite hanging.
 */
export function decideBehavior(
  impulse: ImpulseResult,
  trigger: TriggerType,
  suppression: SuppressionFatigue,
): BehaviorDecision {
  const { value, fire_threshold } = impulse;
  const nonInteractiveTriggers: TriggerType[] = [
    'heartbeat',
    'cron',
    'social_notification',
    'fact_sync',
    'system_event',
  ];

  // Non-interactive triggers: binary fire/suppress
  if (nonInteractiveTriggers.includes(trigger)) {
    return value >= fire_threshold ? 'reply' : 'suppress';
  }

  // Interactive triggers: user_message / direct_message — 3-stage decision.
  const effectiveValue = trigger === 'direct_message' ? value + 0.05 : value;
  const replyCutoff = Math.max(fire_threshold, 0.58);
  const suppressCutoff = Math.max(0.1, replyCutoff - 0.2);
  const maxConsecutiveHesitate = 2;

  if (effectiveValue >= replyCutoff) return 'reply';
  if (effectiveValue < suppressCutoff) return 'suppress';
  if (suppression.consecutive_hesitate >= maxConsecutiveHesitate) {
    return effectiveValue >= suppressCutoff + 0.05 ? 'reply' : 'suppress';
  }
  return 'hesitate';
}
