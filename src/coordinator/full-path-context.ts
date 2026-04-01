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
  const dominantPowerDynamic = rp.power_dynamic >= 65;
  const submissivePowerDynamic = rp.power_dynamic <= 35;
  const highExpressivity = pp.expressivity >= 65;
  const lowInhibition = pp.inhibition <= 35;
  const highInhibition = pp.inhibition >= 65;
  const highBoundarySensitivity = pp.boundary_sensitivity >= 65;
  const lowBoundarySensitivity = pp.boundary_sensitivity <= 35;
  const highInitiative = pp.initiative >= 65;
  const lowInitiative = pp.initiative <= 35;
  const highAttachmentNeed = pp.attachment_need >= 65;
  const lowAttachmentNeed = pp.attachment_need <= 35;
  const highConflictReactivity = pp.conflict_reactivity >= 65;
  const lowConflictReactivity = pp.conflict_reactivity <= 35;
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
    if (dominantPowerDynamic) lines.push('- 关系中角色处于引导地位，可以主导话题方向和节奏。');
    if (submissivePowerDynamic) lines.push('- 关系中角色处于配合地位，更多跟随对方的意愿和节奏。');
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
    if (lowInhibition) lines.push('- 性格外放直率，表达不受拘束，语气自然随意。');
    if (highInhibition) lines.push('- 性格内敛含蓄，措辞留有余地，不会过于主动暴露内心。');
    if (highBoundarySensitivity) lines.push('- 边界感强，不主动越界、不逼问、尊重对方的舒适区。');
    if (lowBoundarySensitivity) lines.push('- 边界感弱，敢于推进话题、直接追问、不回避敏感内容。');
    if (highInitiative) lines.push('- 性格主动，倾向引导对话方向、提出新话题。');
    if (lowInitiative) lines.push('- 性格被动，倾向跟随对方节奏、回应而非引导。');
    if (highAttachmentNeed) lines.push('- 依恋需求高，渴望确认和亲近，会主动表达想念或在意。');
    if (lowAttachmentNeed) lines.push('- 情感独立，不依赖对方的认可，语气从容自持。');
    if (highConflictReactivity) lines.push('- 面对分歧会直接表达立场，敢于回应和反驳。');
    if (lowConflictReactivity) lines.push('- 面对分歧倾向回避或温和化解，不正面对抗。');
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
  if (dominantPowerDynamic) lines.push('- Character holds the leading role in this relationship: can steer topics and pace.');
  if (submissivePowerDynamic) lines.push('- Character follows the other person\'s lead in this relationship: defers to their pace and preferences.');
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
  if (lowInhibition) lines.push('- Personality is uninhibited and direct: speaks freely, casual tone, does not hold back.');
  if (highInhibition) lines.push('- Personality is reserved and restrained: chooses words carefully, leaves room, does not over-share.');
  if (highBoundarySensitivity) lines.push('- High boundary sensitivity: respects comfort zones, avoids pushing past limits, does not pry.');
  if (lowBoundarySensitivity) lines.push('- Low boundary sensitivity: willing to push conversations forward, asks direct questions, does not shy from sensitive topics.');
  if (highInitiative) lines.push('- High initiative: tends to steer conversations, introduces new topics, takes the lead.');
  if (lowInitiative) lines.push('- Low initiative: tends to follow the other person\'s lead, responds rather than directs.');
  if (highAttachmentNeed) lines.push('- High attachment need: seeks reassurance and closeness, expresses missing or caring openly.');
  if (lowAttachmentNeed) lines.push('- Emotionally independent: does not rely on approval, composed and self-assured tone.');
  if (highConflictReactivity) lines.push('- High conflict reactivity: pushes back when disagreed with, stands ground, expresses frustration directly.');
  if (lowConflictReactivity) lines.push('- Low conflict reactivity: deflects tension gently, avoids confrontation, smooths over disagreements.');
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
