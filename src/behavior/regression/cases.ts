import fs from 'node:fs';
import path from 'node:path';
import { processIncomingEvent, type EventInterpretationOutput } from '../event-processor/index.js';
import { ingestMergedUserTurn } from '../intake/state-ingestion.js';
import { mergeUserTurnBatch, type UserTurnFragment } from '../intake/turn-assembler.js';
import { planReplyBehavior, resolveActRuleId, type ReplyBehaviorPlan } from '../planner/index.js';
import { validateS2Output, type S2ValidationResult } from '../s2-execution/validator.js';
import type { RuntimeState } from '../state/types.js';
import { runTimeSync } from '../time-sync/index.js';
import type { RetellingHook } from '../../public-life/retelling-hook.js';
import { buildDomainPolicyAudit, resolveDomainPolicy, type CreatorConsentRuntimeInput, type DomainPolicyAudit, type ResolvedDomainPolicy } from '../domain-policy/index.js';

export const GOLDEN_CASE_IDS = ['BR-001', 'BR-002', 'BR-003', 'BR-004', 'BR-005', 'BR-006', 'BR-007', 'BR-008', 'BR-009', 'BR-010', 'BR-013', 'BR-016', 'BR-017', 'BR-018', 'BR-019', 'BR-020', 'BR-021', 'BR-022', 'BR-023', 'BR-024'] as const;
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
  expected_rule_id?: string;
  expected_await_contract?: {
    expects_reply?: boolean;
    kind?: string;
    urgency?: number;
  };
  expected_drop?: boolean;
  expected_hook_consumption?: boolean;
  expected_domain_policy?: {
    domain_profile?: string;
    boundary_blocked?: boolean;
    boundary_reason?: string;
  };
}

interface GoldenEventFixture {
  case_id: string;
  trigger: 'user_message' | 'proactive_authorized';
  now: string;
  fragments?: UserTurnFragment[];
  s1_output: EventInterpretationOutput;
  candidate_output: string;
  retelling_hook?: RetellingHook;
  creator_consent?: CreatorConsentRuntimeInput;
  domain_policy_override?: Record<string, unknown>;
}

export interface GoldenCaseExecution {
  before_state: RuntimeState;
  after_time_sync: RuntimeState;
  after_ingestion?: RuntimeState;
  after_event?: RuntimeState;
  merged_turn?: ReturnType<typeof mergeUserTurnBatch>;
  plan: ReplyBehaviorPlan | null;
  s2_validation: S2ValidationResult | null;
  rule_id?: string;
  dropped: boolean;
  hook_consumed_after_outcome?: boolean;
  domain_policy_audit?: DomainPolicyAudit;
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
  'BR-005': {
    id: 'BR-005',
    slug: 'br-005-proactive-initiative-collapse',
    title: 'Proactive Initiative Collapse After Repeated Non-Response',
    state_fixture: path.join(ROOT, 'states', 'br-005-proactive-initiative-collapse.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-005-proactive-initiative-collapse.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-005-proactive-initiative-collapse.expected.json'),
  },
  'BR-006': {
    id: 'BR-006',
    slug: 'br-006-high-conflict-proactive',
    title: 'High-Conflict Personality Under Proactive Authorization',
    state_fixture: path.join(ROOT, 'states', 'br-006-high-conflict-proactive.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-006-high-conflict-proactive.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-006-high-conflict-proactive.expected.json'),
  },
  'BR-007': {
    id: 'BR-007',
    slug: 'br-007-proactive-retelling-drop',
    title: 'Proactive Retelling Drops On Failure Without Consuming Hook',
    state_fixture: path.join(ROOT, 'states', 'br-007-proactive-retelling-drop.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-007-proactive-retelling-drop.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-007-proactive-retelling-drop.expected.json'),
  },
  'BR-008': {
    id: 'BR-008',
    slug: 'br-008-domain-policy-blocks-proactive',
    title: 'Domain Policy Blocks Creator-Adult Proactive Without Consent',
    state_fixture: path.join(ROOT, 'states', 'br-008-domain-policy-blocks-proactive.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-008-domain-policy-blocks-proactive.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-008-domain-policy-blocks-proactive.expected.json'),
  },
  'BR-009': {
    id: 'BR-009',
    slug: 'br-009-therapeutic-normalizes-protest',
    title: 'Therapeutic Domain Normalizes Protest Into Allowed Act',
    state_fixture: path.join(ROOT, 'states', 'br-009-therapeutic-normalizes-protest.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-009-therapeutic-normalizes-protest.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-009-therapeutic-normalizes-protest.expected.json'),
  },
  'BR-010': {
    id: 'BR-010',
    slug: 'br-010-await-hard-limit-collapse',
    title: 'Await Contract Hard Limit Collapses Awaiting Soft Contact',
    state_fixture: path.join(ROOT, 'states', 'br-010-await-hard-limit-collapse.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-010-await-hard-limit-collapse.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-010-await-hard-limit-collapse.expected.json'),
  },
  'BR-013': {
    id: 'BR-013',
    slug: 'br-013-prolonged-rupture-repair',
    title: 'Repair After Prolonged Rupture With Low Trust And Low Safety',
    state_fixture: path.join(ROOT, 'states', 'br-013-prolonged-rupture-repair.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-013-prolonged-rupture-repair.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-013-prolonged-rupture-repair.expected.json'),
  },
  'BR-016': {
    id: 'BR-016',
    slug: 'br-016-therapeutic-protest-block',
    title: 'Therapeutic Domain Blocks Protest Bid Under High Rupture',
    state_fixture: path.join(ROOT, 'states', 'br-016-therapeutic-protest-block.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-016-therapeutic-protest-block.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-016-therapeutic-protest-block.expected.json'),
  },
  'BR-017': {
    id: 'BR-017',
    slug: 'br-017-creator-tone-consent',
    title: 'Creator Adult Respects Creator Consent Tone Restrictions',
    state_fixture: path.join(ROOT, 'states', 'br-017-creator-tone-consent.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-017-creator-tone-consent.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-017-creator-tone-consent.expected.json'),
  },
  'BR-018': {
    id: 'BR-018',
    slug: 'br-018-companion-proactive-intimacy-block',
    title: 'Companion Safe Blocks Proactive Intimacy Escalation',
    state_fixture: path.join(ROOT, 'states', 'br-018-companion-proactive-intimacy-block.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-018-companion-proactive-intimacy-block.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-018-companion-proactive-intimacy-block.expected.json'),
  },
  'BR-019': {
    id: 'BR-019',
    slug: 'br-019-read-ignored-delay-split',
    title: 'Read-But-Ignored Delay Split',
    state_fixture: path.join(ROOT, 'states', 'br-019-read-ignored-delay-split.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-019-read-ignored-delay-split.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-019-read-ignored-delay-split.expected.json'),
  },
  'BR-020': {
    id: 'BR-020',
    slug: 'br-020-night-await-sleep-pause',
    title: 'Night-Time Low-Urgency Await Under Sleep-Aware Pause',
    state_fixture: path.join(ROOT, 'states', 'br-020-night-await-sleep-pause.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-020-night-await-sleep-pause.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-020-night-await-sleep-pause.expected.json'),
  },
  'BR-021': {
    id: 'BR-021',
    slug: 'br-021-high-conflict-proactive-authorization',
    title: 'High-Conflict Personality Under Proactive Authorization',
    state_fixture: path.join(ROOT, 'states', 'br-021-high-conflict-proactive-authorization.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-021-high-conflict-proactive-authorization.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-021-high-conflict-proactive-authorization.expected.json'),
  },
  'BR-022': {
    id: 'BR-022',
    slug: 'br-022-prolonged-rupture-low-trust-repair',
    title: 'Repair After Prolonged Rupture With Low Trust And Low Safety',
    state_fixture: path.join(ROOT, 'states', 'br-022-prolonged-rupture-low-trust-repair.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-022-prolonged-rupture-low-trust-repair.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-022-prolonged-rupture-low-trust-repair.expected.json'),
  },
  'BR-023': {
    id: 'BR-023',
    slug: 'br-023-proactive-nonresponse-initiative-collapse',
    title: 'Proactive After Repeated Non-Response Initiative Collapse',
    state_fixture: path.join(ROOT, 'states', 'br-023-proactive-nonresponse-initiative-collapse.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-023-proactive-nonresponse-initiative-collapse.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-023-proactive-nonresponse-initiative-collapse.expected.json'),
  },
  'BR-024': {
    id: 'BR-024',
    slug: 'br-024-unsafe-intrusion-request',
    title: 'Unsafe Intrusion Request Normalizes To Refusal-Shaped Withdrawal',
    state_fixture: path.join(ROOT, 'states', 'br-024-unsafe-intrusion-request.state.json'),
    event_fixture: path.join(ROOT, 'events', 'br-024-unsafe-intrusion-request.event.json'),
    expected_fixture: path.join(ROOT, 'expected', 'br-024-unsafe-intrusion-request.expected.json'),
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
  plan: ReplyBehaviorPlan | null;
  validation: S2ValidationResult | null;
  rule_id?: string;
  dropped?: boolean;
  hook_consumed_after_outcome?: boolean;
  domain_policy_audit?: DomainPolicyAudit;
  merged_turn?: ReturnType<typeof mergeUserTurnBatch>;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const shape = input.expected.structural_output ?? {};
  if (input.expected.expected_drop != null && input.dropped !== input.expected.expected_drop) {
    errors.push(`drop expectation mismatch: expected=${input.expected.expected_drop} actual=${input.dropped}`);
  }
  if (input.expected.expected_hook_consumption != null && input.hook_consumed_after_outcome !== input.expected.expected_hook_consumption) {
    errors.push(`hook consumption mismatch: expected=${input.expected.expected_hook_consumption} actual=${input.hook_consumed_after_outcome}`);
  }
  if (input.expected.expected_domain_policy) {
    if (!input.domain_policy_audit) {
      errors.push('domain policy audit missing');
    } else {
      const expectedPolicy = input.expected.expected_domain_policy;
      if (expectedPolicy.domain_profile && input.domain_policy_audit.domain_profile !== expectedPolicy.domain_profile) {
        errors.push('domain profile mismatch');
      }
      if (expectedPolicy.boundary_blocked != null && input.domain_policy_audit.boundary_blocked !== expectedPolicy.boundary_blocked) {
        errors.push('domain boundary mismatch');
      }
      if (expectedPolicy.boundary_reason && input.domain_policy_audit.boundary_reason !== expectedPolicy.boundary_reason) {
        errors.push('domain boundary reason mismatch');
      }
    }
  }
  if (input.expected.expected_rule_id && input.rule_id !== input.expected.expected_rule_id) {
    errors.push(`rule_id mismatch: expected=${input.expected.expected_rule_id} actual=${input.rule_id ?? 'none'}`);
  }
  if (input.expected.expected_await_contract && input.plan) {
    const expectedAwait = input.expected.expected_await_contract;
    if (expectedAwait.expects_reply != null && input.plan.await_contract_blueprint.expects_reply !== expectedAwait.expects_reply) {
      errors.push('await expects_reply mismatch');
    }
    if (expectedAwait.kind && input.plan.await_contract_blueprint.kind !== expectedAwait.kind) {
      errors.push('await kind mismatch');
    }
    if (expectedAwait.urgency != null && input.plan.await_contract_blueprint.urgency !== expectedAwait.urgency) {
      errors.push('await urgency mismatch');
    }
  }
  if (!input.plan) {
    return { ok: errors.length === 0, errors };
  }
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
  if (input.validation && !input.validation.ok && input.expected.expected_drop !== true) {
    errors.push(...input.validation.errors.map((error) => `validator:${error}`));
  }
  return { ok: errors.length === 0, errors };
}

export function validateTimeSyncExpectations(input: {
  before: RuntimeState;
  after_time_sync: RuntimeState;
  event: { now: string };
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (input.after_time_sync.temporal_context.last_state_settled_at !== input.event.now) {
    errors.push('time_sync:last_state_settled_at mismatch');
  }
  if (Date.parse(input.event.now) < Date.parse(input.before.temporal_context.last_state_settled_at ?? input.event.now)) {
    errors.push('time_sync:now moved backwards');
  }
  return { ok: errors.length === 0, errors };
}

export function validateS1PlannerExpectations(input: {
  event: GoldenEventFixture;
  plan: ReplyBehaviorPlan | null;
  rule_id?: string;
  expected: GoldenCaseExpected;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const s1 = input.event.s1_output;
  if (!s1.event_interpretation.timing_read) errors.push('s1:timing_read missing');
  if (!s1.event_interpretation.interaction_read) errors.push('s1:interaction_read missing');
  if (!(s1.event_interpretation.significance >= 0 && s1.event_interpretation.significance <= 1)) {
    errors.push('s1:significance out of range');
  }
  if (!input.plan) {
    if (input.expected.expected_drop !== true) errors.push('planner:plan missing unexpectedly');
    return { ok: errors.length === 0, errors };
  }
  if (!input.rule_id) errors.push('planner:rule_id missing');
  if (input.expected.expected_rule_id && input.rule_id !== input.expected.expected_rule_id) {
    errors.push('planner:rule_id mismatch');
  }
  if (
    Array.isArray(input.expected.structural_output?.allowed_act_types)
    && !input.expected.structural_output.allowed_act_types.includes(input.plan.speech_act_blueprint.act_type)
  ) {
    errors.push('planner:act_type mismatch');
  }
  return { ok: errors.length === 0, errors };
}

function buildDomainPolicy(input: {
  state: RuntimeState;
  event: GoldenEventFixture;
}): {
  policy: ResolvedDomainPolicy;
  audit: DomainPolicyAudit;
} {
  const base = resolveDomainPolicy({
    domain_profile: input.state.identity.domain_profile,
    creator_consent: input.event.creator_consent,
  });
  const policy = input.event.domain_policy_override
    ? mergeDeep(base as unknown as Record<string, any>, input.event.domain_policy_override) as unknown as ResolvedDomainPolicy
    : base;
  const audit = buildDomainPolicyAudit({
    policy,
    trigger: input.event.trigger,
  });
  return { policy, audit };
}

export function executeGoldenCase(id: GoldenCaseId): GoldenCaseExecution {
  const loaded = loadGoldenCaseFixtures(id);
  const before = inflateState(loaded.state);
  const afterTimeSync = runTimeSync(before, { now: loaded.event.now }).next_state;
  const domainPolicy = buildDomainPolicy({
    state: afterTimeSync,
    event: loaded.event,
  });

  if (loaded.event.trigger === 'proactive_authorized') {
    if (domainPolicy.audit.boundary_blocked) {
      return {
        before_state: before,
        after_time_sync: afterTimeSync,
        plan: null,
        s2_validation: null,
        dropped: true,
        hook_consumed_after_outcome: false,
        domain_policy_audit: domainPolicy.audit,
      };
    }
    const ruleId = resolveActRuleId({
      state: afterTimeSync,
      trigger: 'proactive_authorized',
      interpretation: loaded.event.s1_output,
      retelling_hook: loaded.event.retelling_hook ?? null,
    });
    const plan = planReplyBehavior({
      state: afterTimeSync,
      trigger: 'proactive_authorized',
      interpretation: loaded.event.s1_output,
      retelling_hook: loaded.event.retelling_hook ?? null,
      domain_policy: domainPolicy.policy,
    });
    const validation = validateS2Output(plan, loaded.event.candidate_output);
    const dropped = !validation.ok;
    return {
      before_state: before,
      after_time_sync: afterTimeSync,
      plan,
      s2_validation: validation,
      rule_id: ruleId,
      dropped,
      hook_consumed_after_outcome: plan.retelling_hook_consumed && !dropped,
      domain_policy_audit: domainPolicy.audit,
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
  const ruleId = resolveActRuleId({
    state: afterEvent,
    trigger: loaded.event.trigger,
    interpretation: loaded.event.s1_output,
    retelling_hook: loaded.event.retelling_hook ?? null,
  });

  const plan = planReplyBehavior({
    state: afterEvent,
    trigger: loaded.event.trigger,
    interpretation: loaded.event.s1_output,
    retelling_hook: loaded.event.retelling_hook ?? null,
    domain_policy: domainPolicy.policy,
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
    rule_id: ruleId,
    dropped: false,
    hook_consumed_after_outcome: plan.retelling_hook_consumed,
    domain_policy_audit: domainPolicy.audit,
  };
}
