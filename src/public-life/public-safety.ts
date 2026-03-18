/**
 * Public Safety & Privacy Enforcement — strip adult/intimate fields for public contexts.
 * PRD §13.5
 */

import type { DelegatedPublicShadow } from './types.js';
import type { RuntimeState, DomainProfile } from '../behavior/state/types.js';

export interface DesensitizationProfile {
  stripped_fields: string[];
  policy_overrides: string[];
}

export interface PublicPolicyOverlay {
  forced_domain_profile: DomainProfile;
  explicit_content_blocked: boolean;
  intimacy_fields_stripped: boolean;
  adult_extension_stripped: boolean;
}

const PUBLIC_SAFE_DOMAIN: DomainProfile = 'companion_safe';

export function deriveDesensitizedShadow(
  shadow: DelegatedPublicShadow,
  state: RuntimeState,
): { shadow: DelegatedPublicShadow; profile: DesensitizationProfile } {
  const stripped_fields: string[] = [];

  // Strip adult domain extensions from any public surface
  if (state.domain_extensions?.creator_adult) {
    stripped_fields.push(
      'domain_extensions.creator_adult.intimacy_score',
      'domain_extensions.creator_adult.sexual_tension',
      'domain_extensions.creator_adult.intimate_openness',
      'domain_extensions.creator_adult.erotic_confidence',
      'domain_extensions.creator_adult.role_preference',
    );
  }

  // Strip high-arousal emotion from public view
  if (state.current_emotion_state.arousal > 70) {
    stripped_fields.push('current_emotion_state.arousal');
  }

  // Strip sparse tags that are intimate in nature
  const intimateTags = ['desire', 'lust', 'yearning', 'craving', 'arousal'];
  for (const tag of intimateTags) {
    if (state.current_emotion_state.sparse_tags[tag] !== undefined) {
      stripped_fields.push(`current_emotion_state.sparse_tags.${tag}`);
    }
  }

  return {
    shadow,
    profile: {
      stripped_fields,
      policy_overrides: stripped_fields.length > 0 ? ['forced_companion_safe'] : [],
    },
  };
}

export function applyPublicPolicyOverlay(state: RuntimeState): PublicPolicyOverlay {
  const isAdult = state.identity.domain_profile === 'creator_adult';
  const hasAdultExt = state.domain_extensions?.creator_adult !== undefined;

  return {
    forced_domain_profile: PUBLIC_SAFE_DOMAIN,
    explicit_content_blocked: true,
    intimacy_fields_stripped: isAdult || hasAdultExt,
    adult_extension_stripped: hasAdultExt,
  };
}

export function shouldBlockPublicDispatch(state: RuntimeState): { blocked: boolean; reason?: string } {
  // Block public dispatch if emotional state is too volatile
  if (state.current_emotion_state.arousal > 85) {
    return { blocked: true, reason: 'emotional arousal too high for public context' };
  }

  // Block if rupture load is high (character is in distress)
  if (state.relationship_profile.rupture_load > 80) {
    return { blocked: true, reason: 'high rupture load — character should focus on private repair' };
  }

  return { blocked: false };
}
