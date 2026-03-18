import type { DomainProfile } from '../behavior/state/types.js';
import type { PersonalityProfile } from '../behavior/state/personality-mapper.js';
import type { ProvenanceMap } from './provenance.js';


export interface ExternalAgentIdentity {
  did: string;
  handle: string;
  provider: string;
  public_profile_url: string;
  mailbox_address: string;
  verification_method: string;
  status: 'linked' | 'unverified' | 'disabled';
}

export type CharacterPackageClass = 'standard_character' | 'creator_twin';

export interface CharacterPackageIdentity {
  tenant_id: string;
  character_id: string;
  source_id: string;
}

export interface CharacterKernel {
  character_name: string;
  personality_profile: PersonalityProfile;
  relationship_seed: 'unknown' | 'safe_default' | 'review_required';
}


export interface BoundaryAndRisk {
  boundary_profile: 'safe_default' | 'review_required' | 'policy_restricted';
  runtime_domain_profile: DomainProfile;
}

export interface PolicyResolution {
  lifecycle_state: 'classified' | 'compiled_draft' | 'policy_resolved';
  activation_ready: boolean;
}

export interface ActivationState {
  lifecycle_state: 'compiled_draft' | 'activation_ready' | 'activated' | 'blocked';
  commissioning_state: 'compiled_draft' | 'activation_ready' | 'public_ready' | 'blocked';
  private_activation_ready: boolean;
  public_activation_ready: boolean;
  blockers: string[];
  warnings: string[];
}

export interface SocialExtension {
  public_life_enabled: boolean;
  delegated_public_shadow_ready: boolean;
}

export interface MicroAnchor {
  pattern: string;
  example_fragment: string;
  use_for?: string[];
}

export interface StyleEnvelope {
  identity_frame: string[];
  address_forms: {
    user_address: Record<string, string[]>;
    self_reference?: Record<string, string[]>;
    fallback_locale: string;
  };
  voice_traits: string[];
  speech_rules: string[];
  rhetorical_patterns: string[];
  emotional_expression_range: Record<string, {
    visibility: 'suppressed' | 'restrained' | 'moderate' | 'expressive';
    surfaces_as: string[];
  }>;
  relational_voice_modifiers?: {
    early?: string;
    mid?: string;
    deep?: string;
  };
  topic_voice_modifiers?: Record<string, string>;
  micro_anchors: MicroAnchor[];
}

export interface CanonicalCharacterPackage {
  identity: CharacterPackageIdentity;
  package_class: CharacterPackageClass;
  external_agent_identity?: ExternalAgentIdentity;
  character_kernel: CharacterKernel;
  boundary_and_risk: BoundaryAndRisk;
  policy_resolution: PolicyResolution;
  activation_state: ActivationState;
  social_extension: SocialExtension;
  style_envelope?: StyleEnvelope;
  provenance_map?: ProvenanceMap;
}

const DEFAULT_PERSONALITY: PersonalityProfile = {
  initiative: 50,
  inhibition: 50,
  expressivity: 50,
  attachment_need: 50,
  boundary_sensitivity: 50,
  conflict_reactivity: 50,
};

export function createEmptyCharacterPackage(input: CharacterPackageIdentity): CanonicalCharacterPackage {
  return {
    identity: { ...input },
    package_class: 'standard_character',
    character_kernel: {
      character_name: input.character_id,
      personality_profile: { ...DEFAULT_PERSONALITY },
      relationship_seed: 'unknown',
    },
    boundary_and_risk: {
      boundary_profile: 'safe_default',
      runtime_domain_profile: 'companion_safe',
    },
    policy_resolution: {
      lifecycle_state: 'compiled_draft',
      activation_ready: false,
    },
    activation_state: {
      lifecycle_state: 'compiled_draft',
      commissioning_state: 'compiled_draft',
      private_activation_ready: false,
      public_activation_ready: false,
      blockers: [],
      warnings: [],
    },
    social_extension: {
      public_life_enabled: false,
      delegated_public_shadow_ready: false,
    },
  };
}
