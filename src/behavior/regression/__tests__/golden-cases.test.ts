import { describe, expect, it } from 'vitest';
import {
  GOLDEN_CASE_IDS,
  executeGoldenCase,
  getGoldenCaseDefinition,
  loadGoldenCaseFixtures,
  validateExpectedDirections,
  validateStructuralOutputExpectations,
} from '../cases.js';

describe('golden regression harness', () => {
  it('registers the 4 golden cases', () => {
    expect(GOLDEN_CASE_IDS).toEqual([
      'BR-001',
      'BR-002',
      'BR-003',
      'BR-004',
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

    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
    });

    expect(run.plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes delayed dismissive reply through the deterministic core chain', () => {
    const loaded = loadGoldenCaseFixtures('BR-002');
    const run = executeGoldenCase('BR-002');

    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
    });

    expect(run.plan.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });

  it('executes safe proactive growth without rewriting personality', () => {
    const loaded = loadGoldenCaseFixtures('BR-003');
    const run = executeGoldenCase('BR-003');

    const directions = validateExpectedDirections(run.before_state, run.after_time_sync, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
    });

    expect(run.plan.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(structural.ok).toBe(true);
    expect(directions.ok).toBe(true);
  });

  it('executes event storm as one coherent merged turn', () => {
    const loaded = loadGoldenCaseFixtures('BR-004');
    const run = executeGoldenCase('BR-004');

    const directions = validateExpectedDirections(run.after_time_sync, run.after_event!, loaded.expected);
    const structural = validateStructuralOutputExpectations({
      expected: loaded.expected,
      plan: run.plan,
      validation: run.s2_validation,
      merged_turn: run.merged_turn,
    });

    expect(run.merged_turn?.fragments).toHaveLength(3);
    expect(run.merged_turn?.first_arrival_at).toBe('2026-03-07T15:00:00.000Z');
    expect(directions.ok).toBe(true);
    expect(structural.ok).toBe(true);
  });
});
