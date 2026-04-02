import { deriveThresholdOverrides } from '../behavior/state/threshold-overrides.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type {
  FieldAuditMode,
  FieldAuditObservation,
  FieldAuditReport,
  FieldAuditWitness,
} from '../types/debug.js';

type ActiveAuditMode = Exclude<FieldAuditMode, 'off'>;

interface FieldAuditInput {
  mode: ActiveAuditMode;
  eventTimestamp: string;
  requestOverlay?: Record<string, unknown> | null;
  behaviorStatePre?: RuntimeState | null;
  behaviorStatePost?: RuntimeState | null;
  promptContext?: {
    behavior_runtime_context?: string | null;
    social_context?: string | null;
  } | null;
  system1?: Record<string, unknown> | null;
  cardData?: Record<string, unknown> | null;
  metrics?: Record<string, unknown> | null;
  displaySegments?: unknown[] | null;
  displaySegmentSource?: 'explicit' | 'parser_fallback' | string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function cloneValue<T>(value: T): T {
  if (value === undefined) return value;
  return structuredClone(value);
}

function serialize(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getPath(source: Record<string, unknown> | null | undefined, path: string): unknown {
  if (!source) return undefined;
  const parts = path.split('.');
  let current: unknown = source;
  for (const part of parts) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function buildObservation(
  phase: FieldAuditObservation['phase'],
  module: string,
  detail: string,
  value?: unknown,
): FieldAuditObservation {
  return value === undefined
    ? { phase, module, detail }
    : { phase, module, detail, value: cloneValue(value) };
}

function hasPromptText(prompt: string, patterns: string[]): boolean {
  return patterns.some((pattern) => prompt.includes(pattern));
}

function computeXpRuntimeDetails(
  relationship: Record<string, unknown> | null,
  requestOverlay: Record<string, unknown> | null,
): Record<string, unknown> | undefined {
  if (!relationship) return undefined;
  const xpRaw = relationship.xp;
  if (typeof xpRaw !== 'number') return undefined;
  const dials = asRecord(requestOverlay?.emotion_dials);
  const effectiveLevel = typeof relationship.effective_level === 'number' ? relationship.effective_level : null;
  const warmthBoosted = relationship.warmth_boosted === true;
  const expressiveness = typeof dials?.expressiveness === 'number' ? dials.expressiveness : null;
  const restraint = typeof dials?.restraint === 'number' ? dials.restraint : null;
  const progressionTier = xpRaw < 100 ? 'newcomer' : xpRaw < 500 ? 'familiar' : xpRaw < 2000 ? 'companion' : 'bonded';
  const earlyContact = effectiveLevel !== null && effectiveLevel <= 1 && !warmthBoosted;
  return {
    xp: xpRaw,
    progression_tier: progressionTier,
    early_contact: earlyContact,
    max_dialogue_units: earlyContact
      ? (expressiveness !== null && expressiveness > 60 ? 3 : 2)
      : progressionTier === 'bonded' ? 5 : 4,
    max_questions: earlyContact
      ? (restraint !== null && restraint >= 55 ? 0 : 1)
      : progressionTier === 'bonded' ? 3 : 2,
    max_narration_beats: earlyContact ? 1 : progressionTier === 'bonded' ? 3 : 2,
  };
}

function buildThresholdComputedValue(postState: RuntimeState | null | undefined, key: string): number | undefined {
  if (!postState) return undefined;
  return (deriveThresholdOverrides(postState)[key] as number | undefined) ?? 0;
}

function summarizePowerDynamic(value: number | undefined): Record<string, unknown> | undefined {
  if (typeof value !== 'number') return undefined;
  return {
    planner_band: value === 0 ? 'neutral_zero' : value <= 40 ? 'submissive' : value >= 60 ? 'dominant' : 'neutral_mid',
    raw: value,
  };
}

function buildWitness(input: {
  field: string;
  layer: FieldAuditWitness['layer'];
  source: string[];
  pre_value?: unknown;
  input_value?: unknown;
  computed_value?: unknown;
  post_value?: unknown;
  consumed_by?: string[];
  observations?: FieldAuditObservation[];
  notes?: string[];
  expected_empty?: boolean;
}): FieldAuditWitness {
  const consumedBy = [...(input.consumed_by ?? [])];
  const observations = [...(input.observations ?? [])];
  const notes = [...(input.notes ?? [])];
  const hasSignal =
    input.pre_value !== undefined
    || input.input_value !== undefined
    || input.computed_value !== undefined
    || input.post_value !== undefined
    || consumedBy.length > 0
    || observations.length > 0;
  const hasMaterialSignal =
    input.pre_value !== undefined
    || input.input_value !== undefined
    || input.computed_value !== undefined
    || input.post_value !== undefined
    || consumedBy.length > 0
    || observations.some((obs) => obs.value !== undefined);

  let verdict: FieldAuditWitness['verdict'] = 'missing_evidence';
  const postIsEmptyObject = input.post_value && typeof input.post_value === 'object' && !Array.isArray(input.post_value) && Object.keys(input.post_value as Record<string, unknown>).length === 0;
  const postIsEmptyArray = Array.isArray(input.post_value) && input.post_value.length === 0;
  if (input.expected_empty) {
    verdict = 'expected_empty';
  } else if ((postIsEmptyArray || postIsEmptyObject || input.post_value === undefined) && input.computed_value === 0) {
    verdict = 'expected_empty';
  } else if (hasMaterialSignal || (hasSignal && input.computed_value !== undefined)) {
    verdict = 'verified';
  }
  if (
    verdict === 'verified'
    && input.pre_value !== undefined
    && input.post_value !== undefined
    && serialize(input.pre_value) === serialize(input.post_value)
    && observations.every((obs) => obs.phase !== 'write')
  ) {
    verdict = 'expected_static';
  }

  return {
    field: input.field,
    layer: input.layer,
    source: input.source,
    pre_value: cloneValue(input.pre_value),
    input_value: cloneValue(input.input_value),
    computed_value: cloneValue(input.computed_value),
    post_value: cloneValue(input.post_value),
    consumed_by: consumedBy,
    observations,
    verdict,
    notes,
  };
}

export function buildFieldAuditReport(input: FieldAuditInput): FieldAuditReport {
  const prompt = input.promptContext?.behavior_runtime_context ?? '';
  const overlay = asRecord(input.requestOverlay);
  const relationship = asRecord(overlay?.relationship);
  const emotionDials = asRecord(overlay?.emotion_dials);
  const system1 = asRecord(input.system1);
  const cardData = asRecord(input.cardData);
  const metrics = asRecord(input.metrics);
  const pre = input.behaviorStatePre ?? null;
  const post = input.behaviorStatePost ?? null;

  const witnesses: FieldAuditWitness[] = [];
  const add = (witness: FieldAuditWitness) => witnesses.push(witness);

  add(buildWitness({
    field: 'request_runtime.effective_level',
    layer: 'request-runtime',
    source: ['request_overlay.relationship.effective_level'],
    input_value: relationship?.effective_level,
    consumed_by: hasPromptText(prompt, ['Effective relationship level:', '有效关系层级', '当前关系']) ? ['prompt_context.behavior_runtime_context'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'request overlay relationship effective_level captured', relationship?.effective_level),
      buildObservation('consume', 'field-audit', 'prompt context may reference effective relationship level'),
    ],
  }));
  add(buildWitness({
    field: 'request_runtime.warmth_boosted',
    layer: 'request-runtime',
    source: ['request_overlay.relationship.warmth_boosted'],
    input_value: relationship?.warmth_boosted,
    computed_value: relationship?.warmth_boosted === true ? 'boosted' : 'neutral',
    observations: [buildObservation('read', 'field-audit', 'request overlay warmth_boosted captured', relationship?.warmth_boosted)],
  }));
  add(buildWitness({
    field: 'request_runtime.xp',
    layer: 'request-runtime',
    source: ['request_overlay.relationship.xp'],
    input_value: relationship?.xp,
    computed_value: computeXpRuntimeDetails(relationship, overlay),
    observations: [
      buildObservation('read', 'field-audit', 'request overlay xp captured', relationship?.xp),
      buildObservation('compute', 'field-audit', 'pipeline runtime budget derivation reconstructed from overlay relationship/xp'),
    ],
    notes: ['xp is validated through reconstructed progression tier and budget calculation'],
  }));
  add(buildWitness({
    field: 'request_runtime.level',
    layer: 'request-runtime',
    source: ['request_overlay.relationship.level'],
    input_value: relationship?.level,
    observations: [buildObservation('read', 'field-audit', 'request overlay level captured', relationship?.level)],
  }));

  for (const dialField of ['intensity', 'resilience', 'expressiveness', 'restraint']) {
    add(buildWitness({
      field: `request_runtime.${dialField}`,
      layer: 'request-runtime',
      source: [`request_overlay.emotion_dials.${dialField}`],
      input_value: emotionDials?.[dialField],
      consumed_by: hasPromptText(prompt, ['Emotion dials:', '情绪拨盘']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', `request overlay emotion_dials.${dialField} captured`, emotionDials?.[dialField]),
      ],
    }));
  }

  add(buildWitness({
    field: 'request_runtime.installed_skills',
    layer: 'request-runtime',
    source: ['request_overlay.installed_skills'],
    input_value: overlay?.installed_skills,
    consumed_by: hasPromptText(prompt, ['Installed skills:', '已装技能：', '已安装技能：']) ? ['prompt_context.behavior_runtime_context'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'request overlay installed_skills captured', overlay?.installed_skills),
      buildObservation('consume', 'field-audit', 'prompt context skill lines checked'),
    ],
  }));
  add(buildWitness({
    field: 'request_runtime.active_scenario',
    layer: 'request-runtime',
    source: ['request_overlay.active_scenario'],
    input_value: overlay?.active_scenario,
    consumed_by: hasPromptText(prompt, ['Active scenario:', '当前场景：']) ? ['prompt_context.behavior_runtime_context'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'request overlay active_scenario captured', overlay?.active_scenario),
      buildObservation('consume', 'field-audit', 'prompt context scenario lines checked'),
    ],
  }));

  add(buildWitness({
    field: 'card_data.system_prompt',
    layer: 'card/package',
    source: ['card_data.system_prompt'],
    input_value: cardData?.system_prompt,
    observations: [buildObservation('read', 'field-audit', 'card data system_prompt captured', cardData?.system_prompt)],
  }));
  add(buildWitness({
    field: 'card_data.post_history_instructions',
    layer: 'card/package',
    source: ['card_data.post_history_instructions'],
    input_value: cardData?.post_history_instructions,
    observations: [buildObservation('read', 'field-audit', 'card data post_history_instructions captured', cardData?.post_history_instructions)],
  }));
  add(buildWitness({
    field: 'card_data.mes_example',
    layer: 'card/package',
    source: ['card_data.mes_example'],
    input_value: cardData?.mes_example,
    observations: [buildObservation('read', 'field-audit', 'card data mes_example captured', cardData?.mes_example)],
  }));
  add(buildWitness({
    field: 'card_data.output_style',
    layer: 'card/package',
    source: ['metrics.output_style'],
    post_value: metrics?.output_style,
    observations: [buildObservation('write', 'field-audit', 'resolved output_style captured from coordinator metrics', metrics?.output_style)],
  }));
  add(buildWitness({
    field: 'card_data.custom_emotions',
    layer: 'card/package',
    source: ['card_data.behavioral_engine.custom_emotions'],
    input_value: getPath(cardData, 'behavioral_engine.custom_emotions'),
    expected_empty: getPath(cardData, 'behavioral_engine.custom_emotions') === undefined,
    observations: [buildObservation('read', 'field-audit', 'card data custom emotions captured', getPath(cardData, 'behavioral_engine.custom_emotions'))],
  }));

  add(buildWitness({
    field: 'card_data.behavior_profile',
    layer: 'card/package',
    source: ['card_data.behavior_profile'],
    input_value: cardData?.behavior_profile,
    consumed_by: cardData?.behavior_profile ? ['pipeline.behaviorProfileContext'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'card data behavior_profile captured', cardData?.behavior_profile),
      buildObservation('consume', 'field-audit', 'primary prompt behavior profile context is expected when card behavior profile exists'),
    ],
  }));
  add(buildWitness({
    field: 's1.cognitive_projection',
    layer: 'S1',
    source: ['system1.cognitive_projection'],
    input_value: system1?.cognitive_projection,
    consumed_by: system1?.cognitive_projection ? ['pipeline.cognitiveProjectionContext'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'system1 cognitive_projection captured', system1?.cognitive_projection),
    ],
  }));

  if (pre && post) {
    const relationshipFields: Array<[string, unknown, unknown, unknown?]> = [
      ['relationship_profile.familiarity_score', pre.relationship_profile.familiarity_score, post.relationship_profile.familiarity_score],
      ['relationship_profile.trust_score', pre.relationship_profile.trust_score, post.relationship_profile.trust_score],
      ['relationship_profile.attachment_score', pre.relationship_profile.attachment_score, post.relationship_profile.attachment_score],
      ['relationship_profile.safety_score', pre.relationship_profile.safety_score, post.relationship_profile.safety_score],
      ['relationship_profile.initiative_habit', pre.relationship_profile.initiative_habit, post.relationship_profile.initiative_habit],
      ['relationship_profile.rupture_load', pre.relationship_profile.rupture_load, post.relationship_profile.rupture_load],
      ['relationship_profile.power_dynamic', pre.relationship_profile.power_dynamic, post.relationship_profile.power_dynamic, summarizePowerDynamic(post.relationship_profile.power_dynamic)],
    ];
    for (const [field, preValue, postValue, computedValue] of relationshipFields) {
      const consumedBy =
        field === 'relationship_profile.power_dynamic' && hasPromptText(prompt, ['Power dynamic leans', '权力动态偏'])
          ? ['prompt_context.behavior_runtime_context']
          : [];
      add(buildWitness({
        field,
        layer: 'behavior-state',
        source: [`behavior_state_pre.${field}`, `behavior_state_post.${field}`],
        pre_value: preValue,
        post_value: postValue,
        computed_value: computedValue,
        consumed_by: consumedBy,
        observations: [
          buildObservation('read', 'field-audit', `pre-state ${field} captured`, preValue),
          buildObservation('write', 'field-audit', `post-state ${field} captured`, postValue),
          ...(computedValue !== undefined
            ? [buildObservation('compute', 'field-audit', `${field} derived runtime band reconstructed`, computedValue)]
            : []),
        ],
      }));
    }

    const personalityFields: Array<[string, number, number, string[]]> = [
      ['personality_profile.initiative', pre.personality_profile.initiative, post.personality_profile.initiative, ['Personality initiative', '人格主动性']],
      ['personality_profile.inhibition', pre.personality_profile.inhibition, post.personality_profile.inhibition, ['Personality inhibition', '人格抑制']],
      ['personality_profile.expressivity', pre.personality_profile.expressivity, post.personality_profile.expressivity, ['Personality leans expressive', '人格偏向表达丰富']],
      ['personality_profile.attachment_need', pre.personality_profile.attachment_need, post.personality_profile.attachment_need, ['High attachment need', '依恋需求较高', 'Low attachment need', '依恋需求较低']],
      ['personality_profile.boundary_sensitivity', pre.personality_profile.boundary_sensitivity, post.personality_profile.boundary_sensitivity, ['Boundary sensitivity', '边界敏感度']],
      ['personality_profile.conflict_reactivity', pre.personality_profile.conflict_reactivity, post.personality_profile.conflict_reactivity, ['High conflict reactivity', '冲突反应性较高', 'Low conflict reactivity', '冲突反应性较低']],
    ];
    for (const [field, preValue, postValue, patterns] of personalityFields) {
      add(buildWitness({
        field,
        layer: 'behavior-state',
        source: [`behavior_state_pre.${field}`, `behavior_state_post.${field}`],
        pre_value: preValue,
        post_value: postValue,
        consumed_by: hasPromptText(prompt, patterns) ? ['prompt_context.behavior_runtime_context'] : [],
        observations: [
          buildObservation('read', 'field-audit', `pre-state ${field} captured`, preValue),
          buildObservation('write', 'field-audit', `post-state ${field} captured`, postValue),
        ],
      }));
    }

    for (const goalField of ['domain_goals', 'character_goals', 'turn_goals'] as const) {
      add(buildWitness({
        field: `goal_stack.${goalField}`,
        layer: 'behavior-state',
        source: [`behavior_state_pre.goal_stack.${goalField}`, `behavior_state_post.goal_stack.${goalField}`],
        pre_value: pre.goal_stack[goalField],
        post_value: post.goal_stack[goalField],
        consumed_by: hasPromptText(prompt, ['Domain goals:', 'Character goals:', 'Turn goals:', '领域目标', '角色目标']) ? ['prompt_context.behavior_runtime_context'] : [],
        observations: [
          buildObservation('read', 'field-audit', `pre-state goal_stack.${goalField} captured`, pre.goal_stack[goalField]),
          buildObservation('write', 'field-audit', `post-state goal_stack.${goalField} captured`, post.goal_stack[goalField]),
        ],
      }));
    }

    add(buildWitness({
      field: 'current_emotion_state.valence',
      layer: 'behavior-state',
      source: ['behavior_state_pre.current_emotion_state.valence', 'behavior_state_post.current_emotion_state.valence'],
      pre_value: pre.current_emotion_state.valence,
      post_value: post.current_emotion_state.valence,
      consumed_by: hasPromptText(prompt, ['Overall affect is', '当前整体情绪']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', 'pre-state emotion valence captured', pre.current_emotion_state.valence),
        buildObservation('write', 'field-audit', 'post-state emotion valence captured', post.current_emotion_state.valence),
      ],
    }));
    add(buildWitness({
      field: 'current_emotion_state.arousal',
      layer: 'behavior-state',
      source: ['behavior_state_pre.current_emotion_state.arousal', 'behavior_state_post.current_emotion_state.arousal'],
      pre_value: pre.current_emotion_state.arousal,
      post_value: post.current_emotion_state.arousal,
      consumed_by: hasPromptText(prompt, ['Arousal is', '唤醒度']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', 'pre-state emotion arousal captured', pre.current_emotion_state.arousal),
        buildObservation('write', 'field-audit', 'post-state emotion arousal captured', post.current_emotion_state.arousal),
      ],
    }));
    add(buildWitness({
      field: 'current_emotion_state.sparse_tags',
      layer: 'behavior-state',
      source: ['behavior_state_pre.current_emotion_state.sparse_tags', 'behavior_state_post.current_emotion_state.sparse_tags'],
      pre_value: pre.current_emotion_state.sparse_tags,
      post_value: post.current_emotion_state.sparse_tags,
      consumed_by: hasPromptText(prompt, ['Current emotion signals:', '当前情绪信号']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', 'pre-state sparse emotion tags captured', pre.current_emotion_state.sparse_tags),
        buildObservation('write', 'field-audit', 'post-state sparse emotion tags captured', post.current_emotion_state.sparse_tags),
      ],
    }));

    const thresholdKeys = [
      'trigger_initiative',
      'trigger_protest',
      'trigger_repair',
      'trigger_closure',
    ];
    for (const key of thresholdKeys) {
      const computed = buildThresholdComputedValue(post, key);
      add(buildWitness({
        field: `threshold_overrides.${key}`,
        layer: 'behavior-state',
        source: [`behavior_state_post.threshold_overrides.${key}`],
        computed_value: computed,
        post_value: post.threshold_overrides[key],
        consumed_by: hasPromptText(prompt, ['Threshold overrides:', '阈值覆盖']) ? ['prompt_context.behavior_runtime_context'] : [],
        observations: [
          buildObservation('compute', 'field-audit', `${key} reconstructed from post-state threshold derivation`, computed),
          buildObservation('write', 'field-audit', `${key} observed in persisted threshold_overrides`, post.threshold_overrides[key]),
        ],
      }));
    }

    add(buildWitness({
      field: 'cognitive_modifiers[*]',
      layer: 'behavior-state',
      source: ['behavior_state_pre.cognitive_modifiers', 'behavior_state_post.cognitive_modifiers'],
      pre_value: pre.cognitive_modifiers,
      post_value: post.cognitive_modifiers,
      consumed_by: hasPromptText(prompt, ['Cognitive modifiers:', '认知修饰器：']) ? ['prompt_context.behavior_runtime_context'] : [],
    observations: [
      buildObservation('read', 'field-audit', 'pre-state cognitive modifiers captured', pre.cognitive_modifiers),
      buildObservation('compute', 'field-audit', 'cognitive modifiers evaluated for active tag read-back and expected-empty status', post.cognitive_modifiers.length === 0 ? 'no_active_modifiers' : post.cognitive_modifiers),
      buildObservation('write', 'field-audit', 'post-state cognitive modifiers captured', post.cognitive_modifiers),
    ],
      expected_empty: post.cognitive_modifiers.length === 0,
      notes: post.cognitive_modifiers.length === 0
        ? ['empty cognitive_modifiers is expected unless breach/time-sync or planner delivery paths activate a modifier']
        : [],
    }));

    add(buildWitness({
      field: 'await_contract',
      layer: 'behavior-state',
      source: ['behavior_state_pre.await_contract', 'behavior_state_post.await_contract'],
      pre_value: pre.await_contract,
      post_value: post.await_contract,
      consumed_by: hasPromptText(prompt, ['Await contract active', '等待合约']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', 'pre-state await_contract captured', pre.await_contract),
        buildObservation('write', 'field-audit', 'post-state await_contract captured', post.await_contract),
      ],
    }));
    add(buildWitness({
      field: 'temporal_context.interaction_momentum',
      layer: 'behavior-state',
      source: ['behavior_state_pre.temporal_context.interaction_momentum', 'behavior_state_post.temporal_context.interaction_momentum'],
      pre_value: pre.temporal_context.interaction_momentum,
      post_value: post.temporal_context.interaction_momentum,
      consumed_by: hasPromptText(prompt, ['Interaction momentum:', '互动动量']) ? ['prompt_context.behavior_runtime_context'] : [],
      observations: [
        buildObservation('read', 'field-audit', 'pre-state interaction_momentum captured', pre.temporal_context.interaction_momentum),
        buildObservation('write', 'field-audit', 'post-state interaction_momentum captured', post.temporal_context.interaction_momentum),
      ],
    }));
  }

  add(buildWitness({
    field: 's1.event_classification.importance',
    layer: 'S1',
    source: ['system1.event_classification.importance'],
    input_value: getPath(system1, 'event_classification.importance'),
    observations: [buildObservation('read', 'field-audit', 'system1 event classification importance captured', getPath(system1, 'event_classification.importance'))],
  }));
  add(buildWitness({
    field: 's1.emotional_interpretation',
    layer: 'S1',
    source: ['system1.emotional_interpretation'],
    input_value: system1?.emotional_interpretation,
    observations: [buildObservation('read', 'field-audit', 'system1 emotional interpretation captured', system1?.emotional_interpretation)],
  }));
  add(buildWitness({
    field: 's1.wi_expansion',
    layer: 'S1',
    source: ['system1.wi_expansion'],
    input_value: system1?.wi_expansion,
    observations: [buildObservation('read', 'field-audit', 'system1 wi_expansion captured', system1?.wi_expansion)],
  }));
  add(buildWitness({
    field: 's1.memory_consolidation',
    layer: 'S1',
    source: ['system1.memory_consolidation'],
    input_value: system1?.memory_consolidation,
    observations: [buildObservation('read', 'field-audit', 'system1 memory consolidation captured', system1?.memory_consolidation)],
  }));
  add(buildWitness({
    field: 's1.custom_deltas',
    layer: 'S1',
    source: ['system1.custom_deltas'],
    input_value: system1?.custom_deltas,
    expected_empty: system1?.custom_deltas === undefined,
    observations: [buildObservation('read', 'field-audit', 'system1 custom_deltas captured', system1?.custom_deltas)],
  }));
  add(buildWitness({
    field: 's1.social_actions',
    layer: 'S1',
    source: ['system1.social_actions'],
    input_value: system1?.social_actions,
    expected_empty: system1?.social_actions === undefined,
    observations: [buildObservation('read', 'field-audit', 'system1 social_actions captured', system1?.social_actions)],
  }));
  add(buildWitness({
    field: 'transport.display_segments',
    layer: 'transport',
    source: ['result.display_segments'],
    post_value: input.displaySegments ?? undefined,
    computed_value: input.displaySegmentSource ?? undefined,
    observations: [
      buildObservation('write', 'field-audit', 'display segments captured from final delivery projection', input.displaySegments ?? undefined),
      buildObservation('compute', 'field-audit', 'display segment source captured', input.displaySegmentSource ?? undefined),
    ],
  }));
  add(buildWitness({
    field: 'transport.chunk_streaming',
    layer: 'transport',
    source: ['delivery_projection.display_segments'],
    computed_value: input.displaySegments ? 'reply_transport_observed' : undefined,
    observations: [buildObservation('compute', 'field-audit', 'chunk/segment transport witness inferred from delivery projection presence', input.displaySegments ? 'segmented_delivery_present' : undefined)],
  }));
  add(buildWitness({
    field: 'transport.first_visible_token',
    layer: 'transport',
    source: ['metrics.first_visible_token_ms'],
    input_value: metrics?.first_visible_token_ms,
    observations: [buildObservation('read', 'field-audit', 'first_visible_token metric checked', metrics?.first_visible_token_ms)],
  }));

  const summary = witnesses.reduce(
    (acc, witness) => {
      acc.total_fields += 1;
      acc[witness.verdict] += 1;
      return acc;
    },
    {
      total_fields: 0,
      verified: 0,
      expected_empty: 0,
      expected_static: 0,
      missing_evidence: 0,
    } satisfies FieldAuditReport['summary'],
  );

  return {
    mode: input.mode,
    generated_at: input.eventTimestamp,
    summary,
    witnesses,
  };
}

export function formatFieldAuditLogLines(report: FieldAuditReport): string[] {
  return report.witnesses.map((witness) => {
    const phases = witness.observations.map((obs) => `${obs.phase}:${obs.module}`).join(',');
    return [
      '[field-audit]',
      `field=${witness.field}`,
      `verdict=${witness.verdict}`,
      `source=${witness.source.join('|')}`,
      `consumed_by=${witness.consumed_by.join('|') || 'none'}`,
      `phases=${phases || 'none'}`,
      `pre=${serialize(witness.pre_value)}`,
      `input=${serialize(witness.input_value)}`,
      `computed=${serialize(witness.computed_value)}`,
      `post=${serialize(witness.post_value)}`,
    ].join(' ');
  });
}
