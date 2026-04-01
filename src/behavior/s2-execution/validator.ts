import type { ReplyBehaviorPlan } from '../planner/index.js';

export interface S2ValidationResult {
  ok: boolean;
  errors: string[];
}

export type S2ValidationLanguage = 'zh' | 'en' | 'ja';

function splitSegments(output: string): string[] {
  return output.split('[SPLIT]').map((part) => part.trim()).filter(Boolean);
}

function countQuestions(text: string): number {
  return (text.match(/[?？]/g) ?? []).length;
}

function sentenceCount(text: string): number {
  return text
    .split(/[。！？!?]+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

function clauseCount(text: string): number {
  return text
    .split(/[，,；;：:\n]+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

function hasMalformedWrapper(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('```') || trimmed.startsWith('{') || trimmed.startsWith('[');
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function warmReachPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/想起你/u, /想你/u, /念着你/u, /小小的念头/u, /留给你/u];
  if (language === 'ja') return [/思い出してた/u, /小さな気持ち/u];
  return [/crossed my mind/u, /leave you a small thought/u, /thinking of you/u];
}

function withdrawalPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/我看到了/u, /我知道了/u];
  if (language === 'ja') return [/見たよ/u, /わかった/u];
  return [/i saw it/u, /got it\.?$/u, /that is enough/u];
}

function repairPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/还是会有点难受/u, /有点难受/u, /慢慢缓下来/u];
  if (language === 'ja') return [/しんどかった/u, /落ち着いてる/u];
  return [/still hurt a little/u, /i hear you/u];
}

function openQuestionPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/[?？]/u, /什么感觉/u, /是什么样/u];
  if (language === 'ja') return [/[?？]/u, /どんな感じ/u];
  return [/[?？]/u, /what was that like/u, /what did that feel like/u];
}

function reassurancePatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/安稳感/u, /安心一点/u, /一点点安心/u, /安心些/u];
  if (language === 'ja') return [/安心したかった/u, /少しだけ.*安心/u];
  return [/little steadiness/u, /needed a little steadiness/u, /needed a little reassurance/u];
}

function closurePatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/这样就可以了/u, /先这样吧/u, /先到这里吧/u, /现在这样就好/u];
  if (language === 'ja') return [/今はこれでいい/u, /ここでいい/u];
  return [/that is enough for now/u, /enough for now/u, /that is enough/u];
}

function emotionalBidPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/有点在意/u, /落到了心里/u, /让我有点在意/u, /触到我了/u];
  if (language === 'ja') return [/心に触れた/u, /伝えたかった/u];
  return [/reached me/u, /landed with me/u, /wanted you to know that reached me/u];
}

function repairBidPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/重新放软/u, /慢一点/u, /慢慢来/u, /修好/u];
  if (language === 'ja') return [/やわらかくしていこう/u, /少しずつ/u];
  return [/ease back into this/u, /make this gentler/u, /soften this together/u];
}

function protestBidPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/不舒服/u, /不太对劲/u, /不太好受/u, /不太对/u];
  if (language === 'ja') return [/引っかかった/u, /少し/u];
  return [/did not sit right/u, /didn't sit right/u, /did not feel good/u];
}

function retellingPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/小见闻/u, /带回来/u, /小事/u, /说给你听/u];
  if (language === 'ja') return [/持ち帰って/u, /小さなこと/u];
  return [/bring back/u, /small thing/i, /noticed/u];
}

function taskConfirmationPatterns(language: S2ValidationLanguage): RegExp[] {
  if (language === 'zh') return [/就这样做/u, /可以这样/u, /那就这样/u, /就按这个来/u, /^好[，,。]?/u, /^嗯[，,。]?/u];
  if (language === 'ja') return [/それで進めよう/u, /それでいい/u];
  return [/we can do that/u, /let'?s do that/u, /that works/u, /sounds good/u];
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

  const tokens = plan.content_strategy.must_include
    .flatMap((entry) => entry.toLowerCase().match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}|[\u3040-\u30ff]{2,}/gu) ?? [])
    .filter((token) => !genericTokens.has(token))
    .filter((token, index, values) => values.indexOf(token) === index);

  return tokens;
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

function validateContentFrame(plan: ReplyBehaviorPlan, output: string, language: S2ValidationLanguage, errors: string[]): void {
  const normalized = normalizeText(output);
  const hasQuestion = /[?？]/u.test(normalized);
  const hasWarmReach = matchesAny(normalized, warmReachPatterns(language));
  const hasWithdrawal = matchesAny(normalized, withdrawalPatterns(language));
  const hasRepair = matchesAny(normalized, repairPatterns(language));
  const hasOpenQuestion = matchesAny(normalized, openQuestionPatterns(language));
  const hasReassurance = matchesAny(normalized, reassurancePatterns(language));
  const hasClosure = matchesAny(normalized, closurePatterns(language));
  const hasEmotionalBid = matchesAny(normalized, emotionalBidPatterns(language));
  const hasRepairBid = matchesAny(normalized, repairBidPatterns(language));
  const hasProtestBid = matchesAny(normalized, protestBidPatterns(language));
  const hasRetelling = matchesAny(normalized, retellingPatterns(language));
  const hasTaskConfirmation = matchesAny(normalized, taskConfirmationPatterns(language));

  let mismatch = false;

  if (plan.content_strategy.core_message === 'gently_reach_out_without_pressure') {
    mismatch = hasQuestion
      || hasWithdrawal
      || hasEmotionalBid
      || hasRepair
      || hasReassurance
      || hasClosure
      || hasTaskConfirmation
      || hasRetelling
      || !hasWarmReach;
  } else if (plan.content_strategy.core_message === 'lightly_ask_one_grounded_follow_up_question') {
    mismatch = !hasOpenQuestion || hasWithdrawal;
  } else if (plan.content_strategy.core_message === 'lightly_seek_a_little_reassurance_without_pressure') {
    mismatch = hasQuestion || hasWarmReach || hasWithdrawal || !hasReassurance;
  } else if (plan.content_strategy.core_message === 'gently_settle_the_moment_without_reopening_it') {
    mismatch = hasQuestion
      || hasWarmReach
      || hasEmotionalBid
      || hasRepair
      || hasReassurance
      || hasRetelling
      || hasTaskConfirmation
      || !hasClosure;
  } else if (plan.content_strategy.core_message === 'lightly_show_that_the_turn_landed_emotionally') {
    mismatch = hasQuestion || hasWarmReach || hasWithdrawal || !hasEmotionalBid;
  } else if (plan.content_strategy.core_message === 'acknowledge_the_reply_but_close_down_emotionally') {
    mismatch = hasWarmReach;
  } else if (plan.content_strategy.core_message === 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful') {
    mismatch = hasWithdrawal || (hasWarmReach && !hasRepair);
  } else if (plan.content_strategy.core_message === 'make_one_small_repair_reaching_move') {
    mismatch = hasQuestion || hasWithdrawal || !hasRepairBid;
  } else if (plan.content_strategy.core_message === 'lightly_mark_that_it_did_not_land_well') {
    mismatch = hasQuestion || hasWithdrawal || !hasProtestBid;
  } else if (plan.content_strategy.core_message === 'lightly_share_a_recent_public_life_result') {
    mismatch = hasWarmReach || hasWithdrawal;
  } else if (plan.content_strategy.core_message === 'briefly_confirm_the_concrete_next_step') {
    const taskReferenceTokens = extractTaskReferenceTokens(plan);
    const missingTaskReference = taskReferenceTokens.length > 0
      && !hasTaskReferenceMatch(plan, normalized);
    mismatch = hasQuestion || !hasTaskConfirmation || missingTaskReference;
    if (missingTaskReference) {
      errors.push('TASK_CONFIRMATION_REFERENCE_MISSING');
    }
  }

  if (mismatch) {
    errors.push('CONTENT_FRAME_MISMATCH');
  }
}

function validateSplitStyle(plan: ReplyBehaviorPlan, output: string, errors: string[]): void {
  const segments = splitSegments(output);
  const count = segments.length;
  const style = plan.speech_act_blueprint.delivery_style;

  if ((style === 'single' || style === 'minimal') && count !== 1) {
    errors.push('SPLIT_COUNT_MISMATCH');
  }
  if (style === 'short_split' && (count < 2 || count > 3)) {
    errors.push('SPLIT_COUNT_MISMATCH');
  }
  if (style === 'burst_candidate' && (count < 3 || count > 4)) {
    errors.push('SPLIT_COUNT_MISMATCH');
  }
}

function validateEndingShape(plan: ReplyBehaviorPlan, output: string, errors: string[]): void {
  const trimmed = output.trim();
  const ending = plan.interaction_constraints.ending_shape;

  if (ending === 'hard_close' && /[?？]/.test(trimmed)) {
    errors.push('ENDING_SHAPE_VIOLATION');
  }
  if (ending === 'soft_close' && /[?？]{1,}$/.test(trimmed)) {
    errors.push('ENDING_SHAPE_VIOLATION');
  }
}

function validateBudget(plan: ReplyBehaviorPlan, output: string, errors: string[]): void {
  const sentences = sentenceCount(output);
  const clauses = clauseCount(output);
  const replyLength = plan.interaction_constraints.reply_length;
  const compactCjkMicro = /[\u4e00-\u9fff\u3040-\u30ff]/u.test(output)
    && sentences === 1
    && clauses <= 2
    && output.length <= 16;

  if (replyLength === 'micro') {
    if ((sentences > 1 || clauses > 1) && !compactCjkMicro) {
      errors.push('INFORMATION_BUDGET_EXCEEDED');
    }
    return;
  }

  if (replyLength === 'short') {
    if (sentences > 2 || clauses > 2) {
      errors.push('INFORMATION_BUDGET_EXCEEDED');
    }
    return;
  }

  if (replyLength === 'medium') {
    if (sentences > 3 || clauses > 4) {
      errors.push('INFORMATION_BUDGET_EXCEEDED');
    }
    return;
  }

  if (replyLength === 'long') {
    if (sentences > 5 || clauses > 6) {
      errors.push('INFORMATION_BUDGET_EXCEEDED');
    }
  }
}

function splitSentences(text: string): string[] {
  const matches = text.match(/[^。！？!?]+[。！？!?]*/g);
  return matches ? matches.map((s) => s.trim()).filter(Boolean) : [text.trim()].filter(Boolean);
}

function maxSentencesForLength(replyLength: ReplyBehaviorPlan['interaction_constraints']['reply_length']): number {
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

export function sanitizeS2Output(output: string, plan: ReplyBehaviorPlan): string {
  let text = output.trim();

  // Strip markdown code block wrapping
  if (text.startsWith('```') && text.endsWith('```')) {
    text = text.slice(3, -3).replace(/^\w*\n/, '').trim();
  }

  // Strip JSON wrapping - try to extract text field
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed.text === 'string') text = parsed.text.trim();
      else if (typeof parsed.reply === 'string') text = parsed.reply.trim();
      else if (typeof parsed.content === 'string') text = parsed.content.trim();
    } catch {
      /* not valid JSON, leave as-is */
    }
  }

  // Normalize legacy single-asterisk narration markers into the canonical
  // double-asterisk source contract so downstream segmentation only needs to
  // decode one explicit mechanism.
  text = text.replace(/(^|[\s\u3000])\*([^*\n]+?)\*(?=($|[\s\u3000,.!?，。！？：:]))/g, (_match, prefix, content, suffix) => {
    return `${prefix}**${content.trim()}**${suffix}`.replace(/\s{2,}/g, ' ');
  });

  // Remove [SPLIT] markers when delivery_style requires single segment
  const style = plan.speech_act_blueprint.delivery_style;
  if ((style === 'single' || style === 'minimal') && text.includes('[SPLIT]')) {
    text = text
      .split('[SPLIT]')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
  }

  // === Phase 2: Content-level fixes ===
  const replyLength = plan.interaction_constraints.reply_length;
  const maxQuestions = plan.interaction_constraints.may_ask_question
    ? plan.interaction_constraints.question_count_max
    : 0;
  const endingShape = plan.interaction_constraints.ending_shape;
  const deliveryStyle = plan.speech_act_blueprint.delivery_style;

  // 2a: Truncate to sentence budget (single/minimal only; split handled in 2d/2e)
  if (deliveryStyle === 'single' || deliveryStyle === 'minimal') {
    const sentences = splitSentences(text);
    const budget = maxSentencesForLength(replyLength);
    if (sentences.length > budget) {
      text = sentences.slice(0, budget).join('');
    }
  }

  // 2b: Remove excess questions
  const currentQuestions = countQuestions(text);
  if (currentQuestions > maxQuestions) {
    const sentences = splitSentences(text);
    let questionsToRemove = currentQuestions - maxQuestions;
    for (let i = sentences.length - 1; i >= 0 && questionsToRemove > 0; i--) {
      const qCount = countQuestions(sentences[i]);
      if (qCount > 0) {
        sentences.splice(i, 1);
        questionsToRemove -= qCount;
      }
    }
    const cleaned = sentences.join('');
    if (cleaned.trim()) {
      text = cleaned;
    }
  }

  // 2c: Fix ending shape
  if (endingShape === 'hard_close') {
    text = text.replace(/[?？]/g, '');
  }
  if (endingShape === 'soft_close') {
    text = text.replace(/[?？]+\s*$/, '');
  }

  // 2d: Fix [SPLIT] count for short_split
  if (deliveryStyle === 'short_split') {
    const segments = splitSegments(text);
    if (segments.length === 1) {
      const sentences = splitSentences(text);
      if (sentences.length >= 2) {
        const midpoint = Math.ceil(sentences.length / 2);
        text = sentences.slice(0, midpoint).join('') + ' [SPLIT] ' + sentences.slice(midpoint).join('');
      }
    } else if (segments.length > 3) {
      text = segments.slice(0, 2).join(' [SPLIT] ') + ' [SPLIT] ' + segments.slice(2).join(' ');
    }
  }

  // 2e: Per-segment sentence truncation for split styles
  if (deliveryStyle === 'short_split' || deliveryStyle === 'burst_candidate') {
    const segments = splitSegments(text);
    const perSegmentBudget = maxSentencesForLength(replyLength);
    const truncatedSegments = segments.map((seg) => {
      const sentences = splitSentences(seg);
      return sentences.length > perSegmentBudget
        ? sentences.slice(0, perSegmentBudget).join('')
        : seg;
    });
    text = truncatedSegments.join(' [SPLIT] ');
  }

  text = text.replace(/[ \t]{2,}/g, ' ');
  return text;
}

export function validateS2Output(
  plan: ReplyBehaviorPlan,
  output: string,
  language?: S2ValidationLanguage,
): S2ValidationResult {
  const errors: string[] = [];
  const trimmed = output.trim();

  if (!trimmed || hasMalformedWrapper(trimmed)) {
    errors.push('MALFORMED_OUTPUT');
  }

  const questions = countQuestions(trimmed);
  if (!plan.interaction_constraints.may_ask_question || plan.interaction_constraints.question_count_max === 0) {
    if (questions > 0) errors.push('QUESTION_BUDGET_EXCEEDED');
  } else if (questions > plan.interaction_constraints.question_count_max) {
    errors.push('QUESTION_BUDGET_EXCEEDED');
  }

  validateSplitStyle(plan, trimmed, errors);
  validateEndingShape(plan, trimmed, errors);
  validateBudget(plan, trimmed, errors);
  if (language) {
    validateContentFrame(plan, trimmed, language, errors);
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
  };
}

export function convertSplitDelimiters(text: string): string {
  return text.replace(/\s*\[SPLIT\]\s*/g, '\n\n---\n\n');
}
