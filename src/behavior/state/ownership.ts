import { isDeepStrictEqual } from 'node:util';
import type { AwaitContract, RuntimeState } from './types.js';

export type StateOwner =
  | 'bootstrap'
  | 'cadence_learner'
  | 'event_ingestion'
  | 'time_sync'
  | 'event_processor'
  | 'threshold_manager'
  | 'goal_manager'
  | 'await_contract_manager'
  | 'delivery_commit'
  | 'event_settlement';

const PROTECTED_FIELD_GETTERS = {
  'temporal_context.turn_count': (state: RuntimeState) => state.temporal_context.turn_count,
  'temporal_context.last_user_message_at': (state: RuntimeState) => state.temporal_context.last_user_message_at,
  'temporal_context.last_character_message_at': (state: RuntimeState) => state.temporal_context.last_character_message_at,
  'temporal_context.awaiting_reply_from': (state: RuntimeState) => state.temporal_context.awaiting_reply_from,
  'temporal_context.last_state_settled_at': (state: RuntimeState) => state.temporal_context.last_state_settled_at,
  'temporal_context.cadence_baseline_hours': (state: RuntimeState) => state.temporal_context.cadence_baseline_hours,
  await_contract: (state: RuntimeState) => state.await_contract,
  'goal_stack.turn_goals': (state: RuntimeState) => state.goal_stack.turn_goals,
  threshold_overrides: (state: RuntimeState) => state.threshold_overrides,
  'relationship_profile.familiarity_score': (state: RuntimeState) => state.relationship_profile.familiarity_score,
  'relationship_profile.trust_score': (state: RuntimeState) => state.relationship_profile.trust_score,
  'relationship_profile.attachment_score': (state: RuntimeState) => state.relationship_profile.attachment_score,
  'relationship_profile.safety_score': (state: RuntimeState) => state.relationship_profile.safety_score,
  'relationship_profile.initiative_habit': (state: RuntimeState) => state.relationship_profile.initiative_habit,
  'relationship_profile.rupture_load': (state: RuntimeState) => state.relationship_profile.rupture_load,
  'relationship_profile.power_dynamic': (state: RuntimeState) => state.relationship_profile.power_dynamic,
  'domain_extensions.creator_adult.intimacy_score': (state: RuntimeState) =>
    state.domain_extensions?.creator_adult?.intimacy_score,
  'domain_extensions.creator_adult.sexual_tension': (state: RuntimeState) =>
    state.domain_extensions?.creator_adult?.sexual_tension,
  'domain_extensions.creator_adult.intimate_openness': (state: RuntimeState) =>
    state.domain_extensions?.creator_adult?.intimate_openness,
  'domain_extensions.creator_adult.erotic_confidence': (state: RuntimeState) =>
    state.domain_extensions?.creator_adult?.erotic_confidence,
} as const;

export type ProtectedFieldPath = keyof typeof PROTECTED_FIELD_GETTERS;

function withBootstrap(...owners: StateOwner[]): readonly StateOwner[] {
  return ['bootstrap', ...owners];
}

export const PROTECTED_FIELD_OWNERS: Record<ProtectedFieldPath, readonly StateOwner[]> = {
  'temporal_context.turn_count': withBootstrap('event_ingestion'),
  'temporal_context.last_user_message_at': withBootstrap('event_ingestion'),
  'temporal_context.last_character_message_at': withBootstrap('delivery_commit'),
  'temporal_context.awaiting_reply_from': withBootstrap('await_contract_manager', 'delivery_commit'),
  'temporal_context.last_state_settled_at': withBootstrap('time_sync', 'event_settlement'),
  'temporal_context.cadence_baseline_hours': withBootstrap('cadence_learner'),
  await_contract: withBootstrap('await_contract_manager', 'delivery_commit'),
  'goal_stack.turn_goals': withBootstrap('goal_manager'),
  threshold_overrides: withBootstrap('threshold_manager'),
  'relationship_profile.familiarity_score': withBootstrap(),
  'relationship_profile.trust_score': withBootstrap('time_sync', 'event_processor'),
  'relationship_profile.attachment_score': withBootstrap(),
  'relationship_profile.safety_score': withBootstrap('time_sync', 'event_processor'),
  'relationship_profile.initiative_habit': withBootstrap('event_processor'),
  'relationship_profile.rupture_load': withBootstrap('time_sync', 'event_processor'),
  'relationship_profile.power_dynamic': withBootstrap(),
  'domain_extensions.creator_adult.intimacy_score': withBootstrap('event_processor'),
  'domain_extensions.creator_adult.sexual_tension': withBootstrap('event_processor', 'time_sync'),
  'domain_extensions.creator_adult.intimate_openness': withBootstrap('event_processor'),
  'domain_extensions.creator_adult.erotic_confidence': withBootstrap('event_processor'),
};

export interface ProtectedFieldChange {
  path: ProtectedFieldPath;
  before: unknown;
  after: unknown;
}

const PROTECTED_FIELD_PATHS = Object.keys(PROTECTED_FIELD_GETTERS) as ProtectedFieldPath[];

export function diffProtectedFields(
  before: RuntimeState,
  after: RuntimeState,
): ProtectedFieldChange[] {
  const changes: ProtectedFieldChange[] = [];
  for (const path of PROTECTED_FIELD_PATHS) {
    const beforeValue = PROTECTED_FIELD_GETTERS[path](before);
    const afterValue = PROTECTED_FIELD_GETTERS[path](after);
    if (!isDeepStrictEqual(beforeValue, afterValue)) {
      changes.push({
        path,
        before: beforeValue,
        after: afterValue,
      });
    }
  }
  return changes;
}

function expectedAwaitingReplyFrom(contract: AwaitContract): RuntimeState['temporal_context']['awaiting_reply_from'] {
  if (contract.status !== 'active') return 'none';
  return contract.target;
}

function toTimestamp(path: string, value: string | null): number {
  if (value === null) {
    throw new Error(`Invariant violation: ${path} cannot move to null`);
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`Invariant violation: ${path} must be a valid ISO timestamp`);
  }
  return timestamp;
}

function assertTimestampDoesNotMoveBackward(
  path: string,
  before: string | null,
  after: string | null,
): void {
  const afterTs = toTimestamp(path, after);
  if (before === null) return;
  const beforeTs = Date.parse(before);
  if (!Number.isFinite(beforeTs)) {
    throw new Error(`Invariant violation: ${path} previous value must be a valid ISO timestamp`);
  }
  if (afterTs < beforeTs) {
    throw new Error(`Invariant violation: ${path} must not move backward`);
  }
}

function assertRelationshipRanges(state: RuntimeState): void {
  const bounded: Array<[path: string, value: number, min: number, max: number]> = [
    ['relationship_profile.familiarity_score', state.relationship_profile.familiarity_score, 0, 100],
    ['relationship_profile.trust_score', state.relationship_profile.trust_score, 0, 100],
    ['relationship_profile.attachment_score', state.relationship_profile.attachment_score, 0, 100],
    ['relationship_profile.safety_score', state.relationship_profile.safety_score, 0, 100],
    ['relationship_profile.initiative_habit', state.relationship_profile.initiative_habit, 0, 100],
    ['relationship_profile.rupture_load', state.relationship_profile.rupture_load, 0, 100],
    ['relationship_profile.power_dynamic', state.relationship_profile.power_dynamic, -100, 100],
  ];

  for (const [path, value, min, max] of bounded) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`Invariant violation: ${path} out of range (${value})`);
    }
  }
}

export function assertEmotionStateRanges(state: RuntimeState): void {
  const bounded: Array<[path: string, value: number, min: number, max: number]> = [
    ['current_emotion_state.valence', state.current_emotion_state.valence, -100, 100],
    ['current_emotion_state.arousal', state.current_emotion_state.arousal, 0, 100],
    ['temporal_context.interaction_momentum', state.temporal_context.interaction_momentum, 0, 100],
  ];

  for (const [path, value, min, max] of bounded) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`Invariant violation: ${path} out of range (${value})`);
    }
  }

  for (const [tag, value] of Object.entries(state.current_emotion_state.sparse_tags)) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`Invariant violation: current_emotion_state.sparse_tags.${tag} out of range (${value})`);
    }
  }
}

function assertAdultDomainRanges(state: RuntimeState): void {
  if (state.identity.domain_profile !== 'creator_adult') {
    if (state.domain_extensions?.creator_adult !== undefined) {
      throw new Error(
        `Invariant violation: domain_extensions.creator_adult requires identity.domain_profile to be creator_adult`,
      );
    }
    return;
  }

  const adult = state.domain_extensions?.creator_adult;
  if (!adult) {
    return;
  }

  const bounded: Array<[path: string, value: number]> = [
    ['domain_extensions.creator_adult.intimacy_score', adult.intimacy_score],
    ['domain_extensions.creator_adult.sexual_tension', adult.sexual_tension],
    ['domain_extensions.creator_adult.intimate_openness', adult.intimate_openness],
    ['domain_extensions.creator_adult.erotic_confidence', adult.erotic_confidence],
  ];

  for (const [path, value] of bounded) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`Invariant violation: ${path} out of range (${value})`);
    }
  }

  for (const [role, value] of Object.entries(adult.role_preference ?? {})) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(
        `Invariant violation: domain_extensions.creator_adult.role_preference.${role} out of range (${value})`,
      );
    }
  }
}

export function assertOwnership(
  before: RuntimeState,
  after: RuntimeState,
  owner: StateOwner,
): void {
  const violations = diffProtectedFields(before, after)
    .filter((change) => !PROTECTED_FIELD_OWNERS[change.path].includes(owner))
    .map((change) => change.path);

  if (violations.length > 0) {
    throw new Error(`State ownership violation for ${owner}: ${violations.join(', ')}`);
  }
}

export function assertInvariants(
  before: RuntimeState,
  after: RuntimeState,
  owner: StateOwner,
): void {
  const turnDelta = after.temporal_context.turn_count - before.temporal_context.turn_count;
  const lastUserChanged = before.temporal_context.last_user_message_at !== after.temporal_context.last_user_message_at;
  const lastCharacterChanged = before.temporal_context.last_character_message_at !== after.temporal_context.last_character_message_at;
  const lastSettledChanged = before.temporal_context.last_state_settled_at !== after.temporal_context.last_state_settled_at;
  const awaitContractChanged = !isDeepStrictEqual(before.await_contract, after.await_contract);
  const awaitingReplyChanged = before.temporal_context.awaiting_reply_from !== after.temporal_context.awaiting_reply_from;

  if (owner === 'event_ingestion') {
    if (turnDelta !== 0 && turnDelta !== 1) {
      throw new Error(`Invariant violation: temporal_context.turn_count may only stay the same or increase by 1 (got ${turnDelta})`);
    }
    if (turnDelta === 1 && !lastUserChanged) {
      throw new Error('Invariant violation: temporal_context.last_user_message_at must advance when temporal_context.turn_count increments');
    }
    if (lastUserChanged && turnDelta !== 1) {
      throw new Error('Invariant violation: temporal_context.turn_count must increment when temporal_context.last_user_message_at advances');
    }
    if (lastUserChanged) {
      assertTimestampDoesNotMoveBackward(
        'temporal_context.last_user_message_at',
        before.temporal_context.last_user_message_at,
        after.temporal_context.last_user_message_at,
      );
    }
  } else {
    if (turnDelta !== 0) {
      throw new Error(`Invariant violation: temporal_context.turn_count may not change for ${owner}`);
    }
    if (lastUserChanged) {
      throw new Error(`Invariant violation: temporal_context.last_user_message_at may not change for ${owner}`);
    }
  }

  if (lastCharacterChanged) {
    if (owner !== 'delivery_commit') {
      throw new Error(`Invariant violation: temporal_context.last_character_message_at may only change during delivery_commit`);
    }
    assertTimestampDoesNotMoveBackward(
      'temporal_context.last_character_message_at',
      before.temporal_context.last_character_message_at,
      after.temporal_context.last_character_message_at,
    );
  }

  if (lastSettledChanged) {
    if (owner !== 'time_sync' && owner !== 'event_settlement' && owner !== 'bootstrap') {
      throw new Error('Invariant violation: temporal_context.last_state_settled_at may only change in time_sync or event_settlement');
    }
    assertTimestampDoesNotMoveBackward(
      'temporal_context.last_state_settled_at',
      before.temporal_context.last_state_settled_at,
      after.temporal_context.last_state_settled_at,
    );
  }

  if (
    !Number.isFinite(after.temporal_context.cadence_baseline_hours)
    || after.temporal_context.cadence_baseline_hours < 0
  ) {
    throw new Error('Invariant violation: temporal_context.cadence_baseline_hours must be finite and >= 0');
  }

  if (Object.values(after.threshold_overrides).some((value) => !Number.isFinite(value) || value < -30 || value > 30)) {
    throw new Error('Invariant violation: threshold_overrides values must stay within -30..30');
  }

  if (awaitContractChanged || awaitingReplyChanged) {
    const expectedAwaitingReply = expectedAwaitingReplyFrom(after.await_contract);
    if (after.temporal_context.awaiting_reply_from !== expectedAwaitingReply) {
      throw new Error(
        `Invariant violation: await_contract and temporal_context.awaiting_reply_from diverged (${after.temporal_context.awaiting_reply_from} vs ${expectedAwaitingReply})`,
      );
    }
  }

  if (before.relationship_profile.familiarity_score !== after.relationship_profile.familiarity_score) {
    throw new Error('Invariant violation: relationship_profile.familiarity_score is read-only on the current limited path');
  }
  if (before.relationship_profile.attachment_score !== after.relationship_profile.attachment_score) {
    throw new Error('Invariant violation: relationship_profile.attachment_score is read-only on the current limited path');
  }
  if (before.relationship_profile.power_dynamic !== after.relationship_profile.power_dynamic) {
    throw new Error('Invariant violation: relationship_profile.power_dynamic is read-only on the current limited path');
  }

  assertRelationshipRanges(after);
  assertEmotionStateRanges(after);
  assertAdultDomainRanges(after);
}
