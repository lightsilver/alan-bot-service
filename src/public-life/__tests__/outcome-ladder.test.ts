import { describe, expect, it } from 'vitest';
import { decideOutcomeLadder } from '../outcome-ladder.js';

describe('decideOutcomeLadder', () => {
  it('keeps a low-salience private outing at ambient return', () => {
    const decision = decideOutcomeLadder({
      dispatch_type: 'private_outing',
      placement_count: 0,
      selected_hub: null,
      significance_score: 0.24,
      encounter_type: 'ambient_observation',
    });

    expect(decision).toEqual({
      outcome_level: 'ambient_return',
      primary_outcome_eligible: false,
      encounter_type: 'ambient_observation',
      reasoning: {
        dispatch_type: 'private_outing',
        selected_hub: null,
        placement_count: 0,
        significance_band: 'low',
        dominant_signal: 'private_ambient',
      },
    });
  });

  it('promotes a placed public dispatch into social echo return', () => {
    const decision = decideOutcomeLadder({
      dispatch_type: 'public_dispatch',
      placement_count: 2,
      selected_hub: 'the_midnight_convenience_store',
      significance_score: 0.56,
      encounter_type: 'social_echo',
    });

    expect(decision).toEqual({
      outcome_level: 'social_echo_return',
      primary_outcome_eligible: true,
      encounter_type: 'social_echo',
      reasoning: {
        dispatch_type: 'public_dispatch',
        selected_hub: 'the_midnight_convenience_store',
        placement_count: 2,
        significance_band: 'medium',
        dominant_signal: 'plaza_presence',
      },
    });
  });

  it('only elevates a direct encounter to primary when the significance clears the high band', () => {
    const lowDecision = decideOutcomeLadder({
      dispatch_type: 'public_dispatch',
      placement_count: 1,
      selected_hub: 'tea_party_above_the_clouds',
      significance_score: 0.63,
      encounter_type: 'direct_encounter',
    });
    const highDecision = decideOutcomeLadder({
      dispatch_type: 'public_dispatch',
      placement_count: 1,
      selected_hub: 'tea_party_above_the_clouds',
      significance_score: 0.82,
      encounter_type: 'direct_encounter',
    });

    expect(lowDecision.outcome_level).toBe('social_echo_return');
    expect(highDecision.outcome_level).toBe('primary_encounter_return');
    expect(highDecision.primary_outcome_eligible).toBe(true);
    expect(highDecision.reasoning.significance_band).toBe('high');
    expect(highDecision.reasoning.dominant_signal).toBe('direct_encounter');
  });
});
