import type { ReplyBehaviorPlan } from '../planner/index.js';

export interface S2ValidationResult {
  ok: boolean;
  errors: string[];
}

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

  if (replyLength === 'micro') {
    if (sentences > 1 || clauses > 1) {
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

export function validateS2Output(plan: ReplyBehaviorPlan, output: string): S2ValidationResult {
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

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
  };
}
