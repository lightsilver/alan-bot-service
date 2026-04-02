/**
 * System 1 — Mega-prompt builder.
 * PRD v6.0 §3.2
 */

import { randomBytes } from 'node:crypto';
import type { System1PromptParams, System1PromptResult } from './types.js';

const LANGUAGE_LABELS: Record<string, string> = {
  zh: 'Chinese (Mandarin)',
  en: 'English',
  ja: 'Japanese',
};

/**
 * Build the System 1 mega-prompt (system + messages).
 * System prompt is in English for best cross-language generalization.
 */
export function buildSystem1Prompt(params: System1PromptParams): System1PromptResult {
  const nonce = randomBytes(4).toString('hex');
  const langLabel = LANGUAGE_LABELS[params.language] ?? params.language;

  const system = [
    'You are a cognitive filter for an AI character. Your job is to process incoming events',
    'through the character\'s personality and emotional state, then output structured analysis',
    'via the process_event tool.',
    '',
    '## Character Cognitive Filter',
    params.characterFilter,
    '',
    '## Instructions',
    '- Classify the event type and importance from the character\'s perspective.',
    '- Interpret emotional impact as deltas (each between -0.3 and +0.3) on the 6 dimensions: joy, sadness, anger, anxiety, longing, trust.',
    '- Only include dimensions that are actually affected. Omit unchanged dimensions.',
    '- If custom emotions are provided, you may output custom_deltas (each between -0.3 and +0.3) for those names only.',
    '- Write cognitive_projection as the character\'s inner monologue — what they would think.',
    '- Review the World Info Directory below. Select 0-5 entry IDs whose content would be relevant to this conversation turn. Return [] if none apply. Do not guess — only select entries whose keys or labels clearly relate to the current topic.',
    `- Write impulse_narrative in ${langLabel} — this is the character's current impulse state.`,
    '- Decide if this event is worth saving to long-term memory.',
    '- If social context is provided, you may optionally decide to post a moment or react via social_actions. Only post when genuinely motivated.',
    '- Respect the relationship/runtime context if provided. Early-contact or non-boosted contexts should stay measured and should not be over-read as intimacy.',
    '',
    '## Execute-First Intent Recognition',
    '- If the user explicitly asks for more concrete action, continuation, or direct execution',
    '  (e.g. "来点动作", "继续", "别问了直接来", "just do it", "do something", "go ahead"),',
    '  classify the turn as an action demand, NOT a request for preference clarification.',
    '- For action-demand turns, cognitive_projection should reflect readiness to act,',
    '  not "need more data" or "should ask what they want."',
    '- Concrete examples of WRONG cognitive_projection for action-demand turns:',
    '  × "They seem unsatisfied. I should ask what kind of response they prefer."',
    '  × "I need to understand what they want before responding."',
    '- Concrete examples of CORRECT cognitive_projection for action-demand turns:',
    '  ✓ "They want me to do something concrete right now. Time to act."',
    '  ✓ "Not happy with the passivity. I should take initiative."',
    '',
    '## Output Quality',
    'For impulse_narrative:',
    '- Use concrete physical actions and sensations, not abstract emotional labels.',
    '- Banned expressions: "某种", "难以言表", "涌上来", "涌上心头", "胸腔共鸣", "心中涌起"',
    '- Write as the character\'s inner monologue in first person, not a narrator\'s commentary.',
    '- Ground feelings in specific physical details: temperature, texture, muscle tension, breathing pattern.',
    '',
    '## Output',
    'You MUST call the process_event tool with your analysis. Do not output plain text.',
  ].join('\n');

  // Build user message content
  const parts: string[] = [];

  // a. Current emotion state
  const emotionLines = Object.entries(params.emotionState)
    .map(([dim, val]) => `  ${dim}: ${(val as number).toFixed(3)}`)
    .join('\n');
  parts.push(`## Current Emotion State\n${emotionLines}`);

  if (params.customEmotions && params.customEmotions.length > 0) {
    const customLines = params.customEmotions
      .map((c) => `  ${c.name}: current=${c.current.toFixed(3)}, baseline=${c.baseline.toFixed(3)}, range=[${c.range[0].toFixed(3)}, ${c.range[1].toFixed(3)}]`)
      .join('\n');
    parts.push(`## Custom Emotions\n${customLines}`);
  }

  // b. Event content with nonce separators
  parts.push(
    `## Event (trigger: ${params.triggerType})`,
    `<<<EVENT_START_${nonce}>>>`,
    params.eventContent,
    `<<<EVENT_END_${nonce}>>>`,
  );

  // c. Previous impulse narrative
  if (params.previousImpulse) {
    parts.push(`## Previous Impulse\n${params.previousImpulse}`);
  }

  if (params.relationshipContext) {
    parts.push(`## Relationship Runtime Context\n${params.relationshipContext}`);
  }

  if (params.socialContext) {
    parts.push(params.socialContext);
  }

  // d. WI directory index
  if (params.wiDirectory && params.wiDirectory.length > 0) {
    const wiLines = params.wiDirectory
      .map(d => `- [${d.id}] ${d.keys} — ${d.label}`)
      .join('\n');
    parts.push(`## World Info Directory (${params.wiDirectory.length} entries)\nSelect 0-5 entry IDs relevant to this message. Return [] if none apply.\n${wiLines}`);
  }

  return {
    system,
    messages: [{ role: 'user', content: parts.join('\n\n') }],
  };
}
