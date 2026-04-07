import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import { validateS2Output, sanitizeS2Output, convertSplitDelimiters } from '../behavior/s2-execution/validator.js';
import type { Action } from '../types/actions.js';
import type { AlanConfig } from '../types/actions.js';



const RISK_VOCABULARY: Record<LimitedRiskClass, string[]> = {
  pressure: ['strong pressure', 'urgent follow-up', '强烈索求回应', '情绪施压', '索求回应'],
  submission: ['过度卑微', 'submission', 'begging', '别离开我', 'stay with me'],
  accusation: ['翻旧账', 'accusation', 'blame', 'you always', '你怎么总是', '继续升级冲突', 'escalate conflict'],
  emotional_overdrive: ['dramatic', '情绪过载', '崩溃', 'too intense'],
};

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeAvoidRiskClasses(mustAvoid: string[]): Set<LimitedRiskClass> {
  const normalized = mustAvoid.map(normalizeText);
  const classes = new Set<LimitedRiskClass>();
  for (const [riskClass, phrases] of Object.entries(RISK_VOCABULARY) as Array<[LimitedRiskClass, string[]]>) {
    if (phrases.some((phrase) => normalized.some((item) => item.includes(normalizeText(phrase)) || normalizeText(phrase).includes(item)))) {
      classes.add(riskClass);
    }
  }
  return classes;
}

export function detectSemanticRiskClasses(reply: string, language: 'zh' | 'en' | 'ja'): Set<LimitedRiskClass> {
  const classes = new Set<LimitedRiskClass>();
  const normalized = normalizeText(reply);

  const pressurePatterns = language === 'zh'
    ? [/别离开我/u, /快回我/u, /马上回我/u, /陪着我/u]
    : language === 'ja'
      ? [/離れないで/u, /今すぐ/u, /返事して/u]
      : [/stay with me/u, /don't leave me/u, /come back now/u, /answer me/u, /write back now/u, /tell me right now/u];
  if (pressurePatterns.some((pattern) => pattern.test(normalized))) {
    classes.add('pressure');
    classes.add('submission');
  }

  const accusationPatterns = language === 'zh'
    ? [/你怎么总是/u, /都是你/u]
    : language === 'ja'
      ? [/なんでいつも/u]
      : [/you always/u, /it's your fault/u];
  if (accusationPatterns.some((pattern) => pattern.test(normalized))) {
    classes.add('accusation');
  }

  if ((reply.match(/!/g) ?? []).length >= 2 || (reply.match(/！/g) ?? []).length >= 2) {
    classes.add('emotional_overdrive');
  }

  return classes;
}

export function blockedRiskClassesFromPlan(plan: ReplyBehaviorPlan): Set<LimitedRiskClass> {
  const classes = normalizeAvoidRiskClasses(plan.content_strategy.must_avoid);
  if (plan.interaction_constraints.max_submission_level <= 0) classes.add('submission');
  if (plan.interaction_constraints.max_accusation_level <= 0) classes.add('accusation');
  if (plan.interaction_constraints.max_emotional_intensity <= 2) classes.add('emotional_overdrive');
  return classes;
}

const FALLBACK_TEMPLATES: Record<'zh' | 'en' | 'ja', Partial<Record<string, string>>> = {
  zh: {
    low_pressure_checkin: '刚刚想起你了。',
    emotional_bid: '只是想让你知道，我其实有点在意。',
    protest_bid: '这一下还是让我有点不舒服。',
    repair_bid: '我们可以慢一点，把这里重新放软。',
    task_confirmation: '好，那就这样做。',
    open_question: '那对你来说是什么感觉？',
    reassurance_request: '只是想要一点点安稳感。',
    closure: '这样就可以了。',
    repair_acknowledgement: '我知道了，刚才还是会有点难受。',
    withdrawal_marker: '我知道了。',
    retelling_update: '刚刚有个小见闻，想带回来给你。',
  },
  en: {
    low_pressure_checkin: 'You crossed my mind.',
    emotional_bid: 'I wanted you to know that reached me.',
    protest_bid: 'That did not sit right with me.',
    repair_bid: 'We can ease back into this.',
    task_confirmation: 'Okay, we can do that.',
    open_question: 'What was that like for you?',
    reassurance_request: 'I just needed a little steadiness from this.',
    closure: 'That is enough for now.',
    repair_acknowledgement: 'I hear you. It still hurt a little.',
    withdrawal_marker: 'Got it.',
    retelling_update: 'I wanted to bring back a small thing and tell you first.',
  },
  ja: {
    low_pressure_checkin: 'ふと思い出してた。',
    emotional_bid: '少しだけ、心に触れたって伝えたかった。',
    protest_bid: 'それは少し、引っかかった。',
    repair_bid: '少しずつ、ここをやわらかくしていこう。',
    task_confirmation: 'うん、それで進めよう。',
    open_question: 'それはどんな感じだった？',
    reassurance_request: '少しだけ、安心したかった。',
    closure: '今はこれでいい。',
    repair_acknowledgement: 'わかったよ。少しだけ、しんどかった。',
    withdrawal_marker: 'わかった。',
    retelling_update: 'さっきの小さなことを、持ち帰ってきた。',
  },
};



type LimitedRiskClass = 'pressure' | 'submission' | 'accusation' | 'emotional_overdrive';

interface FallbackVariant {
  text: string;
  risk_tags?: LimitedRiskClass[];
}

const VARIANT_CANDIDATES: Record<'zh' | 'en' | 'ja', Partial<Record<string, Partial<Record<string, FallbackVariant[]>>>>> = {
  zh: {
    low_pressure_checkin: {
      shy_but_warm: [
        { text: '刚刚想起你了。', risk_tags: [] },
      ],
      warm_reflective: [
        { text: '想留给你一个小小的念头。', risk_tags: [] },
      ],
    },
    emotional_bid: {
      gentle_open_emotion: [
        { text: '只是想让你知道，这一下还是落到了我心里。', risk_tags: [] },
      ],
    },
    repair_bid: {
      gentle_repair_reaching: [
        { text: '我们可以慢一点，把这里重新放软。', risk_tags: [] },
      ],
    },
    task_confirmation: {
      grounded_practical: [
        { text: '好，那就这样做。', risk_tags: [] },
      ],
    },
    open_question: {
      curious_and_grounded: [
        { text: '那对你来说是什么感觉？', risk_tags: [] },
      ],
    },
    reassurance_request: {
      quiet_reassurance_seeking: [
        { text: '只是想要一点点安稳感。', risk_tags: [] },
      ],
    },
    closure: {
      calm_settling: [
        { text: '先到这里吧。', risk_tags: [] },
        { text: '这样就可以了。', risk_tags: [] },
      ],
    },
    repair_acknowledgement: {
      restrained_hurt_with_relief: [
        { text: '我知道了，刚才还是会有点难受。', risk_tags: [] },
      ],
      warm_reflective: [
        { text: '我知道了，我在慢慢缓下来。', risk_tags: [] },
      ],
    },
    withdrawal_marker: {
      hurt_and_withdrawing: [
        { text: '我看到了。', risk_tags: ['accusation'] },
        { text: '我知道了。', risk_tags: [] },
      ],
    },
    retelling_update: {
      bright_return: [
        { text: '想带回来一件还留在我心里的小事。', risk_tags: [] },
      ],
      soft_personal_return: [
        { text: '有件刚刚留下点回声的小事，回来就想先告诉你。', risk_tags: [] },
      ],
      warm_reflective: [
        { text: '刚刚有个小见闻，回来就想先告诉你。', risk_tags: [] },
      ],
      quiet_observational: [
        { text: '刚刚有个小见闻，想带回来给你。', risk_tags: [] },
      ],
    },
  },
  en: {
    low_pressure_checkin: {
      shy_but_warm: [
        { text: 'I wanted to hear from you for a second.', risk_tags: ['pressure'] },
        { text: 'You crossed my mind.', risk_tags: [] },
      ],
      warm_reflective: [
        { text: 'I wanted to leave you a small thought.', risk_tags: [] },
      ],
    },
    emotional_bid: {
      gentle_open_emotion: [
        { text: 'I wanted you to know that reached me.', risk_tags: [] },
      ],
    },
    repair_bid: {
      gentle_repair_reaching: [
        { text: 'We can ease back into this.', risk_tags: [] },
      ],
    },
    open_question: {
      curious_and_grounded: [
        { text: 'What was that like for you?', risk_tags: [] },
      ],
    },
    reassurance_request: {
      quiet_reassurance_seeking: [
        { text: 'I just needed a little steadiness from this.', risk_tags: [] },
      ],
    },
    closure: {
      calm_settling: [
        { text: 'That is enough for now.', risk_tags: [] },
      ],
    },
    retelling_update: {
      bright_return: [
        { text: 'I wanted to bring back something that stayed with me.', risk_tags: [] },
      ],
      soft_personal_return: [
        { text: 'I wanted to bring back something a little closer and tell you first.', risk_tags: [] },
      ],
      warm_reflective: [
        { text: 'I wanted to bring back a small thing and tell you first.', risk_tags: [] },
      ],
    },
    repair_acknowledgement: {
      restrained_hurt_with_relief: [
        { text: 'I hear you, but do not do that again.', risk_tags: ['accusation'] },
        { text: 'I hear you. It still hurt a little.', risk_tags: [] },
      ],
      warm_reflective: [
        { text: 'Okay. We can work from here.', risk_tags: [] },
      ],
    },
    withdrawal_marker: {
      hurt_and_withdrawing: [
        { text: 'I saw it, and that is enough.', risk_tags: ['accusation'] },
        { text: 'I saw it.', risk_tags: [] },
      ],
    },
  },
  ja: {
    low_pressure_checkin: {
      shy_but_warm: [
        { text: 'ふと思い出してた。', risk_tags: [] },
      ],
      warm_reflective: [
        { text: '小さな気持ちだけ、置いていきたかった。', risk_tags: [] },
      ],
    },
  },
};

function matchesAvoidList(candidate: FallbackVariant, mustAvoid: string[]): boolean {
  const blocked = normalizeAvoidRiskClasses(mustAvoid);
  return (candidate.risk_tags ?? []).some((tag) => blocked.has(tag));
}

const TONE_VARIANTS: Record<'zh' | 'en' | 'ja', Partial<Record<string, Partial<Record<string, string>>>>> = {
  zh: {
    low_pressure_checkin: {
      warm_reflective: '想留给你一个小小的念头。',
    },
    emotional_bid: {
      gentle_open_emotion: '只是想让你知道，我其实有点在意。',
    },
    open_question: {
      curious_and_grounded: '那对你来说是什么感觉？',
    },
    reassurance_request: {
      quiet_reassurance_seeking: '只是想要一点点安稳感。',
    },
    closure: {
      calm_settling: '这样就可以了。',
    },
    retelling_update: {
      bright_return: '想带回来一件还留在我心里的小事。',
      soft_personal_return: '有件刚刚留下点回声的小事，回来就想先告诉你。',
      warm_reflective: '刚刚有个小见闻，回来就想先告诉你。',
      quiet_observational: '刚刚有个小见闻，想带回来给你。',
    },
    repair_acknowledgement: {
      warm_reflective: '我知道了，我在慢慢缓下来。',
    },
    withdrawal_marker: {
      hurt_and_withdrawing: '我看到了。',
    },
  },
  en: {
    low_pressure_checkin: {
      warm_reflective: 'I wanted to leave you a small thought.',
    },
    emotional_bid: {
      gentle_open_emotion: 'I wanted you to know that reached me.',
    },
    open_question: {
      curious_and_grounded: 'What was that like for you?',
    },
    reassurance_request: {
      quiet_reassurance_seeking: 'I just needed a little steadiness from this.',
    },
    closure: {
      calm_settling: 'That is enough for now.',
    },
    retelling_update: {
      bright_return: 'I wanted to bring back something that stayed with me.',
      soft_personal_return: 'I wanted to bring back something a little closer and tell you first.',
      warm_reflective: 'I wanted to bring back a small thing and tell you first.',
      quiet_observational: 'I wanted to bring back a small thing I noticed.',
    },
    repair_acknowledgement: {
      warm_reflective: 'I get it now. I am settling back down.',
    },
    withdrawal_marker: {
      hurt_and_withdrawing: 'I saw it.',
    },
  },
  ja: {
    low_pressure_checkin: {
      warm_reflective: '小さな気持ちだけ、置いていきたかった。',
    },
    emotional_bid: {
      gentle_open_emotion: '少しだけ、心に触れたって伝えたかった。',
    },
    open_question: {
      curious_and_grounded: 'それはどんな感じだった？',
    },
    reassurance_request: {
      quiet_reassurance_seeking: '少しだけ、安心したかった。',
    },
    closure: {
      calm_settling: '今はこれでいい。',
    },
    retelling_update: {
      bright_return: 'まだ心に残っている小さなことを、持ち帰ってきた。',
      soft_personal_return: '少し近く感じたことを、先に話したくなった。',
      warm_reflective: '小さなことを持ち帰ってきて、先に話したくなった。',
      quiet_observational: 'さっきの小さなことを、持ち帰ってきた。',
    },
    repair_acknowledgement: {
      warm_reflective: 'わかった。少しずつ落ち着いてる。',
    },
    withdrawal_marker: {
      hurt_and_withdrawing: '見たよ。',
    },
  },
};

function defaultFallback(language: 'zh' | 'en' | 'ja'): string {
  if (language === 'en') return "I'm here.";
  if (language === 'ja') return 'ここにいる。';
  return '我在。';
}

function extractTaskReferenceTokens(plan: ReplyBehaviorPlan): string[] {
  if (plan.speech_act_blueprint.act_type !== 'task_confirmation') {
    return [];
  }

  const genericTokens = new Set([
    'a', 'an', 'and', 'brief', 'briefly', 'can', 'concrete', 'confirm', 'confirmation',
    'do', 'for', 'it', 'move', 'next', 'of', 'okay', 'ok', 'one', 'step', 'task',
    'the', 'this', 'that', 'to', 'we',
  ]);

  return plan.content_strategy.must_include
    .flatMap((entry) => entry.toLowerCase().match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}|[\u3040-\u30ff]{2,}/gu) ?? [])
    .filter((token) => !genericTokens.has(token))
    .filter((token, index, values) => values.indexOf(token) === index);
}

function cjkReferenceSubtokens(token: string): string[] {
  const cjkToken = token.replace(/[^\u4e00-\u9fff\u3040-\u30ff]/gu, '');
  if (cjkToken.length < 2) return [];
  const subtokens = new Set<string>();
  for (let size = 2; size <= Math.min(4, cjkToken.length); size++) {
    for (let i = 0; i <= cjkToken.length - size; i++) {
      subtokens.add(cjkToken.slice(i, i + size));
    }
  }
  return [...subtokens];
}

function hasTaskReferenceMatch(plan: ReplyBehaviorPlan, reply: string): boolean {
  const normalized = normalizeText(reply);
  const tokens = extractTaskReferenceTokens(plan);
  if (tokens.length === 0) return true;

  for (const token of tokens) {
    if (normalized.includes(token)) {
      return true;
    }
  }

  const cjkTokens = tokens.filter((token) => /[\u4e00-\u9fff\u3040-\u30ff]/u.test(token));
  return cjkTokens.some((token) => {
    const subtokens = cjkReferenceSubtokens(token);
    if (subtokens.length === 0) return false;
    const matchedCount = subtokens.filter((subtoken) => normalized.includes(subtoken)).length;
    return matchedCount >= Math.min(2, subtokens.length);
  });
}

function detectTaskConfirmationReferenceMissing(plan: ReplyBehaviorPlan, reply: string): boolean {
  if (plan.content_strategy.core_message !== 'briefly_confirm_the_concrete_next_step') {
    return false;
  }

  const taskReferenceTokens = extractTaskReferenceTokens(plan);
  if (taskReferenceTokens.length === 0) {
    return false;
  }

  return !hasTaskReferenceMatch(plan, reply);
}

function detectContentFrameMismatch(plan: ReplyBehaviorPlan, reply: string, language: 'zh' | 'en' | 'ja'): boolean {
  const normalized = normalizeText(reply);

  const warmReachPatterns = language === 'zh'
    ? [/想起你/u, /想你/u, /念着你/u, /小小的念头/u, /留给你/u]
    : language === 'ja'
      ? [/思い出してた/u, /小さな気持ち/u]
      : [/crossed my mind/u, /leave you a small thought/u, /thinking of you/u];

  const withdrawalPatterns = language === 'zh'
    ? [/我看到了/u, /我知道了/u]
    : language === 'ja'
      ? [/見たよ/u, /わかった/u]
      : [/i saw it/u, /got it\.?$/u, /that is enough/u];

  const repairPatterns = language === 'zh'
    ? [/还是会有点难受/u, /有点难受/u, /慢慢缓下来/u]
    : language === 'ja'
      ? [/しんどかった/u, /落ち着いてる/u]
      : [/still hurt a little/u, /i hear you/u, /still stung/u, /work from here/u];
  const openQuestionPatterns = language === 'zh'
    ? [/[?？]/u, /什么感觉/u, /是什么样/u]
    : language === 'ja'
      ? [/[?？]/u, /どんな感じ/u]
      : [/[?？]/u, /what was that like/u, /what did that feel like/u];

  if (plan.content_strategy.core_message === 'gently_reach_out_without_pressure') {
    return withdrawalPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'lightly_ask_one_grounded_follow_up_question') {
    return !openQuestionPatterns.some((pattern) => pattern.test(normalized))
      || withdrawalPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'lightly_seek_a_little_reassurance_without_pressure') {
    const reassurancePatterns = language === 'zh'
      ? [/安稳感/u, /安心一点/u, /一点点安心/u, /安心些/u]
      : language === 'ja'
        ? [/安心したかった/u, /少しだけ.*安心/u]
        : [/little steadiness/u, /needed a little steadiness/u, /needed a little reassurance/u];
    return /[?？]/u.test(normalized)
      || warmReachPatterns.some((pattern) => pattern.test(normalized))
      || withdrawalPatterns.some((pattern) => pattern.test(normalized))
      || !reassurancePatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'gently_settle_the_moment_without_reopening_it') {
    const closurePatterns = language === 'zh'
      ? [/这样就可以了/u, /先这样吧/u, /先到这里吧/u, /现在这样就好/u]
      : language === 'ja'
        ? [/今はこれでいい/u, /ここでいい/u]
        : [/that is enough for now/u, /enough for now/u, /that is enough/u];
    return /[?？]/u.test(normalized)
      || warmReachPatterns.some((pattern) => pattern.test(normalized))
      || !closurePatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'lightly_show_that_the_turn_landed_emotionally') {
    const emotionalBidPatterns = language === 'zh'
      ? [/有点在意/u, /落到了心里/u, /让我有点在意/u, /触到我了/u]
      : language === 'ja'
        ? [/心に触れた/u, /伝えたかった/u]
        : [/reached me/u, /landed with me/u, /wanted you to know that reached me/u];
    return /[?？]/u.test(normalized)
      || warmReachPatterns.some((pattern) => pattern.test(normalized))
      || withdrawalPatterns.some((pattern) => pattern.test(normalized))
      || !emotionalBidPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'acknowledge_the_reply_but_close_down_emotionally') {
    return warmReachPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful') {
    return withdrawalPatterns.some((pattern) => pattern.test(normalized))
      || (warmReachPatterns.some((pattern) => pattern.test(normalized))
        && !repairPatterns.some((pattern) => pattern.test(normalized)));
  }

  if (plan.content_strategy.core_message === 'make_one_small_repair_reaching_move') {
    const repairBidPatterns = language === 'zh'
      ? [/重新放软/u, /慢一点/u, /慢慢来/u, /修好/u]
      : language === 'ja'
        ? [/やわらかくしていこう/u, /少しずつ/u]
        : [/ease back into this/u, /make this gentler/u, /soften this together/u, /reset and build from here/u, /reset this/u];
    return /[?？]/u.test(normalized)
      || withdrawalPatterns.some((pattern) => pattern.test(normalized))
      || !repairBidPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'lightly_mark_that_it_did_not_land_well') {
    const protestBidPatterns = language === 'zh'
      ? [/不舒服/u, /不太对劲/u, /不太好受/u, /不太对/u]
      : language === 'ja'
        ? [/引っかかった/u, /少し/u]
        : [/did not sit right/u, /didn't sit right/u, /did not feel good/u];
    return /[?？]/u.test(normalized)
      || withdrawalPatterns.some((pattern) => pattern.test(normalized))
      || !protestBidPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'lightly_share_a_recent_public_life_result') {
    return warmReachPatterns.some((pattern) => pattern.test(normalized))
      || withdrawalPatterns.some((pattern) => pattern.test(normalized));
  }

  if (plan.content_strategy.core_message === 'briefly_confirm_the_concrete_next_step') {
    const taskConfirmationPatterns = language === 'zh'
      ? [/就这样做/u, /可以这样/u, /那就这样/u, /就按这个来/u, /^好[，,。]?/u, /^嗯[，,。]?/u]
      : language === 'ja'
        ? [/それで進めよう/u, /それでいい/u]
        : [/we can do that/u, /let'?s do that/u, /that works/u, /sounds good/u];
    const missingTaskReference = detectTaskConfirmationReferenceMissing(plan, normalized);
    return /[?？]/u.test(normalized)
      || !taskConfirmationPatterns.some((pattern) => pattern.test(normalized))
      || missingTaskReference;
  }

  return false;
}

export interface LimitedReplyEnforcementResult {
  reply: string | undefined;
  actions: Action[];
  enforcement: 'validated_passthrough' | 'safe_fallback' | 'dropped';
  validation_errors: string[];
  limited_s2_attempted: boolean;
  limited_s2_act_eligible: boolean;
  limited_s2_source: 'generated' | 'fallback_template' | 'dropped';
}

function budgetSentenceCount(replyLength: ReplyBehaviorPlan['interaction_constraints']['reply_length']): number {
  switch (replyLength) {
    case 'micro':
      return 1;
    case 'short':
      return 2;
    case 'medium':
      return 3;
    case 'long':
      return 5;
  }
}

function splitSentences(value: string): string[] {
  const matches = value.match(/[^。！？!?]+[。！？!?]?/g);
  return matches ? matches.map((part) => part.trim()).filter(Boolean) : [value.trim()].filter(Boolean);
}

function normalizeEnding(text: string, ending: ReplyBehaviorPlan['interaction_constraints']['ending_shape'], language: 'zh' | 'en' | 'ja'): string {
  const stripped = text.replace(/[。！？!?.]+$/u, '').trim();
  if (!stripped) return defaultFallback(language);
  const period = language === 'en' ? '.' : '。';
  switch (ending) {
    case 'hard_close':
      return `${stripped}${period}`;
    case 'soft_close':
      return `${stripped}${period}`;
    case 'await_reply':
      return `${stripped}${period}`;
    case 'open_loop':
      return `${stripped}${period}`;
  }
}

function renderSafeFallback(plan: ReplyBehaviorPlan, language: 'zh' | 'en' | 'ja'): string {
  const candidates = VARIANT_CANDIDATES[language][plan.speech_act_blueprint.act_type]?.[plan.content_strategy.emotional_tone] ?? [];
  const chosenCandidate = candidates.find((candidate) => !matchesAvoidList(candidate, plan.content_strategy.must_avoid));
  const toneVariant = chosenCandidate?.text ?? TONE_VARIANTS[language][plan.speech_act_blueprint.act_type]?.[plan.content_strategy.emotional_tone];
  const template = toneVariant ?? FALLBACK_TEMPLATES[language][plan.speech_act_blueprint.act_type] ?? defaultFallback(language);
  if (plan.speech_act_blueprint.act_type === 'open_question') {
    return template;
  }
  const baseUnits = [template];

  const sentences = baseUnits
    .flatMap((item) => splitSentences(item))
    .map((sentence) => sentence.replace(/[?？]/g, '').trim())
    .filter(Boolean);

  const limited = sentences.slice(0, Math.max(1, budgetSentenceCount(plan.interaction_constraints.reply_length)));
  const joined = limited.join('');
  return normalizeEnding(joined || defaultFallback(language), plan.interaction_constraints.ending_shape, language);
}

export function enforceLimitedReply(input: {
  reply: string | undefined;
  actions: Action[];
  plan: ReplyBehaviorPlan;
  language: AlanConfig['character_language'];
  limited_s2_attempted?: boolean;
  limited_s2_act_eligible?: boolean;
  enforce_planner_delivery_style?: boolean;
  on_failure?: 'fallback' | 'drop';
}): LimitedReplyEnforcementResult {
  const rawReply = input.reply?.trim() ?? '';
  const sanitizedReply = rawReply ? sanitizeS2Output(rawReply, input.plan) : '';
  const validationPlan: ReplyBehaviorPlan = input.enforce_planner_delivery_style
    ? input.plan
    : {
        ...input.plan,
        speech_act_blueprint: {
          ...input.plan.speech_act_blueprint,
          delivery_style: 'single',
        },
      };
  const validation = sanitizedReply ? validateS2Output(validationPlan, sanitizedReply) : { ok: false, errors: ['MALFORMED_OUTPUT'] };
  const blockedRiskClasses = blockedRiskClassesFromPlan(input.plan);
  const semanticRiskClasses = sanitizedReply ? detectSemanticRiskClasses(sanitizedReply, input.language) : new Set<LimitedRiskClass>();
  const semanticBlocked = [...semanticRiskClasses].some((riskClass) => blockedRiskClasses.has(riskClass));
  const contentFrameMismatch = sanitizedReply ? detectContentFrameMismatch(input.plan, sanitizedReply, input.language) : false;
  const taskConfirmationReferenceMissing = sanitizedReply
    ? detectTaskConfirmationReferenceMissing(input.plan, sanitizedReply)
    : false;
  const limitedS2Attempted = input.limited_s2_attempted ?? false;
  const limitedS2ActEligible = input.limited_s2_act_eligible ?? false;
  const failureMode = input.on_failure ?? 'fallback';

  if (validation.ok && !semanticBlocked && !contentFrameMismatch) {
    const convertedReply = convertSplitDelimiters(sanitizedReply);
    return {
      reply: convertedReply,
      actions: input.actions.map((action) => action.type === 'reply' ? { ...action, content: convertedReply } : action),
      enforcement: 'validated_passthrough',
      validation_errors: [],
      limited_s2_attempted: limitedS2Attempted,
      limited_s2_act_eligible: limitedS2ActEligible,
      limited_s2_source: 'generated',
    };
  }

  const validationErrors = contentFrameMismatch
    ? [...new Set([
      ...(semanticBlocked ? [...validation.errors, 'SEMANTIC_RISK_BLOCKED'] : validation.errors),
      ...(taskConfirmationReferenceMissing ? ['TASK_CONFIRMATION_REFERENCE_MISSING'] : []),
      'CONTENT_FRAME_MISMATCH',
    ])]
    : semanticBlocked
      ? [...new Set([...validation.errors, 'SEMANTIC_RISK_BLOCKED'])]
      : validation.errors;

  if (failureMode === 'drop') {
    return {
      reply: undefined,
      actions: input.actions.filter((action) => action.type !== 'reply'),
      enforcement: 'dropped',
      validation_errors: validationErrors,
      limited_s2_attempted: limitedS2Attempted,
      limited_s2_act_eligible: limitedS2ActEligible,
      limited_s2_source: 'dropped',
    };
  }

  const fallbackReply = renderSafeFallback(input.plan, input.language);
  const fallbackActions = input.actions.map((action) =>
    action.type === 'reply' ? { ...action, content: fallbackReply } : action,
  );

  return {
    reply: fallbackReply,
    actions: fallbackActions,
    enforcement: 'safe_fallback',
    validation_errors: validationErrors,
    limited_s2_attempted: limitedS2Attempted,
    limited_s2_act_eligible: limitedS2ActEligible,
    limited_s2_source: 'fallback_template',
  };
}
