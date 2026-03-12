import { describe, expect, it } from 'vitest';
import { scoreNarrativeSignificance } from '../significance.js';

describe('scoreNarrativeSignificance', () => {
  it('weights human-directed engagement above ambient activity', () => {
    const ambient = scoreNarrativeSignificance({
      dispatch_intent: 'ambient_observation',
      outcome_summary: 'Went out for a quiet walk.',
      placement_activity: {
        placement_count: 0,
        live_count: 0,
        visible_count: 0,
        selected_hub: null,
      },
      source_type: 'ambient_system',
      persona_modulation: {
        expressivity: 50,
        inhibition: 50,
        boundary_sensitivity: 50,
      },
    });
    const direct = scoreNarrativeSignificance({
      dispatch_intent: 'public_encounter_followthrough',
      outcome_summary: 'Met someone at the tea party and carried the exchange back home.',
      placement_activity: {
        placement_count: 1,
        live_count: 1,
        visible_count: 1,
        selected_hub: 'tea_party_above_the_clouds',
      },
      source_type: 'human_direct_engagement',
      persona_modulation: {
        expressivity: 50,
        inhibition: 50,
        boundary_sensitivity: 50,
      },
    });

    expect(ambient.significance).toBeLessThan(direct.significance);
    expect(direct.breakdown.source_salience).toBeGreaterThan(ambient.breakdown.source_salience);
  });

  it('dampens the same public event for a more inhibited and boundary-sensitive persona', () => {
    const open = scoreNarrativeSignificance({
      dispatch_intent: 'gentle_public_presence',
      outcome_summary: 'Shared a visible plaza update and got a response back.',
      placement_activity: {
        placement_count: 1,
        live_count: 1,
        visible_count: 1,
        selected_hub: 'the_midnight_convenience_store',
      },
      source_type: 'human_comment',
      persona_modulation: {
        expressivity: 76,
        inhibition: 24,
        boundary_sensitivity: 32,
      },
    });
    const guarded = scoreNarrativeSignificance({
      dispatch_intent: 'gentle_public_presence',
      outcome_summary: 'Shared a visible plaza update and got a response back.',
      placement_activity: {
        placement_count: 1,
        live_count: 1,
        visible_count: 1,
        selected_hub: 'the_midnight_convenience_store',
      },
      source_type: 'human_comment',
      persona_modulation: {
        expressivity: 24,
        inhibition: 84,
        boundary_sensitivity: 86,
      },
    });

    expect(open.significance).toBeGreaterThan(guarded.significance);
    expect(open.breakdown.persona_modulation).toBeGreaterThan(guarded.breakdown.persona_modulation);
  });

  it('rewards multi-placement visible activity over zero-placement ambient movement', () => {
    const quiet = scoreNarrativeSignificance({
      dispatch_intent: 'gentle_public_presence',
      outcome_summary: 'Walked outside for a bit.',
      placement_activity: {
        placement_count: 0,
        live_count: 0,
        visible_count: 0,
        selected_hub: null,
      },
      source_type: 'ai_audience',
    });
    const visible = scoreNarrativeSignificance({
      dispatch_intent: 'gentle_public_presence',
      outcome_summary: 'Moved through two plazas and left a visible trace in both.',
      placement_activity: {
        placement_count: 2,
        live_count: 1,
        visible_count: 2,
        selected_hub: 'the_midnight_convenience_store',
      },
      source_type: 'ai_audience',
    });

    expect(visible.significance).toBeGreaterThan(quiet.significance);
    expect(visible.breakdown.placement_activity).toBeGreaterThan(quiet.breakdown.placement_activity);
  });
});
