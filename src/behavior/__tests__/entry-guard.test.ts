import { describe, expect, it } from 'vitest';
import { decideBehaviorKernelEntry } from '../entry-guard.js';

describe('decideBehaviorKernelEntry', () => {
  it('rejects all triggers when mode is disabled', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'off',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
    });
  });

  it('admits heartbeat as a scheduler-only internal trigger', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'heartbeat',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'scheduler_only',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('forces guest preview user chat onto the limited path even when global mode is primary', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'primary',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      chat_surface: 'guest_preview',
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      chat_surface: 'guest_preview',
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits cron as a scheduler-only internal trigger', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'cron',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'scheduler_only',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits fact_sync as a state-only internal trigger', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'fact_sync',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits system_event state_update as a state-only internal trigger', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'system_event',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        system_event: {
          subtype: 'state_update',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      system_event_subtype: 'state_update',
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits system_event context_refresh as an s1-only internal trigger', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'system_event',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        system_event: {
          subtype: 'context_refresh',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 's1_only',
      reject_reasons: [],
      system_event_subtype: 'context_refresh',
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('keeps social_notification internal by default with no delivery scope', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'social_notification',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      social_notification_audit: {
        visibility: 'internal',
        promoted: false,
        delivery_scope: 'none',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits promoted social_notification with constrained visible delivery scope', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'social_notification',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        social_notification: {
          visibility: 'visible',
          delivery_scope: 'minimal',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      social_notification_audit: {
        visibility: 'visible',
        promoted: true,
        delivery_scope: 'minimal',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('keeps monetization_event subscription_change internal with no delivery scope', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'monetization_event',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        monetization_event: {
          subtype: 'subscription_change',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      monetization_event_subtype: 'subscription_change',
      monetization_event_audit: {
        acknowledgement_eligible: false,
        delivery_scope: 'none',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits monetization_event gift_received with constrained single-message delivery scope', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'monetization_event',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        monetization_event: {
          subtype: 'gift_received',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      monetization_event_subtype: 'gift_received',
      monetization_event_audit: {
        acknowledgement_eligible: true,
        delivery_scope: 'single',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits monetization_event tip_received with constrained single-message delivery scope when execution guarantees are present', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'monetization_event',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        monetization_event: {
          subtype: 'tip_received',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      monetization_event_subtype: 'tip_received',
      monetization_event_audit: {
        acknowledgement_eligible: true,
        delivery_scope: 'single',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('rejects monetization_event tip_received when governed visible execution guarantees are missing', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'monetization_event',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        monetization_event: {
          subtype: 'tip_received',
        },
      },
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['planner_contract_unavailable'],
      monetization_event_subtype: 'tip_received',
      monetization_event_audit: {
        acknowledgement_eligible: true,
        delivery_scope: 'single',
      },
    });
  });

  it('keeps monetization_event purchase_completed internal with no delivery scope', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'monetization_event',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        monetization_event: {
          subtype: 'purchase_completed',
        },
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      monetization_event_subtype: 'purchase_completed',
      monetization_event_audit: {
        acknowledgement_eligible: false,
        delivery_scope: 'none',
      },
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits user_message in limited mode under canary when all hard guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits direct_message in limited mode under canary when all hard guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'direct_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    });
  });

  it('admits supported triggers in full mode when all hard guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'primary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'full',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: true,
        tool_side_effects_allowed: true,
        media_side_effects_allowed: true,
      },
    });
  });

  it('admits proactive_authorized in limited mode when proactive-specific guarantees pass', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'proactive_authorized',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      proactive: {
        authorization_present: true,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
    });

    expect(result).toEqual({
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
      proactive: {
        authorization_present: true,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
    });
  });

  it('rejects proactive_authorized when proactive authorization detail is missing', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'proactive_authorized',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      proactive: {
        authorization_present: false,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['state_integrity_risk'],
      proactive: {
        authorization_present: false,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
    });
  });

  it('rejects supported triggers when hard readiness guarantees fail', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['planner_contract_unavailable'],
    });
  });

  it('lets domain boundary blocks outrank planner and s2 readiness checks', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'inherit',
      trigger: 'proactive_authorized',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: false,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      proactive: {
        authorization_present: true,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
      domain_policy: {
        domain_profile: 'creator_adult',
        interpretation_profile: 'creator_adult',
        semantic_frame: 'creator_bounded',
        planner_allowed_act_types: ['low_pressure_checkin'],
        proactive_allowed_act_types: ['low_pressure_checkin'],
        blocked_tone_tags: [],
        blocked_intimacy_modes: [],
        romantic_allowed: true,
        flirting_allowed: true,
        explicit_adult_allowed: false,
        roleplay_allowed: true,
        image_suggestion_allowed: true,
        voice_intimacy_allowed: true,
        goal_policy: {
          domain_goals: [],
          allowed_turn_goal_tags: [],
        },
        s2_route_policy: {
          route_family: 'adult',
          model_family_hint: 'creator_bounded',
          blocked_routes: [],
        },
        await_contract_max_urgency: 1,
        await_contract_repeated_high_urgency_cooldown_turns: 0,
        allow_outing_offer: true,
        boundary_blocked: true,
        boundary_reason: 'proactive_intimacy_blocked',
        creator_consent_present: true,
        proactive_intimacy_allowed: false,
        explicit_content_allowed: false,
        persona_fidelity_lock: false,
      },
    });

    expect(result).toMatchObject({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['policy_blocked'],
      proactive: {
        authorization_present: true,
        runtime_policy_authorized: true,
        consent_allowed: true,
        await_stack_clear: true,
      },
      domain_policy: {
        domain_profile: 'creator_adult',
        interpretation_profile: 'creator_adult',
        planner_allowed_act_types: ['low_pressure_checkin'],
        proactive_allowed_act_types: ['low_pressure_checkin'],
        await_contract_max_urgency: 1,
        allow_outing_offer: true,
        boundary_blocked: true,
        boundary_reason: 'proactive_intimacy_blocked',
        creator_consent_present: true,
        proactive_intimacy_allowed: false,
        explicit_content_allowed: false,
      },
    });
  });

  it('allows canary entry to opt into public-life side effects explicitly', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      public_life_side_effects_mode: 'on',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result.entry_mode).toBe('limited');
    expect(result.capabilities?.public_life_side_effects_allowed).toBe(true);
  });

  it('allows primary entry to disable public-life side effects explicitly', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'primary',
      public_life_side_effects_mode: 'off',
      trigger: 'user_message',
      runtime_state_available: true,
      planner_contract_available: true,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
    });

    expect(result.entry_mode).toBe('full');
    expect(result.capabilities?.public_life_side_effects_allowed).toBe(false);
  });

  it('rejects promoted social_notification when governed visible execution guarantees are missing', () => {
    const result = decideBehaviorKernelEntry({
      mode: 'canary',
      trigger: 'social_notification',
      runtime_state_available: true,
      planner_contract_available: false,
      s2_execution_available: true,
      policy_allows_entry: true,
      state_integrity_safe: true,
      execution_reliability_safe: true,
      trigger_details: {
        social_notification: {
          visibility: 'visible',
          delivery_scope: 'single',
        },
      },
    });

    expect(result).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['planner_contract_unavailable'],
      social_notification_audit: {
        visibility: 'visible',
        promoted: true,
        delivery_scope: 'single',
      },
    });
  });
});
