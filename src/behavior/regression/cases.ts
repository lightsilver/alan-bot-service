import fs from 'node:fs';
import path from 'node:path';
import { processIncomingEvent, type EventInterpretationOutput } from '../event-processor/index.js';
import { ingestMergedUserTurn } from '../intake/state-ingestion.js';
import { mergeUserTurnBatch, type UserTurnFragment } from '../intake/turn-assembler.js';
import { planReplyBehavior, type ReplyBehaviorPlan } from '../planner/index.js';
import { validateS2Output, type S2ValidationResult } from '../s2-execution/validator.js';
import type { RuntimeState } from '../state/types.js';
import { runTimeSync } from '../time-sync/index.js';

export const GOLDEN_CASE_IDS = ['BR-001', 'BR-002', 'BR-003', 'BR-004'] as const;
export type GoldenCaseId = (typeof GOLDEN_CASE_IDS)[number];

export interface GoldenCaseDefinition {
  id: GoldenCaseId;
  slug: string;
  title: string;
  state_fixture: string;
  event_fixture: string;
  expected_fixture: string;
}

export interface GoldenCaseExpected {
  case_id: string;
  expected_directions: Record<string, string>;
  structural_output: Record<string, unknown>;
}

interface GoldenEventFixture {
  case_id: string;
  trigger: 'user_message' | 'proactive_authorized';
  now: string;
  fragments?: UserTurnFragment[];
  s1_output: EventInterpretationOutput;
  candidate_output: string;
}

export interface GoldenCaseExecution {
  before_state: RuntimeState;
  after_time_sync: RuntimeState;
  after_ingestion?: RuntimeState;
  after_event?: RuntimeState;
  merged_turn?: ReturnType<typeof mergeUserTurnBatch>;
  plan: ReplyBehaviorPlan;
  s2_validation: S2ValidationResult;
}

const ROOT = path.resolve(process.cwd(), 'fixtures');

const DEFINITIONS: Record<GoldenCaseId, GoldenCaseDefinition> = {
  'BR-001': {
    id: 'BR-001',
    slug: 'br-001-delayed-repair',
    title: 'Delayed Repair',
    state_fixture: path.join(ROOT, 'states', 'br-001-delayed-repair.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-001-delayed-repair.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-001-delayed-repair.expected.json'),
  },
  'BR-002': {
    id: 'BR-002',
    slug: 'br-002-delayed-dismissive',
    title: 'Delayed Dismissive Reply',
    state_fixture: path.join(ROOT, 'states', 'br-002-delayed-dismissive.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-002-delayed-dismissive.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-002-delayed-dismissive.expected.json'),
  },
  'BR-003': {
    id: 'BR-003',
    slug: 'br-003-safe-proactive-growth',
    title: 'Safe Proactive Growth',
    state_fixture: path.join(ROOT, 'states', 'br-003-safe-proactive-growth.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-003-safe-proactive-growth.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-003-safe-proactive-growth.expected.json'),
  },
  'BR-004': {
    id: 'BR-004',
    slug: 'br-004-event-storm',
    title: 'Concurrent Event Storm Debounce',
    state_fixture: path.join(ROOT, 'states', 'br-004-event-storm.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-004-event-storm.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-004-event-storm.expected.json'),
  },
};

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
}

function mergeDeep<T extends Record<string, any>>(base: T, patch: Record<string, any>): T {
  const result: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && result[key] && typeof result[key] === 'object' && !Array.isArray(result[key])) {
      result[key] = mergeDeep(result[key], value as Record<string, any>);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

function makeBaselineState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T10:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'user',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 81,
      attachment_score: 78,
      safety_score: 58,
      initiative_habit: 57,
      rupture_load: 28,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 18,
      inhibition: 82,
      expressivity: 34,
      attachment_need: 68,
      boundary_sensitivity: 62,
      conflict_reactivity: 27,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -26,
      arousal: 68,
      sparse_tags: {
        anxiety: 61,
        hurt: 36,
        disappointment: 22,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: {
      status: 'active',
      target: 'user',
      kind: 'emotional_bid',
      urgency: 4,
      response_weight: 0.8,
      temporal_bounds: {
        created_at: '2026-03-07T10:00:00.000Z',
        soft_expires_at: '2026-03-07T11:30:00.000Z',
        hard_expires_at: '2026-03-07T13:00:00.000Z',
        sleep_pause_enabled: false,
      },
      breach_penalty: {
        rupture_weight: 'high',
        safety_weight: 'medium',
      },
    },
  };
}

function inflateState(partial: Record<string, unknown>): RuntimeState {
  const payload = (partial.state ?? partial) as Record<string, unknown>;
  return mergeDeep(makeBaselineState(), payload);
}

export function getGoldenCaseDefinition(id: GoldenCaseId): GoldenCaseDefinition {
  return DEFINITIONS[id];
}

export function loadGoldenCaseFixtures(id: GoldenCaseId): {
  definition: GoldenCaseDefinition;
  state: Record<string, unknown>;
  event: GoldenEventFixture;
  expected: GoldenCaseExpected;
} {
  const definition = getGoldenCaseDefinition(id);
  return {
    definition,
    state: readJson<Record<string, unknown>>(definition.state_fixture),
    event: readJson<GoldenEventFixture>(definition.event_fixture),
    expected: readJson<GoldenCaseExpected>(definition.expected_fixture),
  };
}

function readPath(obj: Record<string, unknown>, pathExpr: string): number | string | undefined {
  return pathExpr.split('.').reduce<any>((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

export function validateExpectedDirections(before: RuntimeState, after: RuntimeState, expected: GoldenCaseExpected): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!expected.expected_directions || Object.keys(expected.expected_directions).length === 0) {
    errors.push('expected_directions is empty');
  }
  for (const [field, direction] of Object.entries(expected.expected_directions ?? {})) {
    const beforeValue = readPath(before as unknown as Record<string, unknown>, field);
    const afterValue = readPath(after as unknown as Record<string, unknown>, field);
    if (typeof beforeValue !== 'number' || typeof afterValue !== 'number') {
      errors.push(`direction field must resolve to numbers: ${field}`);
      continue;
    }
    if (direction === 'increase' && !(afterValue > beforeValue)) errors.push(`${field} did not increase`);
    if (direction === 'decrease' && !(afterValue < beforeValue)) errors.push(`${field} did not decrease`);
    if (direction === 'stable_or_increase' && !(afterValue >= beforeValue)) errors.push(`${field} did not stay/increase`);
    if (direction === 'stable_or_decrease' && !(afterValue <= beforeValue)) errors.push(`${field} did not stay/decrease`);
  }
  return { ok: errors.length === 0, errors };
}

export function validateStructuralOutputExpectations(input: {
  expected: GoldenCaseExpected;
  plan: ReplyBehaviorPlan;
  validation: S2ValidationResult;
  merged_turn?: ReturnType<typeof mergeUserTurnBatch>;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const shape = input.expected.structural_output ?? {};
  if (shape.must_not_have_question && input.plan.interaction_constraints.question_count_max !== 0) {
    errors.push('question budget is not closed');
  }
  if (shape.reply_length && Array.isArray(shape.reply_length) && !shape.reply_length.includes(input.plan.interaction_constraints.reply_length)) {
    errors.push('reply_length not allowed');
  }
  if (shape.allowed_act_types && Array.isArray(shape.allowed_act_types) && !shape.allowed_act_types.includes(input.plan.speech_act_blueprint.act_type)) {
    errors.push('act_type not allowed');
  }
  if (shape.question_count_max != null && input.plan.interaction_constraints.question_count_max > Number(shape.question_count_max)) {
    errors.push('question_count_max exceeded');
  }
  if (shape.requires_merged_turn && !input.merged_turn) {
    errors.push('merged turn missing');
  }
  if (shape.preserve_first_arrival && input.merged_turn && input.merged_turn.first_arrival_at !== input.merged_turn.fragments[0]?.timestamp) {
    errors.push('first_arrival_at not preserved');
  }
  if (!input.validation.ok) {
    errors.push(...input.validation.errors.map((error) => `validator:${error}`));
  }
  return { ok: errors.length === 0, errors };
}

export function executeGoldenCase(id: GoldenCaseId): GoldenCaseExecution {
  const loaded = loadGoldenCaseFixtures(id);
  const before = inflateState(loaded.state);
  const afterTimeSync = runTimeSync(before, { now: loaded.event.now }).next_state;

  if (loaded.event.trigger === 'proactive_authorized') {
    const plan = planReplyBehavior({
      state: afterTimeSync,
      trigger: 'proactive_authorized',
      interpretation: loaded.event.s1_output,
    });
    const validation = validateS2Output(plan, loaded.event.candidate_output);
    return {
      before_state: before,
      after_time_sync: afterTimeSync,
      plan,
      s2_validation: validation,
    };
  }

  const fragments = loaded.event.fragments ?? [];
  const mergedTurn = mergeUserTurnBatch(fragments);
  const afterIngestion = ingestMergedUserTurn({ state: afterTimeSync, turn: mergedTurn }).next_state;
  const afterEvent = processIncomingEvent({
    state: afterIngestion,
    event: {
      type: loaded.event.trigger,
      content: mergedTurn.merged_content,
      timestamp: mergedTurn.first_arrival_at,
    },
    s1Output: loaded.event.s1_output,
  }).next_state;

  const plan = planReplyBehavior({
    state: afterEvent,
    trigger: loaded.event.trigger,
    interpretation: loaded.event.s1_output,
  });
  const validation = validateS2Output(plan, loaded.event.candidate_output);

  return {
    before_state: before,
    after_time_sync: afterTimeSync,
    after_ingestion: afterIngestion,
    after_event: afterEvent,
    merged_turn: mergedTurn,
    plan,
    s2_validation: validation,
  };
}
