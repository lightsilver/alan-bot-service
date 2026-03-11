import { describe, expect, it } from 'vitest';
import { createPublicLifeStore } from '../../public-life/store.js';
import { buildPublicPresenceSummaryFromStore } from '../presence-summary.js';

describe('buildPublicPresenceSummaryFromStore', () => {
  it('returns inactive when no public-life records exist for the scope', async () => {
    const store = createPublicLifeStore();

    await expect(
      buildPublicPresenceSummaryFromStore({
        store,
        character_id: 'char-a',
        user_id: 'user-a',
      }),
    ).resolves.toEqual({
      status: 'inactive',
      latest_plaza_id: null,
      latest_outcome_level: null,
      recent_public_activity: {
        activity_count: 0,
        latest_plaza_id: null,
        latest_outcome_level: null,
      },
    });
  });

  it('returns latest plaza and outcome when completed public-life records exist', async () => {
    const store = createPublicLifeStore();
    await store.saveDispatchInstance({
      dispatch_instance_id: 'dispatch:char-a:user-a:1',
      character_id: 'char-a',
      user_id: 'user-a',
      source_offer_id: 'offer:char-a:user-a:1',
      dispatch_type: 'public_dispatch',
      status: 'completed',
      created_at: '2026-03-08T10:00:00.000Z',
      started_at: '2026-03-08T10:01:00.000Z',
      completed_at: '2026-03-08T10:10:00.000Z',
      dispatch_intent: 'gentle_public_presence',
      intent_summary: 'went out',
      candidate_hubs: ['the_midnight_convenience_store'],
      selected_hub: 'the_midnight_convenience_store',
      public_shadow_id: 'shadow:char-a',
      outcome_level: 'social_echo_return',
      primary_outcome_id: 'outcome:1',
      created_from: 'accepted_offer',
    });
    await store.savePlazaPlacement({
      placement_id: 'placement:1',
      dispatch_instance_id: 'dispatch:char-a:user-a:1',
      plaza_id: 'the_midnight_convenience_store',
      visibility_state: 'live',
    });

    await expect(
      buildPublicPresenceSummaryFromStore({
        store,
        character_id: 'char-a',
        user_id: 'user-a',
      }),
    ).resolves.toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });
  });
});


it('returns recent activity summary fields from public-life store', async () => {
  const store = createPublicLifeStore();
  await store.saveDispatchInstance({
    dispatch_instance_id: 'dispatch:char-a:user-a:1',
    character_id: 'char-a',
    user_id: 'user-a',
    source_offer_id: 'offer:char-a:user-a:1',
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T10:00:00.000Z',
    started_at: '2026-03-08T10:01:00.000Z',
    completed_at: '2026-03-08T10:10:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: 'went out',
    candidate_hubs: ['the_midnight_convenience_store'],
    selected_hub: 'the_midnight_convenience_store',
    public_shadow_id: 'shadow:char-a',
    outcome_level: 'social_echo_return',
    primary_outcome_id: 'outcome:1',
    created_from: 'accepted_offer',
  });
  await store.savePlazaPlacement({
    placement_id: 'placement:1',
    dispatch_instance_id: 'dispatch:char-a:user-a:1',
    plaza_id: 'the_midnight_convenience_store',
    visibility_state: 'live',
  });
  await store.saveDispatchInstance({
    dispatch_instance_id: 'dispatch:char-a:user-a:2',
    character_id: 'char-a',
    user_id: 'user-a',
    source_offer_id: 'offer:char-a:user-a:2',
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T11:00:00.000Z',
    started_at: '2026-03-08T11:01:00.000Z',
    completed_at: '2026-03-08T11:10:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: 'went out again',
    candidate_hubs: ['tea_party_above_the_clouds'],
    selected_hub: 'tea_party_above_the_clouds',
    public_shadow_id: 'shadow:char-a',
    outcome_level: 'primary_encounter_return',
    primary_outcome_id: 'outcome:2',
    created_from: 'accepted_offer',
  });
  await store.savePlazaPlacement({
    placement_id: 'placement:2',
    dispatch_instance_id: 'dispatch:char-a:user-a:2',
    plaza_id: 'tea_party_above_the_clouds',
    visibility_state: 'live',
  });

  const summary = await buildPublicPresenceSummaryFromStore({
    store,
    character_id: 'char-a',
    user_id: 'user-a',
  });

  expect(summary.recent_public_activity).toEqual({
    activity_count: 2,
    latest_plaza_id: 'tea_party_above_the_clouds',
    latest_outcome_level: 'primary_encounter_return',
  });
});

it('prefers the latest completed dispatch when created_at and completed_at order diverge', async () => {
  const store = createPublicLifeStore();
  await store.saveDispatchInstance({
    dispatch_instance_id: 'dispatch:char-a:user-a:early-created',
    character_id: 'char-a',
    user_id: 'user-a',
    source_offer_id: 'offer:char-a:user-a:early-created',
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T10:00:00.000Z',
    started_at: '2026-03-08T10:05:00.000Z',
    completed_at: '2026-03-08T11:20:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: 'late completion',
    candidate_hubs: ['the_midnight_convenience_store'],
    selected_hub: 'the_midnight_convenience_store',
    public_shadow_id: 'shadow:char-a',
    outcome_level: 'social_echo_return',
    primary_outcome_id: 'outcome:late',
    created_from: 'accepted_offer',
  });
  await store.savePlazaPlacement({
    placement_id: 'placement:late',
    dispatch_instance_id: 'dispatch:char-a:user-a:early-created',
    plaza_id: 'the_midnight_convenience_store',
    visibility_state: 'live',
  });
  await store.saveDispatchInstance({
    dispatch_instance_id: 'dispatch:char-a:user-a:late-created',
    character_id: 'char-a',
    user_id: 'user-a',
    source_offer_id: 'offer:char-a:user-a:late-created',
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T11:00:00.000Z',
    started_at: '2026-03-08T11:01:00.000Z',
    completed_at: '2026-03-08T11:10:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: 'earlier completion',
    candidate_hubs: ['tea_party_above_the_clouds'],
    selected_hub: 'tea_party_above_the_clouds',
    public_shadow_id: 'shadow:char-a',
    outcome_level: 'primary_encounter_return',
    primary_outcome_id: 'outcome:earlier',
    created_from: 'accepted_offer',
  });
  await store.savePlazaPlacement({
    placement_id: 'placement:earlier',
    dispatch_instance_id: 'dispatch:char-a:user-a:late-created',
    plaza_id: 'tea_party_above_the_clouds',
    visibility_state: 'live',
  });

  const summary = await buildPublicPresenceSummaryFromStore({
    store,
    character_id: 'char-a',
    user_id: 'user-a',
  });

  expect(summary).toEqual({
    status: 'recent_activity',
    latest_plaza_id: 'the_midnight_convenience_store',
    latest_outcome_level: 'social_echo_return',
    recent_public_activity: {
      activity_count: 2,
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
    },
  });
});

it('accepts Date-backed timestamps from PG-backed public-life stores', async () => {
  const store = {
    loadForScope: async () => ({
      offers: [],
      instances: [
        {
          dispatch_instance_id: 'dispatch:1',
          character_id: 'char-a',
          user_id: 'user-a',
          source_offer_id: 'offer:1',
          dispatch_type: 'public_dispatch',
          status: 'completed',
          created_at: new Date('2026-03-08T10:00:00.000Z'),
          started_at: new Date('2026-03-08T10:02:00.000Z'),
          completed_at: new Date('2026-03-08T10:10:00.000Z'),
          dispatch_intent: 'gentle_public_presence',
          intent_summary: 'went out',
          candidate_hubs: ['the_midnight_convenience_store'],
          selected_hub: 'the_midnight_convenience_store',
          public_shadow_id: 'shadow:char-a',
          outcome_level: 'social_echo_return',
          primary_outcome_id: 'outcome:1',
          created_from: 'accepted_offer',
        },
      ],
      placements: [
        {
          placement_id: 'placement:1',
          dispatch_instance_id: 'dispatch:1',
          plaza_id: 'the_midnight_convenience_store',
          visibility_state: 'live',
        },
      ],
      retelling_hooks: [],
    }),
  } as any;

  await expect(
    buildPublicPresenceSummaryFromStore({
      store,
      character_id: 'char-a',
      user_id: 'user-a',
    }),
  ).resolves.toEqual({
    status: 'recent_activity',
    latest_plaza_id: 'the_midnight_convenience_store',
    latest_outcome_level: 'social_echo_return',
    recent_public_activity: {
      activity_count: 1,
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
    },
  });
});
