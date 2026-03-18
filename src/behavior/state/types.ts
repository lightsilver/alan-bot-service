export type DomainProfile = 'companion_safe' | 'therapeutic_support' | 'creator_adult';

export interface RuntimeStateIdentity {
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
}

export type AwaitContract =
  | { status: 'none' }
  | {
      status: 'active' | 'resolved' | 'expired';
      target: 'user' | 'character';
      kind: string;
      urgency: number;
      response_weight: number;
      temporal_bounds: {
        created_at: string;
        soft_expires_at: string;
        hard_expires_at: string;
        sleep_pause_enabled: boolean;
      };
      breach_penalty: {
        rupture_weight: 'low' | 'medium' | 'high';
        safety_weight: 'low' | 'medium' | 'high';
      };
    };

export interface CognitiveModifier {
  tag: string;
  intensity: number;
  ttl_hours: number;
}

export interface GoalStack {
  domain_goals: string[];
  character_goals: string[];
  turn_goals: string[];
}

export interface AdultDomainExtension {
  intimacy_score: number;
  sexual_tension: number;
  intimate_openness: number;
  erotic_confidence: number;
  role_preference?: Record<string, number>;
}

export interface DomainExtensions {
  creator_adult?: AdultDomainExtension;
}

export interface RuntimeState {
  schema_version: 1;
  identity: RuntimeStateIdentity;
  temporal_context: {
    last_user_message_at: string | null;
    last_character_message_at: string | null;
    last_state_settled_at: string | null;
    awaiting_reply_from: 'none' | 'user' | 'character';
    turn_count: number;
    cadence_baseline_hours: number;
    interaction_momentum: number;
  };
  relationship_profile: {
    familiarity_score: number;
    trust_score: number;
    attachment_score: number;
    safety_score: number;
    initiative_habit: number;
    rupture_load: number;
    power_dynamic: number;
  };
  personality_profile: {
    initiative: number;
    inhibition: number;
    expressivity: number;
    attachment_need: number;
    boundary_sensitivity: number;
    conflict_reactivity: number;
  };
  goal_stack: GoalStack;
  current_emotion_state: {
    valence: number;
    arousal: number;
    sparse_tags: Record<string, number>;
  };
  domain_extensions?: DomainExtensions;
  cognitive_modifiers: CognitiveModifier[];
  threshold_overrides: Record<string, number>;
  await_contract: AwaitContract;
}
