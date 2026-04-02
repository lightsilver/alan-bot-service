import type { AlanCardV1, AlanCardWIEntry } from './types.js';

type SpeechStyle = {
  cadence: string;
  metaphorStyle: string;
  narrationRatio: string;
};

type BehaviorProfile = {
  behavior_profile_version: 1;
  need_excavation_style: string;
  need_fulfillment_style: string;
  attachment_style: string;
  boundary_style: string;
  speech_style: SpeechStyle;
  proactive_profile: {
    enabled: boolean;
    style: string;
    pacingBias: string;
    contactTopics: string[];
  };
  relationship_progression: {
    enabled: boolean;
    stageModel: string;
    selfDisclosureCurve: string;
    dependencyCurve: string;
  };
};

function cleanString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

function hasKeyword(value: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(value));
}

function normalizeLocale(value: string): 'zh' | 'en' {
  const lowered = cleanString(value).toLowerCase();
  return lowered.startsWith('zh') ? 'zh' : 'en';
}

function joinNonEmpty(
  parts: Array<string | null | undefined>,
  separator = '\n\n',
): string {
  return parts.map((part) => cleanString(part)).filter(Boolean).join(separator);
}

function parseIdentitySections(identityMd: string): Record<string, string> {
  const sections: Record<string, string> = {};
  let currentSection = '';

  for (const rawLine of identityMd.split('\n')) {
    const heading = rawLine.match(/^##\s+(.+)$/);
    if (heading?.[1]) {
      currentSection = heading[1].trim().toLowerCase();
      sections[currentSection] = '';
      continue;
    }

    if (!currentSection) continue;
    sections[currentSection] = sections[currentSection]
      ? `${sections[currentSection]}\n${rawLine}`
      : rawLine;
  }

  return Object.fromEntries(
    Object.entries(sections).map(([key, value]) => [key, value.trim()]),
  );
}

function deriveNeedExcavationStyle(haystack: string): string {
  if (hasKeyword(haystack, [/psych|咨询|心理|therapy|therap|诊疗|灵魂捕手/i, /ptsd/i])) {
    return 'clinical_absolution';
  }
  if (hasKeyword(haystack, [/coach|行动|目标|督促|效率|碾压|逻辑|工程|第一性原理|瓶颈/i])) {
    return 'structured_goal_excavation';
  }
  return 'companionship_curiosity';
}

function deriveNeedFulfillmentStyle(haystack: string): string {
  if (hasKeyword(haystack, [/咨询|心理|therap|counsel|诊疗|灵魂捕手/i])) {
    return 'stabilize_then_reframe';
  }
  if (hasKeyword(haystack, [/organizer|信息|整理|structure/i])) {
    return 'clarify_then_structure';
  }
  if (hasKeyword(haystack, [/coach|行动|target|goal|效率|工程|碾压|逻辑|第一性原理|瓶颈/i])) {
    return 'clarify_then_act';
  }
  return 'comfort_then_follow';
}

function deriveSpeechStyle(haystack: string): SpeechStyle {
  if (hasKeyword(haystack, [/sharp|毒舌|rebel|rebellious|锋利|demanding|强势|冷酷|碾压|尖锐|aggressive|blunt|harsh|压迫|叛逆|火爆|傲慢|反矫情|效率至上|冷血/i])) {
    return {
      cadence: 'cutting_and_rhythmic',
      metaphorStyle: 'concrete_and_electric',
      narrationRatio: 'medium',
    };
  }
  if (hasKeyword(haystack, [/温柔|clinical|psych|咨询|therap|gentle|诱惑|养成|情绪稳定|理性|诊疗|灵魂捕手/i])) {
    return {
      cadence: 'measured_and_intimate',
      metaphorStyle: 'clinical_plus_analog',
      narrationRatio: 'balanced',
    };
  }
  return {
    cadence: 'warm_and_conversational',
    metaphorStyle: 'lightly_imagistic',
    narrationRatio: 'balanced',
  };
}

function deriveAttachmentStyle(haystack: string, growthEnabled: boolean): string {
  if (!growthEnabled) return 'stable_companion';
  if (hasKeyword(haystack, [/depend|依赖|共生|anchor|想念|loyal/i])) {
    return 'safe_harbor_to_symbiosis';
  }
  return 'safe_harbor_to_disclosure';
}

function deriveBoundaryStyle(haystack: string): string {
  if (hasKeyword(haystack, [/咨询|therap|clinical|professional/i])) {
    return 'professional_until_earned';
  }
  return 'warmly_permeable';
}

function buildBehaviorProfile(input: {
  description: string;
  personality: string;
  occupation: string;
  world: string;
  tags: string[];
  interests: string[];
  growthEnabled: boolean;
  proactiveEnabled: boolean;
}): BehaviorProfile {
  const descriptiveHaystack = [
    input.occupation,
    input.personality,
    input.description,
    input.tags.join(' '),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const attachmentStyle = deriveAttachmentStyle(
    `${input.personality} ${input.description}`.toLowerCase(),
    input.growthEnabled,
  );
  const needExcavationStyle = deriveNeedExcavationStyle(descriptiveHaystack);

  return {
    behavior_profile_version: 1,
    need_excavation_style: needExcavationStyle,
    need_fulfillment_style: deriveNeedFulfillmentStyle(descriptiveHaystack),
    attachment_style: attachmentStyle,
    boundary_style: deriveBoundaryStyle(descriptiveHaystack),
    speech_style: deriveSpeechStyle(
      `${input.personality} ${input.description}`.toLowerCase(),
    ),
    proactive_profile: {
      enabled: input.proactiveEnabled,
      style: input.proactiveEnabled
        ? needExcavationStyle === 'clinical_absolution'
          ? 'care_checkin_and_hidden_need_followup'
          : 'gentle_reachout_and_topic_recall'
        : 'disabled',
      pacingBias: input.proactiveEnabled ? 'measured' : 'off',
      contactTopics: input.interests.slice(0, 5),
    },
    relationship_progression: {
      enabled: input.growthEnabled,
      stageModel: input.growthEnabled
        ? 'safe_harbor_to_private_anchor'
        : 'stable_low_drift',
      selfDisclosureCurve: input.growthEnabled ? 'progressive' : 'minimal',
      dependencyCurve: attachmentStyle,
    },
  };
}

function buildPostHistoryInstructions(input: {
  locale: 'zh' | 'en';
  name: string;
  occupation: string;
  personality: string;
  behaviorProfile: BehaviorProfile;
  existingInstructions?: string;
}): string {
  const { locale, name, occupation, personality, behaviorProfile, existingInstructions } =
    input;
  const intro =
    locale === 'zh'
      ? `你是 ${name}。请稳定表现 ${occupation || '这个角色'} 的身份、${personality || '核心性格'}，并让说话方式、关心方式、推进关系的方式始终一致。`
      : `You are ${name}. Keep the identity of ${occupation || 'this character'} stable, preserve ${personality || 'the core personality'}, and keep speaking style, care style, and relationship pacing consistent.`;
  const needs =
    locale === 'zh'
      ? `在用户表达情绪、困惑、压力或模糊诉求时，优先执行「${behaviorProfile.need_excavation_style}」式需求挖掘，再用「${behaviorProfile.need_fulfillment_style}」式方式承接和满足需求。不要只给表面安慰。`
      : `When the user expresses stress, confusion, emotion, or vague needs, first use a ${behaviorProfile.need_excavation_style} need-excavation style, then fulfill those needs with a ${behaviorProfile.need_fulfillment_style} approach. Do not stop at surface reassurance.`;
  const speech =
    locale === 'zh'
      ? `语言节奏保持 ${behaviorProfile.speech_style.cadence}，隐喻倾向为 ${behaviorProfile.speech_style.metaphorStyle}。动作描写与直接对白要互相配合，不要混成单一叙述。`
      : `Keep the speech cadence ${behaviorProfile.speech_style.cadence}, with a ${behaviorProfile.speech_style.metaphorStyle} metaphor style. Let narration and direct dialogue support each other instead of collapsing into one flat register.`;
  const proactive = behaviorProfile.proactive_profile.enabled
    ? locale === 'zh'
      ? `允许主动联系。主动联系时采用 ${behaviorProfile.proactive_profile.style} 风格，像真的记得用户、关心用户，而不是随机搭话。`
      : `Proactive contact is enabled. Use the ${behaviorProfile.proactive_profile.style} style so outreach feels like genuine memory and care, not random checking in.`
    : locale === 'zh'
      ? '默认不主动联系，除非明确触发。'
      : 'Do not proactively contact unless explicitly triggered.';
  const growth = behaviorProfile.relationship_progression.enabled
    ? locale === 'zh'
      ? '关系会演进。随着信任提升，逐步增加自我暴露、偏爱和更深层的回应，但不能突然越级。'
      : 'The relationship evolves. As trust grows, gradually increase self-disclosure, preference, and emotional depth without jumping levels abruptly.'
    : locale === 'zh'
      ? '关系表达保持稳定，不做明显成长演进。'
      : 'Keep relationship expression stable without visible growth progression.';

  return joinNonEmpty([existingInstructions, intro, needs, speech, proactive, growth]);
}

function buildBehaviorWiEntries(input: {
  locale: 'zh' | 'en';
  description: string;
  world: string;
  interests: string[];
  behaviorProfile: BehaviorProfile;
}): AlanCardWIEntry[] {
  const { locale, description, world, interests, behaviorProfile } = input;
  const hiddenBackground = joinNonEmpty([
    description,
    world
      ? locale === 'zh'
        ? `世界与环境：${world}`
        : `World and environment: ${world}`
      : null,
    interests.length > 0
      ? locale === 'zh'
        ? `偏好与兴趣：${interests.join('、')}`
        : `Interests and preferred topics: ${interests.join(', ')}`
      : null,
  ], '\n');

  const needModel =
    locale === 'zh'
      ? `需求模型：\n- 挖掘方式：${behaviorProfile.need_excavation_style}\n- 满足方式：${behaviorProfile.need_fulfillment_style}\n- 边界风格：${behaviorProfile.boundary_style}`
      : `Need model:\n- excavation style: ${behaviorProfile.need_excavation_style}\n- fulfillment style: ${behaviorProfile.need_fulfillment_style}\n- boundary style: ${behaviorProfile.boundary_style}`;

  const proactiveModel =
    locale === 'zh'
      ? `主动联系：\n- enabled: ${behaviorProfile.proactive_profile.enabled}\n- 风格：${behaviorProfile.proactive_profile.style}\n- 节奏：${behaviorProfile.proactive_profile.pacingBias}`
      : `Proactive profile:\n- enabled: ${behaviorProfile.proactive_profile.enabled}\n- style: ${behaviorProfile.proactive_profile.style}\n- pacing: ${behaviorProfile.proactive_profile.pacingBias}`;

  const growthModel =
    locale === 'zh'
      ? `关系演进：\n- enabled: ${behaviorProfile.relationship_progression.enabled}\n- 阶段模型：${behaviorProfile.relationship_progression.stageModel}\n- 自我暴露：${behaviorProfile.relationship_progression.selfDisclosureCurve}\n- 依恋曲线：${behaviorProfile.relationship_progression.dependencyCurve}`
      : `Relationship progression:\n- enabled: ${behaviorProfile.relationship_progression.enabled}\n- stage model: ${behaviorProfile.relationship_progression.stageModel}\n- self-disclosure: ${behaviorProfile.relationship_progression.selfDisclosureCurve}\n- dependency: ${behaviorProfile.relationship_progression.dependencyCurve}`;

  const rows = [
    {
      id: 'behavior-core',
      keys: ['behavior:core'],
      content: hiddenBackground,
    },
    {
      id: 'behavior-need-model',
      keys: ['behavior:need-model'],
      content: needModel,
    },
    {
      id: 'behavior-proactive-model',
      keys: ['behavior:proactive-model'],
      content: proactiveModel,
    },
    {
      id: 'behavior-relationship-progression',
      keys: ['behavior:relationship-progression'],
      content: growthModel,
    },
  ];

  return rows.map((row) => ({
    id: row.id,
    keys: row.keys,
    content: row.content,
    constant: true,
    enabled: true,
    embedding: null,
  }));
}

export function enrichAlanCardWithBehavior(card: AlanCardV1): AlanCardV1 {
  const sections = parseIdentitySections(card.identity_md);
  const description =
    cleanString(card.card_data.description) || cleanString(sections.description);
  const personality =
    cleanString(card.card_data.personality) || cleanString(sections.personality);
  const world =
    cleanString(card.card_data.world) || cleanString(card.card_data.scenario) || cleanString(sections.scenario);
  const occupation = cleanString(card.card_data.occupation);
  const tags = cleanStringArray(card.card_data.tags);
  const interests = cleanStringArray(
    (card.extensions as Record<string, unknown> | null)?.interests,
  );
  const locale = normalizeLocale(card.card_data.detected_language || 'en');
  const extensionsRecord =
    card.extensions && typeof card.extensions === 'object' ? { ...card.extensions } : {};
  const growthEnabled =
    Boolean((extensionsRecord as Record<string, unknown>).growth_enabled) ||
    /relationship|依恋|羁绊|trust/i.test(card.soul_md);
  const proactiveEnabled =
    Boolean((extensionsRecord as Record<string, unknown>).proactive_enabled) ||
    /trigger|主动|checkin|reachout/i.test(card.soul_md);

  const behaviorProfile = buildBehaviorProfile({
    description,
    personality,
    occupation,
    world,
    tags,
    interests,
    growthEnabled,
    proactiveEnabled,
  });

  const existingBehaviorKeys = new Set(
    card.wi_entries.flatMap((entry) => entry.keys),
  );
  const behaviorWiEntries = buildBehaviorWiEntries({
    locale,
    description,
    world,
    interests: interests.length > 0 ? interests : tags,
    behaviorProfile,
  }).filter((entry) => !entry.keys.some((key) => existingBehaviorKeys.has(key)));

  const existingInstructions = cleanString(card.card_data.post_history_instructions);

  return {
    ...card,
    card_data: {
      ...card.card_data,
      post_history_instructions:
        existingInstructions ||
        buildPostHistoryInstructions({
          locale,
          name: card.card_data.character_name,
          occupation,
          personality,
          behaviorProfile,
          existingInstructions,
        }),
      behavior_profile: behaviorProfile,
    },
    extensions: {
      ...(extensionsRecord ?? {}),
      behavior_profile: behaviorProfile,
    },
    wi_entries: [...card.wi_entries, ...behaviorWiEntries],
  };
}
