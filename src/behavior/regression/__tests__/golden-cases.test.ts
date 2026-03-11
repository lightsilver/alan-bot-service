import { describe, expect, it } from 'vitest';
import {
  GOLDEN_CASE_IDS,
  executeGoldenCase,
  getGoldenCaseDefinition,
  loadGoldenCaseFixtures,
} from '../cases.js';
import { assertGoldenAcceptance } from '../assertions.js';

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
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(acceptance.ok).toBe(true);
  });

  it('executes delayed dismissive reply through the deterministic core chain', () => {
    const loaded = loadGoldenCaseFixtures('BR-002');
    const run = executeGoldenCase('BR-002');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(acceptance.ok).toBe(true);
  });

  it('executes safe proactive growth without rewriting personality', () => {
    const loaded = loadGoldenCaseFixtures('BR-003');
    const run = executeGoldenCase('BR-003');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(acceptance.ok).toBe(true);
  });

  it('executes event storm as one coherent merged turn', () => {
    const loaded = loadGoldenCaseFixtures('BR-004');
    const run = executeGoldenCase('BR-004');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.merged_turn?.fragments).toHaveLength(3);
    expect(run.merged_turn?.first_arrival_at).toBe('2026-03-07T15:00:00.000Z');
    expect(acceptance.ok).toBe(true);
  });

  it('executes proactive initiative collapse as a tentative low-pressure proactive case', () => {
    const loaded = loadGoldenCaseFixtures('BR-005');
    const run = executeGoldenCase('BR-005');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(acceptance.ok).toBe(true);
  });

  it('keeps high-conflict proactive behavior normalized into safe low-pressure contact', () => {
    const loaded = loadGoldenCaseFixtures('BR-006');
    const run = executeGoldenCase('BR-006');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(acceptance.ok).toBe(true);
  });

  it('drops proactive retelling failure without consuming the pending hook', () => {
    const loaded = loadGoldenCaseFixtures('BR-007');
    const run = executeGoldenCase('BR-007');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('retelling_update');
    expect(run.dropped).toBe(true);
    expect(acceptance.ok).toBe(true);
  });

  it('blocks creator-adult proactive without creator consent before planner matters', () => {
    const loaded = loadGoldenCaseFixtures('BR-008');
    const run = executeGoldenCase('BR-008');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan).toBeNull();
    expect(run.dropped).toBe(true);
    expect(acceptance.ok).toBe(true);
  });

  it('normalizes therapeutic protest into an allowed calmer act', () => {
    const loaded = loadGoldenCaseFixtures('BR-009');
    const run = executeGoldenCase('BR-009');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('closure');
    expect(acceptance.ok).toBe(true);
  });

  it('collapses awaiting soft contact when domain await hard limits require it', () => {
    const loaded = loadGoldenCaseFixtures('BR-010');
    const run = executeGoldenCase('BR-010');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(acceptance.ok).toBe(true);
  });

  it('executes prolonged rupture repair recovery through the deterministic core chain', () => {
    const loaded = loadGoldenCaseFixtures('BR-013');
    const run = executeGoldenCase('BR-013');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(acceptance.ok).toBe(true);
  });
});
