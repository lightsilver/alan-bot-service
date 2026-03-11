import { describe, expect, it } from 'vitest';
import {
  GOLDEN_CASE_IDS,
  executeGoldenCase,
  getGoldenCaseDefinition,
  loadGoldenCaseFixtures,
  validateExpectedDirections,
  validateS1PlannerExpectations,
  validateStructuralOutputExpectations,
  validateTimeSyncExpectations,
} from '../cases.js';

describe('golden regression harness', () => {
  it('registers the current golden cases', () => {
    expect(GOLDEN_CASE_IDS).toEqual([
      'BR-001',
      'BR-002',
      'BR-003',
      'BR-004',
      'BR-005',
      'BR-006',
      'BR-007',
      'BR-008',
      'BR-009',
      'BR-010',
      'BR-013',
    ]);
  });

  it('loads fixture triples for every registered golden case', () => {
    for (const caseId of GOLDEN_CASE_IDS) {
      const definition = getGoldenCaseDefinition(caseId);
      const loaded = loadGoldenCaseFixtures(caseId);

      expect(definition.id).toBe(caseId);
      expect(loaded.state).toBeTruthy();
      expect(loaded.event).toBeTruthy();
      expect(loaded.expected).toBeTruthy();
    }
  });

  it('executes delayed repair through time sync, event processing, planner, and validator', () => {
    const loaded = loadGoldenCaseFixtures('BR-001');
    const run = executeGoldenCase('BR-001');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes delayed dismissive reply through the deterministic core chain', () => {
    const loaded = loadGoldenCaseFixtures('BR-002');
    const run = executeGoldenCase('BR-002');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes safe proactive growth without rewriting personality', () => {
    const loaded = loadGoldenCaseFixtures('BR-003');
    const run = executeGoldenCase('BR-003');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.before_state, run.after_time_sync, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(structural.ok).toBe(true);
    expect(directions.ok).toBe(true);
  });

  it('executes event storm as one coherent merged turn', () => {
    const loaded = loadGoldenCaseFixtures('BR-004');
    const run = executeGoldenCase('BR-004');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.merged_turn?.fragments).toHaveLength(3);
    expect(run.merged_turn?.first_arrival_at).toBe('2026-03-07T15:00:00.000Z');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes proactive initiative collapse as a tentative low-pressure proactive case', () => {
    const loaded = loadGoldenCaseFixtures('BR-005');
    const run = executeGoldenCase('BR-005');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.before_state, run.after_time_sync, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('keeps high-conflict proactive behavior normalized into safe low-pressure contact', () => {
    const loaded = loadGoldenCaseFixtures('BR-006');
    const run = executeGoldenCase('BR-006');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.before_state, run.after_time_sync, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('drops proactive retelling failure without consuming the pending hook', () => {
    const loaded = loadGoldenCaseFixtures('BR-007');
    const run = executeGoldenCase('BR-007');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(run.dropped).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('blocks creator-adult proactive without creator consent before planner matters', () => {
    const loaded = loadGoldenCaseFixtures('BR-008');
    const run = executeGoldenCase('BR-008');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan).toBeNull();
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(run.dropped).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('normalizes therapeutic protest into an allowed calmer act', () => {
    const loaded = loadGoldenCaseFixtures('BR-009');
    const run = executeGoldenCase('BR-009');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('closure');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('collapses awaiting soft contact when domain await hard limits require it', () => {
    const loaded = loadGoldenCaseFixtures('BR-010');
    const run = executeGoldenCase('BR-010');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes prolonged rupture repair recovery through the deterministic core chain', () => {
    const loaded = loadGoldenCaseFixtures('BR-013');
    const run = executeGoldenCase('BR-013');

    const timeSync = validateTimeSyncExpectations({
      before: run.before_state,
      after_time_sync: run.after_time_sync,
      event: loaded.event,
    });
    const s1Planner = validateS1PlannerExpectations({
      event: loaded.event,
      plan: run.plan,
      rule_id: run.rule_id,
      expected: loaded.expected,
    });
    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
      rule_id: run.rule_id,
      dropped: run.dropped,
      hook_consumed_after_outcome: run.hook_consumed_after_outcome,
      domain_policy_audit: run.domain_policy_audit,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(timeSync.ok).toBe(true);
    expect(s1Planner.ok).toBe(true);
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });
});
