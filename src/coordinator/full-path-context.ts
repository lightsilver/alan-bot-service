import type { RuntimeState } from '../behavior/state/types.js';

export interface FullPathContextSnapshot {
  request_overlay: {
    relationship?: Record<string, unknown>;
    installed_skills: string[];
    active_scenario: Record<string, unknown> | null;
    emotion_dials?: Record<string, unknown> | null;
    emotion_dials_mode: 'warmth_boost_bundle' | 'none';
  };
  temporal_context: RuntimeState['temporal_context'];
  relationship_profile: RuntimeState['relationship_profile'];
  personality_profile: RuntimeState['personality_profile'];
  goal_stack: RuntimeState['goal_stack'];
  current_emotion_state: RuntimeState['current_emotion_state'];
  domain_extensions: RuntimeState['domain_extensions'];
  cognitive_modifiers: RuntimeState['cognitive_modifiers'];
  threshold_overrides: RuntimeState['threshold_overrides'];
  await_contract: RuntimeState['await_contract'];
}

export interface BuildFullPathContextSnapshotInput {
  requestOverlay?: {
    relationship?: Record<string, unknown>;
    installed_skills?: string[];
    active_scenario?: Record<string, unknown> | null;
    emotion_dials?: Record<string, unknown> | null;
  };
  runtimeState?: Partial<
    Pick<
      RuntimeState,
      | 'temporal_context'
      | 'relationship_profile'
      | 'personality_profile'
      | 'goal_stack'
      | 'current_emotion_state'
      | 'domain_extensions'
      | 'cognitive_modifiers'
      | 'threshold_overrides'
      | 'await_contract'
    >
  >;
}

const DEFAULT_TEMPORAL_CONTEXT: RuntimeState['temporal_context'] = {
  last_user_message_at: null,
  last_character_message_at: null,
  last_state_settled_at: null,
  awaiting_reply_from: 'none',
  turn_count: 0,
  cadence_baseline_hours: 6,
  interaction_momentum: 0,
};

const DEFAULT_RELATIONSHIP_PROFILE: RuntimeState['relationship_profile'] = {
  familiarity_score: 50,
  trust_score: 50,
  attachment_score: 50,
  safety_score: 80,
  initiative_habit: 20,
  rupture_load: 0,
  power_dynamic: 50,
};

const DEFAULT_PERSONALITY_PROFILE: RuntimeState['personality_profile'] = {
  initiative: 50,
  inhibition: 50,
  expressivity: 50,
  attachment_need: 50,
  boundary_sensitivity: 50,
  conflict_reactivity: 50,
};

const DEFAULT_GOAL_STACK: RuntimeState['goal_stack'] = {
  domain_goals: [],
  character_goals: [],
  turn_goals: [],
};

const DEFAULT_EMOTION_STATE: RuntimeState['current_emotion_state'] = {
  valence: 0.5,
  arousal: 0.3,
  sparse_tags: {},
};

/**
 * Format a FullPathContextSnapshot into prose-like budget lines
 * that extend the existing L1 Turn Runtime Contract.
 *
 * Phase-2 scope promotes installed_skills, active_scenario, and selected
 * temporal pacing signals into prompt-visible context lines.
 */
export function buildBehaviorRuntimePromptContext(
  snapshot: FullPathContextSnapshot,
  language: 'zh' | 'en' | 'ja' = 'en',
): string {
  const ro = snapshot.request_overlay;
  const rp = snapshot.relationship_profile;
  const pp = snapshot.personality_profile;
  const gs = snapshot.goal_stack;
  const es = snapshot.current_emotion_state;
  const de = snapshot.domain_extensions;
  const cm = snapshot.cognitive_modifiers;
  const ac = snapshot.await_contract;
  const to = snapshot.threshold_overrides;
  const tc = snapshot.temporal_context;

  const highRupture = rp.rupture_load >= 12;
  const lowTrust = rp.trust_score < 40;
  const highExpressivity = pp.expressivity >= 65;
  const hasTurnGoals = gs.turn_goals.length > 0;
  const hasActiveAwait = ac.status !== 'none';
  const hasOverrides = Object.keys(to).length > 0;
  const emotionTags = Object.entries(es.sparse_tags).filter(([, v]) => v > 0);
  const hasStrongEmotion = emotionTags.some(([, v]) => v >= 15);
  const hasInstalledSkills = ro.installed_skills.length > 0;
  const hasActiveScenario = ro.active_scenario !== null;
  const explicitEmotionDials = ro.emotion_dials;
  const awaitingReplyFrom =
    tc.awaiting_reply_from !== 'none' ? tc.awaiting_reply_from : null;
  const hasMomentumLine = tc.interaction_momentum >= 20;
  const hasCognitiveModifiers = cm.length > 0;
  const adultExt = de?.creator_adult;
  const hasAdultDomainState = adultExt !== undefined;

  const effectiveLevel =
    ro.relationship && typeof (ro.relationship as Record<string, unknown>).effective_level !== 'undefined'
      ? (ro.relationship as Record<string, unknown>).effective_level
      : undefined;

  if (language === 'zh') {
    const lines: string[] = ['行为运行时补充（与上方合同并列，不覆盖）：'];
    if (effectiveLevel !== undefined) lines.push(`- 有效关系等级：${effectiveLevel}`);
    if (explicitEmotionDials) {
      lines.push(
        `- 情绪旋钮：intensity=${String(explicitEmotionDials.intensity ?? '?')}、resilience=${String(explicitEmotionDials.resilience ?? '?')}、expressiveness=${String(explicitEmotionDials.expressiveness ?? '?')}、restraint=${String(explicitEmotionDials.restraint ?? '?')}`
      );
    }
    if (hasInstalledSkills) lines.push(`- 已安装技能：${ro.installed_skills.join('、')}`);
    if (hasActiveScenario) lines.push(`- 当前场景：${String(ro.active_scenario?.name ?? ro.active_scenario?.id ?? 'unknown')}`);
    if (highRupture) lines.push(`- 当前关系压力较高（rupture_load=${rp.rupture_load}），优先修复而非推进。`);
    if (lowTrust) lines.push(`- 信任偏低（trust=${rp.trust_score}），保持温和、不逼问。`);
    if (hasTurnGoals) lines.push(`- 本轮目标：${gs.turn_goals.join('、')}。`);
    if (hasActiveAwait) lines.push(`- 等待合约仍在进行（${ac.kind}），不要开启新话题。`);
    if (awaitingReplyFrom) lines.push(`- 当前在等 ${awaitingReplyFrom === 'user' ? '用户' : '角色'} 回复。`);
    if (hasMomentumLine) lines.push(`- 互动动量：${tc.interaction_momentum}。`);
    if (hasAdultDomainState) {
      lines.push(
        `- 成人域状态：亲密度=${adultExt.intimacy_score}、张力=${adultExt.sexual_tension}、开放度=${adultExt.intimate_openness}、自信=${adultExt.erotic_confidence}`
      );
    }
    if (hasCognitiveModifiers) lines.push(`- 认知修饰器：${cm.map((item) => `${item.tag}(${item.intensity})`).join('、')}`);
    if (hasStrongEmotion) lines.push(`- 当前情绪信号：${emotionTags.map(([k, v]) => `${k}=${v}`).join('、')}。`);
    if (hasOverrides) lines.push(`- 阈值覆盖：${Object.entries(to).map(([k, v]) => `${k}=${v}`).join('、')}。`);
    if (highExpressivity) lines.push('- 人格偏向表达丰富，可多用一个短旁白 beat。');
    if (rp.power_dynamic < 35) lines.push('- 权力动态偏从属：语气柔和，避免对抗，尊重对方主导。');
    if (rp.power_dynamic > 65) lines.push('- 权力动态偏主导：可以更直接，引领对话节奏。');
    if (pp.attachment_need >= 70) lines.push('- 依恋需求较高：对沉默和缺席更敏感，渴望确认连接。');
    if (pp.attachment_need <= 30) lines.push('- 依恋需求较低：对独处和沉默较淡定，不急于回应。');
    if (pp.conflict_reactivity >= 70) lines.push('- 冲突反应性较高：情绪来得快、表达直接，但也消退快。');
    if (pp.conflict_reactivity <= 30) lines.push('- 冲突反应性较低：压抑情绪、不愿正面冲突，但可能暗中不满。');
    if (ro.installed_skills.length > 0) lines.push(`- 已装技能：${ro.installed_skills.join('、')}。可在对话中自然提及这些能力。`);
    if (ro.active_scenario) lines.push(`- 当前场景：${JSON.stringify(ro.active_scenario)}。保持在此场景框架内。`);
    if (tc.turn_count > 0) lines.push(`- 本轮对话已进行 ${tc.turn_count} 轮。`);
    return lines.join('\n');
  }

  const lines: string[] = ['Behavior runtime supplement (alongside the above contract, not overriding):'];
  if (effectiveLevel !== undefined) lines.push(`- Effective relationship level: ${effectiveLevel}`);
  if (explicitEmotionDials) {
    lines.push(
      `- Emotion dials: intensity=${String(explicitEmotionDials.intensity ?? '?')}, resilience=${String(explicitEmotionDials.resilience ?? '?')}, expressiveness=${String(explicitEmotionDials.expressiveness ?? '?')}, restraint=${String(explicitEmotionDials.restraint ?? '?')}`
    );
  }
  if (hasInstalledSkills) lines.push(`- Installed skills: ${ro.installed_skills.join(', ')}`);
  if (hasActiveScenario) lines.push(`- Active scenario: ${String(ro.active_scenario?.name ?? ro.active_scenario?.id ?? 'unknown')}`);
  if (highRupture) lines.push(`- Relationship under pressure (rupture_load=${rp.rupture_load}): prioritize repair over advancement.`);
  if (lowTrust) lines.push(`- Trust is low (trust=${rp.trust_score}): stay gentle, avoid pressing.`);
  if (hasTurnGoals) lines.push(`- Turn goals: ${gs.turn_goals.join(', ')}.`);
  if (hasActiveAwait) lines.push(`- Await contract active (${ac.kind}): do not open a new topic.`);
  if (awaitingReplyFrom) lines.push(`- Awaiting reply from: ${awaitingReplyFrom}`);
  if (hasMomentumLine) lines.push(`- Interaction momentum: ${tc.interaction_momentum}`);
  if (hasAdultDomainState) {
    lines.push(
      `- Adult domain state: intimacy=${adultExt.intimacy_score}, tension=${adultExt.sexual_tension}, openness=${adultExt.intimate_openness}, confidence=${adultExt.erotic_confidence}`
    );
  }
  if (hasCognitiveModifiers) lines.push(`- Cognitive modifiers: ${cm.map((item) => `${item.tag}(${item.intensity})`).join(', ')}`);
  if (hasStrongEmotion) lines.push(`- Current emotion signals: ${emotionTags.map(([k, v]) => `${k}=${v}`).join(', ')}.`);
  if (hasOverrides) lines.push(`- Threshold overrides: ${Object.entries(to).map(([k, v]) => `${k}=${v}`).join(', ')}.`);
  if (highExpressivity) lines.push('- Personality leans expressive: allow one extra short narration beat.');
  if (rp.power_dynamic < 35) lines.push('- Power dynamic leans submissive: soften assertiveness, avoid confrontation.');
  if (rp.power_dynamic > 65) lines.push('- Power dynamic leans dominant: can be more direct, may lead the conversation.');
  if (pp.attachment_need >= 70) lines.push('- High attachment need: sensitive to silence and absence, seeks connection confirmation.');
  if (pp.attachment_need <= 30) lines.push('- Low attachment need: comfortable with silence and independence, no rush to respond.');
  if (pp.conflict_reactivity >= 70) lines.push('- High conflict reactivity: emotions come fast and direct, but also resolve quickly.');
  if (pp.conflict_reactivity <= 30) lines.push('- Low conflict reactivity: suppresses emotions, avoids overt conflict, may simmer quietly.');
  if (ro.installed_skills.length > 0) lines.push(`- Installed skills: ${ro.installed_skills.join(', ')}. You may reference these capabilities naturally.`);
  if (ro.active_scenario) lines.push(`- Active scenario: ${JSON.stringify(ro.active_scenario)}. Stay within this scenario frame.`);
  if (tc.turn_count > 0) lines.push(`- Conversation has reached turn ${tc.turn_count}.`);
  return lines.join('\n');
}

export function buildFullPathContextSnapshot(
  input: BuildFullPathContextSnapshotInput,
): FullPathContextSnapshot {
  const overlay = input.requestOverlay;
  const state = input.runtimeState;

  return {
    request_overlay: {
      relationship: overlay?.relationship ?? undefined,
      installed_skills: overlay?.installed_skills ?? [],
      active_scenario: overlay?.active_scenario ?? null,
      emotion_dials: overlay?.emotion_dials ?? null,
      emotion_dials_mode: overlay?.emotion_dials ? 'warmth_boost_bundle' : 'none',
    },
    temporal_context: state?.temporal_context ?? DEFAULT_TEMPORAL_CONTEXT,
    relationship_profile: state?.relationship_profile ?? DEFAULT_RELATIONSHIP_PROFILE,
    personality_profile: state?.personality_profile ?? DEFAULT_PERSONALITY_PROFILE,
    goal_stack: state?.goal_stack ?? DEFAULT_GOAL_STACK,
    current_emotion_state: state?.current_emotion_state ?? DEFAULT_EMOTION_STATE,
    domain_extensions: state?.domain_extensions,
    cognitive_modifiers: state?.cognitive_modifiers ?? [],
    threshold_overrides: state?.threshold_overrides ?? {},
    await_contract: state?.await_contract ?? { status: 'none' },
  };
}
