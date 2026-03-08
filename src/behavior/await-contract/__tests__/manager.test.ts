import { describe, expect, it } from 'vitest';
import {
  activateAwaitContract,
  activateAwaitContractInState,
  expireAwaitContract,
  expireAwaitContractInState,
  materializeAwaitContract,
  resolveAwaitContract,
  resolveAwaitContractInState,
  toAwaitingReplyFrom,
} from '../manager.js';
import type { RuntimeState } from '../../state/types.js';

function makeState(): RuntimeState {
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
      last_character_message_at: '2026-03-07T10:05:00.000Z',
      last_state_settled_at: '2026-03-07T10:05:00.000Z',
      awaiting_reply_from: 'none',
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
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

describe('await contract manager', () => {
  it('materializes a planner blueprint into a staged await contract', () => {
    const staged = materializeAwaitContract(
      {
        expects_reply: true,
        kind: 'emotional_bid',
        urgency: 4,
        response_weight: 0.8,
      },
      {
        created_at: '2026-03-07T10:00:00.000Z',
        cadence_baseline_hours: 6,
        sleep_pause_enabled: true,
        target: 'user',
      },
    );

    expect(staged.status).toBe('staged');
    if (staged.status !== 'staged') throw new Error('expected staged contract');
    expect(staged.kind).toBe('emotional_bid');
    expect(staged.temporal_bounds.soft_expires_at).toBeTruthy();
    expect(staged.temporal_bounds.hard_expires_at).toBeTruthy();
    expect(staged.breach_penalty.rupture_weight).toBe('high');
  });

  it('treats urgency 0 as no harmful waiting contract', () => {
    const staged = materializeAwaitContract(
      {
        expects_reply: true,
        kind: 'low_pressure_checkin',
        urgency: 0,
        response_weight: 0.2,
      },
      {
        created_at: '2026-03-07T10:00:00.000Z',
        cadence_baseline_hours: 6,
        sleep_pause_enabled: true,
        target: 'user',
      },
    );

    expect(staged.status).toBe('none');
    expect(toAwaitingReplyFrom(staged)).toBe('none');
  });

  it('activates only after delivery commit and supports resolve/expire transitions', () => {
    const staged = materializeAwaitContract(
      {
        expects_reply: true,
        kind: 'conflict_resolution',
        urgency: 5,
        response_weight: 0.9,
      },
      {
        created_at: '2026-03-07T10:00:00.000Z',
        cadence_baseline_hours: 2,
        sleep_pause_enabled: false,
        target: 'user',
      },
    );

    expect(staged.status).toBe('staged');
    if (staged.status !== 'staged') throw new Error('expected staged contract');

    const active = activateAwaitContract(staged);
    expect(active.status).toBe('active');
    expect(toAwaitingReplyFrom(active)).toBe('user');

    const resolved = resolveAwaitContract(active);
    expect(resolved.status).toBe('resolved');
    expect(toAwaitingReplyFrom(resolved)).toBe('none');

    const expired = expireAwaitContract(active);
    expect(expired.status).toBe('expired');
    expect(toAwaitingReplyFrom(expired)).toBe('none');
  });

  it('only allows one-way legal transitions from active state', () => {
    const active = activateAwaitContract(materializeAwaitContract(
      {
        expects_reply: true,
        kind: 'conflict_resolution',
        urgency: 5,
        response_weight: 0.9,
      },
      {
        created_at: '2026-03-07T10:00:00.000Z',
        cadence_baseline_hours: 2,
        sleep_pause_enabled: false,
        target: 'user',
      },
    ));

    if (active.status !== 'active') throw new Error('expected active contract');

    const resolved = resolveAwaitContract(active);
    const expired = expireAwaitContract(active);

    expect(expireAwaitContract(resolved)).toEqual(resolved);
    expect(resolveAwaitContract(expired)).toEqual(expired);
  });

  it('keeps await mirror consistent when lifecycle changes are applied to runtime state', () => {
    const staged = materializeAwaitContract(
      {
        expects_reply: true,
        kind: 'emotional_bid',
        urgency: 4,
        response_weight: 0.8,
      },
      {
        created_at: '2026-03-07T10:00:00.000Z',
        cadence_baseline_hours: 6,
        sleep_pause_enabled: true,
        target: 'user',
      },
    );

    const activeState = activateAwaitContractInState(makeState(), staged);
    expect(activeState.await_contract.status).toBe('active');
    expect(activeState.temporal_context.awaiting_reply_from).toBe('user');

    const resolved = resolveAwaitContractInState(activeState).next_state;
    expect(resolved.await_contract.status).toBe('resolved');
    expect(resolved.temporal_context.awaiting_reply_from).toBe('none');

    const expired = expireAwaitContractInState(activeState).next_state;
    expect(expired.await_contract.status).toBe('expired');
    expect(expired.temporal_context.awaiting_reply_from).toBe('none');
  });
});
