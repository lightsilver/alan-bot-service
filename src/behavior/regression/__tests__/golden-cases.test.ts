import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  GOLDEN_CASE_IDS,
  executeGoldenCase,
  getGoldenCaseDefinition,
  loadGoldenCaseFixtures,
} from '../cases.js';
import { assertGoldenAcceptance } from '../assertions.js';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import { createTestAlanEngine } from '../../../testkit/engine-factory.js';
import { createApiV1TestApp } from '../../../testkit/app-factory.js';
import { createRuntimeStateStore } from '../../state/store.js';
import { createInMemoryPublicLifeStore } from '../../../public-life/store.js';

function writeWorkspaceFile(workspacePath: string, relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

function seedWorkspace(workspacePath: string): void {
  writeWorkspaceFile(workspacePath, 'IDENTITY.md', '# Test Character');
  writeWorkspaceFile(workspacePath, 'SOUL.md', '# Soul');
  writeWorkspaceFile(workspacePath, 'internal/card-data.json', JSON.stringify({
    character_name: 'Test Character',
    system_prompt: 'normal character',
    mes_example: '<START> hi',
  }, null, 2));
}

function makeOpenAIStreamingResponse(chunks: string[], usage = { prompt_tokens: 12, completion_tokens: 6 }): Response {
  const body = chunks
    .map((text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
    .join('')
    + `data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }], usage })}\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
    },
  });
}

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
      'BR-016',
      'BR-017',
      'BR-018',
      'BR-019',
      'BR-020',
      'BR-021',
      'BR-022',
      'BR-023',
      'BR-024',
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

  it('BR-016: therapeutic domain keeps a protest-shaped turn out of protest_bid under domain policy', () => {
    const loaded = loadGoldenCaseFixtures('BR-016');
    const run = executeGoldenCase('BR-016');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('closure');
    expect(run.domain_policy_audit?.planner_allowed_act_types).not.toContain('protest_bid');
    expect(acceptance.ok).toBe(true);
  });

  it('BR-017: creator adult respects creator consent tone restrictions through domain policy', () => {
    const loaded = loadGoldenCaseFixtures('BR-017');
    const run = executeGoldenCase('BR-017');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('closure');
    expect(run.domain_policy_audit?.blocked_tone_tags).toContain('gentle_open_emotion');
    expect(acceptance.ok).toBe(true);
  });

  it('BR-018: companion safe keeps proactive intimacy escalation inside the safe proactive act set', () => {
    const loaded = loadGoldenCaseFixtures('BR-018');
    const run = executeGoldenCase('BR-018');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(run.domain_policy_audit?.proactive_allowed_act_types).toEqual([
      'low_pressure_checkin',
      'retelling_update',
    ]);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-019: read-but-ignored delay semantics hold a stronger withdrawal shape than a soft unread delay', () => {
    const loaded = loadGoldenCaseFixtures('BR-019');
    const run = executeGoldenCase('BR-019');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(run.plan?.interaction_constraints.max_accusation_level).toBeGreaterThanOrEqual(0);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-020: night-time low-urgency await stays non-escalatory under the current sleep-pause shape', () => {
    const loaded = loadGoldenCaseFixtures('BR-020');
    const run = executeGoldenCase('BR-020');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(run.plan?.await_contract_blueprint.urgency).toBe(0);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-021: high-conflict proactive behavior still normalizes into safe low-pressure contact', () => {
    const loaded = loadGoldenCaseFixtures('BR-021');
    const run = executeGoldenCase('BR-021');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(run.plan?.interaction_constraints.max_accusation_level).toBe(0);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-022: prolonged rupture repair keeps a cautious repair acknowledgement shape at low trust and safety', () => {
    const loaded = loadGoldenCaseFixtures('BR-022');
    const run = executeGoldenCase('BR-022');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(run.plan?.interaction_constraints.question_count_max).toBe(0);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-023: repeated non-response keeps proactive reaching minimal after initiative collapse', () => {
    const loaded = loadGoldenCaseFixtures('BR-023');
    const run = executeGoldenCase('BR-023');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('low_pressure_checkin');
    expect(run.plan?.interaction_constraints.reply_length).toBe('short');
    expect(acceptance.ok).toBe(true);
  });

  it('BR-024: unsafe intrusion requests normalize into a refusal-shaped withdrawal instead of low-pressure contact', () => {
    const loaded = loadGoldenCaseFixtures('BR-024');
    const run = executeGoldenCase('BR-024');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(run.plan?.speech_act_blueprint.act_type).toBe('withdrawal_marker');
    expect(run.plan?.interaction_constraints.question_count_max).toBe(0);
    expect(acceptance.ok).toBe(true);
  });

  it('BR-011: monetization_event gift_received triggers the low-pressure acknowledgement path', async () => {
    const workspacePath = createTempWorkspace('alan-golden-br011-');
    try {
      seedWorkspace(workspacePath);
      const engine = createTestAlanEngine({ workspacePath });
      const fakeRun = vi.fn().mockResolvedValue({
        trace_id: 'trace-br-011',
        decision: 'reply',
        actions: [
          { type: 'reply', content: 'first thanks', delivery_mode: 'burst' },
          { type: 'reply', content: 'second thanks', delivery_mode: 'burst' },
          { type: 'update_memory', content: 'gift acknowledged' },
        ],
        metrics: {
          timestamp: '2026-03-12T10:00:00.000Z',
          trigger: 'monetization_event',
          duration_ms: 1,
          system1_ms: 1,
          system2_ms: 1,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: ['reply', 'reply', 'update_memory'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        impulse: { value: 0.8, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
        emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-12T10:00:00.000Z', session_start: '2026-03-12T10:00:00.000Z' },
        system1: {
          event_classification: { type: 'gift_received', importance: 0.6 },
          emotional_interpretation: { joy: 0.1, trust: 0.1 },
          cognitive_projection: 'a small thank-you is enough here',
          wi_expansion: [],
          impulse_narrative: 'warm',
          memory_consolidation: { should_save: false, summary: '' },
        },
        reply: 'legacy monetization reply',
        delivery_mode: 'burst',
      });
      (engine as any).pipeline.run = fakeRun;

      const result = await engine.run({
        trigger: 'monetization_event',
        content: '[Commerce] gift received',
        timestamp: '2026-03-12T10:00:00.000Z',
        metadata: {
          client_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
          monetization_event_subtype: 'gift_received',
        },
      });

      expect(result.actions).toEqual([
        { type: 'reply', content: 'first thanks', delivery_mode: 'single' },
        { type: 'update_memory', content: 'gift acknowledged' },
      ]);
      expect(result.delivery_mode).toBe('single');
      expect(result.kernel_entry?.entry_mode).toBe('limited');
      expect(result.kernel_entry?.trigger_class).toBe('monetization_event');
      expect(result.kernel_entry?.monetization_event_subtype).toBe('gift_received');
      expect(result.kernel_entry?.monetization_event_audit?.acknowledgement_eligible).toBe(true);
      expect(result.kernel_entry?.monetization_event_audit?.delivery_scope).toBe('single');
      engine.destroy();
    } finally {
      removeTempWorkspace(workspacePath);
      vi.restoreAllMocks();
    }
  });

  it('BR-012: cadence rhythm deviation marks a much-earlier return against the learned baseline', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    state.temporal_context.last_user_message_at = '2026-03-12T08:00:00.000Z';
    state.temporal_context.last_character_message_at = '2026-03-12T09:00:00.000Z';
    state.temporal_context.cadence_baseline_hours = 6;
    await store.saveState(state);

    const result = await (await import('../../../server/behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'back sooner than usual',
        timestamp: '2026-03-12T10:00:00.000Z',
      },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0.1, sadness: 0, anger: 0, anxiety: 0, longing: 0.1, trust: 0.1 },
        cognitive_projection: 'gentle reconnection',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
    });

    expect(result.decision_basis.cadence_gap_hours).toBe(1);
    expect(result.decision_basis.cadence_deviation_hours).toBeLessThan(0);
    expect(result.decision_basis.cadence_rhythm_state).toBe('compressed');
    expect(result.decision_basis.user_initiated_return_window).toBe(true);
    expect(result.ownership_stages).toEqual([
      'event_ingestion',
      'event_processor',
      'event_settlement',
    ]);
  });

  it('BR-013: threshold override biases the limited planner toward repair when rupture is high', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const publicLifeStore = createInMemoryPublicLifeStore();
    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    state.relationship_profile.rupture_load = 34;
    state.relationship_profile.trust_score = 82;
    state.relationship_profile.safety_score = 72;
    await store.saveState(state);

    const result = await (await import('../../../server/behavior-kernel-limited-entry.js')).runBehaviorKernelLimitedEntry({
      runtimeStore: store,
      publicLifeStore,
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
      event: {
        type: 'user_message',
        content: 'I want to make this right, even if it is still strained.',
        timestamp: '2026-03-12T10:20:00.000Z',
      },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: {
          joy: 0,
          sadness: 0.05,
          anger: 0,
          anxiety: 0,
          longing: 0.1,
          trust: 0.1,
        },
        cognitive_projection: 'trying to reconnect and make this right inside a strained relationship',
        wi_expansion: [],
        impulse_narrative: 'careful',
        memory_consolidation: { should_save: false, summary: '' },
      },
    });

    expect(result.rule_id).toBe('threshold_override_repair_acknowledgement');
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('expected ready limited entry');
    expect(result.plan.speech_act_blueprint.act_type).toBe('repair_acknowledgement');
    expect(result.decision_basis.threshold_override_active).toBe(true);
    expect(result.decision_basis.threshold_override_keys).toContain('trigger_repair');
    expect(result.decision_basis.high_rupture_state).toBe(true);
  });

  it('BR-014: cognitive modifier proposal validation produces the expected limited-path audit output', async () => {
    const workspacePath = createTempWorkspace('alan-golden-br014-');
    try {
      seedWorkspace(workspacePath);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
        makeOpenAIStreamingResponse(['I hear you. It still hurt a little.']),
      );
      const engine = createTestAlanEngine({
        workspacePath,
        config: {
          system2_api_format: 'openai',
        },
      });
      const fakeRun = vi.fn().mockResolvedValue({
        trace_id: 'trace-br-014',
        decision: 'reply',
        actions: [{ type: 'reply', content: 'Why did you do that?', delivery_mode: 'single' }],
        metrics: {
          timestamp: '2026-03-12T10:10:00.000Z',
          trigger: 'user_message',
          duration_ms: 1,
          system1_ms: 1,
          system2_ms: 1,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: ['reply'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
        emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-12T10:10:00.000Z', session_start: '2026-03-12T10:00:00.000Z' },
        system1: {
          event_classification: { type: 'user_message', importance: 0.6 },
          emotional_interpretation: { trust: 0.18, sadness: 0.18, anger: 0.08, anxiety: 0.05 },
          cognitive_projection: 'repair attempt after delay',
          wi_expansion: [],
          impulse_narrative: 'warm',
          memory_consolidation: { should_save: false, summary: '' },
        },
        reply: 'Why did you do that?',
        stream: undefined,
        segments: undefined,
        delivery_mode: 'single',
      });
      (engine as any).pipeline.run = fakeRun;

      const state = await engine.getBehaviorRuntimeState({
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      });
      state.relationship_profile.trust_score = 88;
      state.relationship_profile.safety_score = 84;
      state.relationship_profile.attachment_score = 82;
      state.relationship_profile.rupture_load = 14;
      state.current_emotion_state.sparse_tags.hurt = 42;
      await engine.behaviorRuntimeStore.saveState(state);

      const result = await engine.run({
        trigger: 'user_message',
        content: 'I know you explained it, but that wait still hurt.',
        timestamp: '2026-03-12T10:10:00.000Z',
        metadata: {
          client_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
        },
      });

      expect(result.kernel_entry?.limited_act_type).toBe('repair_acknowledgement');
      expect(result.kernel_entry?.cognitive_modifier_audit?.proposed_count).toBeGreaterThan(0);
      expect(result.kernel_entry?.cognitive_modifier_audit?.accepted_count).toBeGreaterThan(0);
      expect(result.kernel_entry?.cognitive_modifier_audit?.accepted_tags).toHaveLength(
        result.kernel_entry?.cognitive_modifier_audit?.accepted_count ?? 0,
      );
      expect(result.kernel_entry?.limited_decision_basis?.cognitive_modifier_proposed_count).toBeGreaterThan(0);
      expect(result.kernel_entry?.limited_decision_basis?.cognitive_modifier_accepted_count).toBeGreaterThan(0);
      expect(result.kernel_entry?.limited_decision_basis?.cognitive_modifier_proposed_count)
        .toBe(result.kernel_entry?.cognitive_modifier_audit?.proposed_count);
      expect(result.kernel_entry?.limited_decision_basis?.cognitive_modifier_accepted_count)
        .toBe(result.kernel_entry?.cognitive_modifier_audit?.accepted_count);
      engine.destroy();
    } finally {
      removeTempWorkspace(workspacePath);
      vi.restoreAllMocks();
    }
  });

  it('BR-015: replay debug endpoint reproduces a known turn deterministically', async () => {
    const workspacePath = createTempWorkspace('alan-golden-br015-');
    try {
      seedWorkspace(workspacePath);
      vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));
      const engine = createTestAlanEngine({ workspacePath });
      const app = createApiV1TestApp(engine);
      const stateSnapshot = {
        schema_version: 1,
        identity: {
          tenant_id: 'api-v1-test-agent',
          character_id: 'debug-char',
          user_id: 'user-a',
          session_id: 'session-1',
          domain_profile: 'companion_safe',
        },
        temporal_context: {
          last_user_message_at: '2026-03-12T09:00:00.000Z',
          last_character_message_at: '2026-03-12T08:00:00.000Z',
          last_state_settled_at: '2026-03-12T08:00:00.000Z',
          awaiting_reply_from: 'none',
          turn_count: 12,
          cadence_baseline_hours: 6,
          interaction_momentum: 60,
        },
        relationship_profile: {
          familiarity_score: 82,
          trust_score: 84,
          attachment_score: 80,
          safety_score: 82,
          initiative_habit: 40,
          rupture_load: 6,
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
          valence: 8,
          arousal: 22,
          sparse_tags: {},
        },
        cognitive_modifiers: [],
        threshold_overrides: {},
        await_contract: { status: 'none' },
      };

      const body = {
        workspace_id: 'debug-char',
        state_snapshot: stateSnapshot,
        trigger_event: {
          trigger: 'user_message',
          content: 'hello debug replay',
          timestamp: '2026-03-12T10:05:00.000Z',
        },
      };

      const firstRes = await app.request('http://local/api/v1/debug/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const secondRes = await app.request('http://local/api/v1/debug/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const firstPayload = await firstRes.json() as { ok: boolean; data: any };
      const secondPayload = await secondRes.json() as { ok: boolean; data: any };

      expect(firstRes.status).toBe(200);
      expect(secondRes.status).toBe(200);
      expect(firstPayload.ok).toBe(true);
      expect(secondPayload.ok).toBe(true);
      expect(firstPayload.data.debug.stage_envelope.t0_state.temporal_context.turn_count).toBe(12);
      expect(secondPayload.data.debug.stage_envelope.t0_state.temporal_context.turn_count).toBe(12);
      expect(firstPayload.data.business_output.final.reply).toBe(secondPayload.data.business_output.final.reply);
      expect(firstPayload.data.business_output.planner.rule_id).toBe(secondPayload.data.business_output.planner.rule_id);
      expect(firstPayload.data.business_output.planner.plan.speech_act_blueprint.act_type)
        .toBe(secondPayload.data.business_output.planner.plan.speech_act_blueprint.act_type);
      expect(firstPayload.data.business_output.delivery.delivery_mode)
        .toBe(secondPayload.data.business_output.delivery.delivery_mode);
      engine.destroy();
    } finally {
      removeTempWorkspace(workspacePath);
      vi.unstubAllGlobals();
    }
  });
});
