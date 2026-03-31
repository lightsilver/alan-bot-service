# Full-Path Pipeline Flow: User Chat Message → Response

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         USER SENDS CHAT MESSAGE                            │
│                    soulvai2 POST /api/vibe/agents/[id]/chat                │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  SOULVAI2: BUILD REQUEST METADATA                                          │
│                                                                             │
│  ┌─ DB Queries ──────────────────────────────────────────────────────────┐  │
│  │  vibeRelationship → {xp, level, warmthBoostLevel, expiresAt}         │  │
│  │  vibeCharacterSkill → installed_skills[]                              │  │
│  │  vibeActiveScenario → active_scenario                                 │  │
│  │  alan_profile.card_data → emotion_dials (if explicit)                 │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│                              ▼                                              │
│  buildChatRuntimeContextMetadata()                                          │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │  relationship_context:                                                │  │
│  │    {level, effective_level, xp, warmth_boosted,                       │  │
│  │     installed_skills, active_scenario}                                 │  │
│  │  emotion_dials?: {intensity, resilience, expressiveness, restraint}    │  │
│  │  request_behavior_overlay?: (authenticated only)                      │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│                              ▼                                              │
│  botClient.chatStream({content, metadata})  ─────────────────────────────►  │
└─────────────────────────────────────────────────────────────────────────────┘
                              │
                              │  HTTP POST to alan-bot-service
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  ALAN ENGINE: EVENT INGESTION  (engine.ts)                                  │
│                                                                             │
│  1. decideBehaviorKernelEntry() → entry_mode = "full"                       │
│  2. Load pre_event_state (RuntimeState snapshot)                            │
│  3. Build FullPathContextSnapshot:                                          │
│     ┌────────────────────────────────────────────────────────────────────┐  │
│     │  request_overlay: {relationship, installed_skills, active_scenario}│  │
│     │  runtimeState: {relationship_profile, personality_profile,         │  │
│     │    goal_stack, current_emotion_state, temporal_context,             │  │
│     │    threshold_overrides, await_contract, cognitive_modifiers}        │  │
│     └────────────────────────────────────────────────────────────────────┘  │
│  4. buildBehaviorRuntimePromptContext(snapshot) → prose supplement           │
│  5. Set metadata.__behavior_runtime_context (for trace + prompt)            │
│  6. Set metadata.__full_path_context_snapshot (for trace)                    │
│                              │                                              │
│                              ▼                                              │
│  pipeline.run(enrichedEvent)                                                │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE.RUN: PHASE 0 — LOAD STATIC CONTEXT                              │
│                                                                             │
│  ┌─ Card/Package Layer ──────────────────────────────────────────────────┐  │
│  │  loadCardData() → {system_prompt, post_history_instructions,          │  │
│  │                     mes_example, output_style, behavior_profile(DEAD)}│  │
│  │  loadBehavioralConfig() → {custom_emotions, ...}                      │  │
│  │  loadPreset() → {system_prefix, post_history, depth_injections,       │  │
│  │                   assistant_prefill, sampler}                          │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ Request Runtime Layer ───────────────────────────────────────────────┐  │
│  │  resolveRuntimeEmotionDials(cardData, metadata)                       │  │
│  │    → {intensity, resilience, expressiveness, restraint}                │  │
│  │  isEarlyContactRuntime(cardData, metadata) → boolean                  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ WI / Memory / History ───────────────────────────────────────────────┐  │
│  │  wiStore.loadAll() → allWIEntries[]                                   │  │
│  │  chatHistory.getRecent(session, limit) → history[]                    │  │
│  │  structuredMemoryStore.getSnapshot() → memoryContext                   │  │
│  │  emotionStore.get() → emotionBefore (EmotionSnapshot)                 │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE.RUN: PHASE 1 — SYSTEM 1 CALL                                    │
│                                                                             │
│  ┌─ S1 Input Assembly ───────────────────────────────────────────────────┐  │
│  │  system_prompt (card)                                                 │  │
│  │  userMessage (event.content)                                          │  │
│  │  chatHistory (recent messages)                                        │  │
│  │  emotionBefore (current emotion snapshot)                             │  │
│  │  customEmotions[] (from behavioral_engine)                            │  │
│  │  wiDirectory (all WI entries for S1 to select from)                   │  │
│  │  previousImpulse (IMPULSE.md from last turn)                          │  │
│  │  relationshipContext (Turn Runtime Contract prose)                     │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│                              ▼                                              │
│  ┌─ S1 LLM Call (tool_use) ─────────────────────────────────────────────┐  │
│  │                                                                       │  │
│  │  RETURNS System1Output:                                               │  │
│  │    emotional_interpretation  ── emotion deltas {joy, sadness, ...}    │  │
│  │    custom_deltas            ── custom emotion changes                  │  │
│  │    impulse_narrative        ── inner monologue text                    │  │
│  │    event_classification     ── {importance: 0.0-1.0}                  │  │
│  │    cognitive_projection     ── (trace-only, unused in pipeline)        │  │
│  │    wi_expansion             ── selected WI IDs to activate            │  │
│  │    memory_consolidation     ── {should_save, summary}                 │  │
│  │    social_actions           ── {should_post, should_react, ...}       │  │
│  │                                                                       │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE.RUN: PHASE 1B — POST-S1 PROCESSING                              │
│                                                                             │
│  ┌─ Emotion Update ─────────────────────────────────────────────────────┐  │
│  │  1. sanitizeCustomDeltas(custom_deltas)  → clamp ±0.3               │  │
│  │  2. applyProfileGains(custom_deltas, customDefs)                     │  │
│  │  3. applyCustomStateDecay(customStateBefore) + apply deltas          │  │
│  │  4. projectCustomToCoreDeltas(custom_deltas) → core emotion merge    │  │
│  │  5. applyEmotionDialAdjustments(emotional_interpretation, dials)     │  │
│  │     - intensity scales ALL deltas                                     │  │
│  │     - resilience scales NEGATIVE deltas only                          │  │
│  │  6. Merge → emotionAfter (new EmotionSnapshot)                       │  │
│  │  7. makeDialAdjustedHalfLife(resilience) → decay rates               │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ Impulse Calculation ─────────────────────────────────────────────────┐  │
│  │  calculateImpulse(eventImportance, emotionDelta, ...) → fire?        │  │
│  │  Result: decision = 'reply' | 'skip'                                  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ WI Activation ──────────────────────────────────────────────────────┐  │
│  │  Filter allWI by s1.wi_expansion IDs → activatedWI[]                 │  │
│  │  Force-promote below-threshold entries if S1 selected them            │  │
│  │  Track disclosure state (first-time vs repeated)                      │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ Action Materialization ──────────────────────────────────────────────┐  │
│  │  memory_consolidation → update_memory action                          │  │
│  │  social_actions → post_moment / like / comment actions                │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌─ Delivery Mode Resolution ────────────────────────────────────────────┐  │
│  │  resolveRuntimeAwareDeliveryMode(emotionAfter, dials, earlyContact)   │  │
│  │    → 'minimal' | 'single' | emotion-derived                          │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE.RUN: PHASE 2 — S2 PROMPT ASSEMBLY                               │
│                                                                             │
│  buildRelationshipRuntimeContext() → Turn Runtime Contract (prose)           │
│  assemble({...}) →                                                          │
│                                                                             │
│  ┌─ L1 (HIGH PRIORITY, 4000 tokens) ────────────────────────────────────┐  │
│  │  WI (l1Pre positions)                                                 │  │
│  │  relationshipContext (Turn Runtime Contract)                           │  │
│  │  system_prompt (card, macro-expanded)                                 │  │
│  │  guardText (safety guards)                                            │  │
│  │  bannedWordText                                                       │  │
│  │  WI (l1Post positions)                                                │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│  ┌─ Preset Prefix ──────────────────────────────────────────────────────┐  │
│  │  preset.system_prefix (style guide)                                   │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│  ┌─ L2 (8000 tokens) ───────────────────────────────────────────────────┐  │
│  │  SOUL.md                                                              │  │
│  │  mes_example (truncated to 3000)                                      │  │
│  │  constant WI entries                                                  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│  ┌─ L3 (DYNAMIC BUDGET) ────────────────────────────────────────────────┐  │
│  │  qualityBlock (gated by output_style)                                 │  │
│  │  reinforcement directives                                             │  │
│  │  goalContext                                                          │  │
│  │  memoryContext (structured memory snapshot)                            │  │
│  │  IMPULSE.md (from S1 impulse_narrative)                               │  │
│  │  emotionNarrative (framed)                                            │  │
│  │  socialContext                                                        │  │
│  │  behaviorRuntimeContext ← (gated: ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW)│
│  │  activated WI entries (from S1 wi_expansion)                          │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│  ┌─ L4 (REMAINDER BUDGET) ──────────────────────────────────────────────┐  │
│  │  chatHistory[] (recent messages + current user message)               │  │
│  │  post_history_instructions (card, with ending rules)                  │  │
│  │  writingDirective + responseLocaleDirective                           │  │
│  │  preset.post_history                                                  │  │
│  │  depth_injections (at specific history positions)                     │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  Final system = L1 ---  Preset --- L2 --- L3                               │
│  Messages = [history..., user_msg, L4_injections]                          │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE.RUN: PHASE 3 — SYSTEM 2 CALL (STREAMING)                        │
│                                                                             │
│  callSystem2(system, messages, sampler) → SSE stream                        │
│                                                                             │
│  ┌─ Stream Processing ──────────────────────────────────────────────────┐  │
│  │  text_delta chunks → accumulate s2Reply                               │  │
│  │  First text_delta → sawFirstVisibleToken = true, record TTFT          │  │
│  │  message_stop → finalize reply                                        │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                              │                                              │
│                              ▼                                              │
│  ┌─ Post-S2 Processing ─────────────────────────────────────────────────┐  │
│  │  Banned word scan (gated by output_style)                             │  │
│  │  parseDisplaySegments(s2Reply) → dialogue/narration segments          │  │
│  │  Persist IMPULSE.md (from S1 impulse_narrative)                       │  │
│  │  Persist emotion snapshot (emotionAfter)                              │  │
│  │  Queue memory extraction                                              │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  ENGINE: POST-PIPELINE STATE SETTLEMENT  (engine.ts)                       │
│                                                                             │
│  1. Capture fullPathEvidence for trace:                                     │
│     {request_overlay, behavior_state_pre, behavior_state_post,              │
│      prompt_context.behavior_runtime_context}                               │
│  2. finalizeBehaviorTurnStateSettlement():                                  │
│     - Update relationship_profile (trust/rupture/etc)                       │
│     - Refresh threshold_overrides                                           │
│     - Transition await_contract                                             │
│     - Commit cognitive_modifiers (but NEVER READ BACK ⚠️)                   │
│  3. Write trace (TraceStageEnvelope + full_path_evidence)                   │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  TRANSPORT: SSE → SOULVAI2 → CLIENT                                       │
│                                                                             │
│  alan-bot-service returns:                                                  │
│    ActionList {reply, display_segments, delivery_mode, actions[]}            │
│                              │                                              │
│  soulvai2 chat route:        │                                              │
│    1. SSE chunks → transform → client (real-time streaming)                 │
│    2. normalizeDisplaySegments(display_segments)                             │
│    3. finalizeDisplaySegments() → VibeMessage.displaySegments                │
│    4. Persist to DB (vibe_message)                                          │
│    5. Client renders: dialogue (quoted) + narration (italic)                │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Legend

- **⚠️** = Known dead path or bug
- **L1-L4** = Prompt assembly priority layers (L1 highest, L4 last)
- Gated items require `ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW=true`
