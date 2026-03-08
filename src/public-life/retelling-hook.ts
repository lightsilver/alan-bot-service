import type { DispatchInstance, EncounterOutcome } from './types.js';

export interface RetellingHook {
  hook_id: string;
  dispatch_instance_id: string;
  character_id: string;
  user_id: string;
  created_at: string;
  source_type: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
  event_anchor_summary: string;
  tellable_summary: string;
  retelling_pressure: 'low' | 'medium' | 'high';
  consumed: boolean;
}

export function deriveRetellingHook(input: {
  instance: DispatchInstance;
  primary_outcome: EncounterOutcome | null;
  created_at: string;
}): RetellingHook | null {
  if (input.instance.status !== 'completed' || !input.instance.completed_at || !input.instance.outcome_level) {
    return null;
  }

  const eventAnchor = input.instance.selected_hub
    ? `dispatch completed in ${input.instance.selected_hub}`
    : `dispatch completed from ${input.instance.dispatch_type}`;

  const tellableSummary = input.primary_outcome?.summary ?? input.instance.intent_summary;
  const retellingPressure = input.instance.outcome_level === 'primary_encounter_return'
    ? 'high'
    : input.instance.outcome_level === 'social_echo_return'
      ? 'medium'
      : 'low';

  return {
    hook_id: `retelling:${input.instance.character_id}:${input.instance.user_id}:${input.instance.dispatch_instance_id}`,
    dispatch_instance_id: input.instance.dispatch_instance_id,
    character_id: input.instance.character_id,
    user_id: input.instance.user_id,
    created_at: input.created_at,
    source_type: input.instance.outcome_level,
    event_anchor_summary: eventAnchor,
    tellable_summary: tellableSummary,
    retelling_pressure: retellingPressure,
    consumed: false,
  };
}
