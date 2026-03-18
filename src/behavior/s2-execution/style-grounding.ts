/**
 * Style Grounding — compacts a StyleEnvelope into imperative natural language
 * instructions for S2 system prompt injection. PRD §9.3 slot #2.
 */

import type { StyleEnvelope } from '../../character-compilation/types.js';

export interface StyleGroundingContext {
  locale: string;
  relationship_depth: 'early' | 'mid' | 'deep';
  current_topic?: string;
  current_act_type?: string;
}

export function compactStyleEnvelope(
  envelope: StyleEnvelope | undefined,
  context: StyleGroundingContext,
): string {
  if (!envelope) return '';

  const lines: string[] = [];

  // Identity — who you ARE
  if (envelope.identity_frame.length > 0) {
    lines.push(`You ARE ${envelope.identity_frame.join(', ')}.`);
    lines.push('You MUST stay in this identity at all times. Do not break character.');
  }

  // Address forms — how you address the user and yourself
  const locale = context.locale || envelope.address_forms.fallback_locale;
  const userAddr = envelope.address_forms.user_address[locale]
    ?? envelope.address_forms.user_address[envelope.address_forms.fallback_locale]
    ?? [];
  if (userAddr.length > 0) {
    lines.push(`You MUST address the user as: ${userAddr.join(' or ')}.`);
  }
  const selfRef = envelope.address_forms.self_reference?.[locale]
    ?? envelope.address_forms.self_reference?.[envelope.address_forms.fallback_locale];
  if (selfRef && selfRef.length > 0) {
    lines.push(`You MUST refer to yourself as: ${selfRef.join(' or ')}.`);
  }

  // Voice traits — how you speak
  if (envelope.voice_traits.length > 0) {
    lines.push(`Your voice is: ${envelope.voice_traits.join(', ')}.`);
    lines.push('Every sentence you produce MUST reflect these voice traits.');
  }

  // Speech rules — hard constraints
  if (envelope.speech_rules.length > 0) {
    for (const rule of envelope.speech_rules) {
      lines.push(`Speech rule: ${rule}`);
    }
  }

  // Relational voice modifier — adjust by relationship depth
  if (envelope.relational_voice_modifiers) {
    const mod = envelope.relational_voice_modifiers[context.relationship_depth];
    if (mod) {
      lines.push(`Current relational tone: ${mod}.`);
    }
  }

  // Topic voice modifier
  if (context.current_topic && envelope.topic_voice_modifiers) {
    const topicMod = envelope.topic_voice_modifiers[context.current_topic];
    if (topicMod) {
      lines.push(`When discussing ${context.current_topic}, adopt a ${topicMod} tone.`);
    }
  }

  // Micro anchors — example speech fragments to ground the style
  if (envelope.micro_anchors.length > 0) {
    let selected = envelope.micro_anchors;
    if (context.current_act_type) {
      const matched = envelope.micro_anchors.filter(
        a => a.use_for?.includes(context.current_act_type!) ?? false,
      );
      if (matched.length > 0) selected = matched;
    }
    const fragments = selected.slice(0, 3);
    if (fragments.length > 0) {
      lines.push('Reference speech fragments (use similar phrasing patterns):');
      for (const f of fragments) {
        lines.push(`  - "${f.example_fragment}" (${f.pattern})`);
      }
    }
  }

  // Emotional expression range
  const emotionKeys = Object.keys(envelope.emotional_expression_range);
  if (emotionKeys.length > 0) {
    const emotionRules = emotionKeys.map(emotion => {
      const e = envelope.emotional_expression_range[emotion];
      return `${emotion}: ${e.visibility}, surfaces as ${e.surfaces_as.join('/')}`;
    });
    lines.push(`Emotional expression: ${emotionRules.join('; ')}.`);
  }

  if (lines.length === 0) return '';

  return lines.join('\n');
}
