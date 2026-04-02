# Full-Path Five-Layer Stamped Assessment

Date: 2026-04-02

## Question

On the real `full path` for `soulvai2`, across:

1. `card/package`
2. `request runtime`
3. `behavior state`
4. `S1`
5. `transport`

are these fields all being used appropriately, with suitable:

- read
- write
- compute
- consume/call
- prompt injection

for:

- `system_prompt`
- `post_history_instructions`
- `mes_example`
- `output_style`
- `custom_emotions`
- S1 `emotional_interpretation`
- `custom_deltas`
- `wi_expansion`
- `memory_consolidation`
- `social_actions`
- `effective_level`
- `warmth_boosted`
- `intensity`
- `resilience`
- `expressiveness`
- `restraint`
- `installed_skills`
- `active_scenario`
- `xp`
- `level`
- `relationship_profile.*`
- `personality_profile.*`
- `goal_stack.*`
- `current_emotion_state.*`
- `cognitive_modifiers[*]`
- `threshold_overrides.*`
- `await_contract`
- `card_data.behavior_profile`

## Stamped Conclusion

**No, I cannot honestly stamp "everything is fully and properly utilized" on the repo-shipped `primary/full` path.**

What I *can* stamp is:

1. **Most fields are now real consumers**, not dead baggage.
2. **Most of the listed fields are wired into at least one real production-path mechanism**:
   - prompt context
   - runtime calculation
   - planner logic
   - persisted state
   - transport projection
3. **The biggest remaining non-stampable area is `social_actions`**, which was intentionally excluded from this phase because the event-bus dependency does not match the deployed topology and has not yet been replaced with a PG/public-life-native main-path implementation.
4. **A second non-stampable area is "automatic primary-path generation" for some stateful fields** such as `cognitive_modifiers[*]` and, to a lesser extent, stable `threshold_overrides` settlement semantics. Those fields are real and can be non-empty, but parts of their strongest lifecycle still depend on limited-path or controlled-state conditions, not the repo-shipped `primary/full` lifecycle.

## Stamp Key

- `GREEN` = I can stamp this as appropriately utilized on the current full path
- `YELLOW` = real and usable, but weaker than ideal; often prompt-guided or not equally strong on `primary/full`
- `RED` = I cannot stamp this as properly complete on the current full path

## Layer Assessment

### 1. Card/Package

| Field | Stamp | Assessment |
| --- | --- | --- |
| `system_prompt` | `GREEN` | Real read and prompt injection on main path |
| `post_history_instructions` | `GREEN` | Real read and prompt injection on main path |
| `mes_example` | `GREEN` | Real read and prompt injection on main path |
| `output_style` | `GREEN` | Real runtime selection + metrics evidence |
| `custom_emotions` | `GREEN` | Real card-level config, now batch-backfilled onto all 17 public cards in test + prod; reaches S1 and can drive non-empty `custom_deltas` |
| `card_data.behavior_profile` | `GREEN` | Real primary-path prompt consumer and limited S2 consumer |

Stamped note:

- For newly generated cards, the generation path now seeds default `custom_emotions.jealousy`, so new cards no longer default to a totally empty custom-emotion surface.

### 2. Request Runtime

| Field | Stamp | Assessment |
| --- | --- | --- |
| `effective_level` | `GREEN` | Real runtime contract input and prompt/runtime consumer |
| `warmth_boosted` | `GREEN` | Real runtime contract input affecting relationship framing |
| `intensity` | `GREEN` | Real emotion-dial input affecting runtime emotion math |
| `resilience` | `GREEN` | Real emotion-dial input affecting runtime emotion math |
| `expressiveness` | `GREEN` | Real emotion-dial/runtime budget influence |
| `restraint` | `GREEN` | Real emotion-dial/runtime budget influence |
| `installed_skills` | `YELLOW` | Real prompt-visible consumer, but still weak/documentary rather than planner-owned |
| `active_scenario` | `YELLOW` | Real prompt-visible consumer, but still weak/documentary rather than planner-owned |
| `xp` | `GREEN` | Real runtime budget input (`progression_tier`, dialogue/question/narration budgets) |
| `level` | `GREEN` | Real fallback/runtime context input |

Stamped note:

- `installed_skills` and `active_scenario` are live, but not strong semantic executors yet.

### 3. Behavior State

#### `relationship_profile.*`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `familiarity_score` | `YELLOW` | Real prompt/path consumer, but stronger semantics still limited-path-heavy |
| `trust_score` | `GREEN` | Real read/write/production persistence |
| `attachment_score` | `YELLOW` | Real prompt/path consumer, but stronger semantics still limited-path-heavy |
| `safety_score` | `GREEN` | Real read/write/production persistence |
| `initiative_habit` | `YELLOW` | Real and non-zero in production, but strongest semantics still stronger on limited path |
| `rupture_load` | `GREEN` | Real runtime/planner/threshold input |
| `power_dynamic` | `YELLOW` | Real and non-zero in production, prompt/planner aware, but strongest semantics are still not equally strong on repo-shipped primary |

#### `personality_profile.*`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `initiative` | `GREEN` | Real prompt-path consumer on current full path |
| `inhibition` | `GREEN` | Real prompt-path consumer |
| `expressivity` | `GREEN` | Real prompt-path consumer |
| `attachment_need` | `GREEN` | Real prompt + threshold/time-sync consumer |
| `boundary_sensitivity` | `GREEN` | Real prompt-path consumer |
| `conflict_reactivity` | `GREEN` | Real prompt + threshold/planner consumer |

#### `goal_stack.*`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `domain_goals` | `YELLOW` | Real prompt-visible consumer; stronger planner ownership still limited-path-weighted |
| `character_goals` | `YELLOW` | Same |
| `turn_goals` | `YELLOW` | Same |

#### `current_emotion_state.*`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `valence` | `GREEN` | Real read/write/consume |
| `arousal` | `GREEN` | Real read/write/consume |
| `sparse_tags` | `GREEN` | Real read/write/consume |

#### `cognitive_modifiers[*]`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `cognitive_modifiers[*]` | `YELLOW` | Real state, real prompt summary, real planner read-back for specific tags, and now proven non-empty on production via controlled seeded-state validation; but automatic primary-path generation is not something I can stamp today |

Stamped note:

- I can stamp **non-empty production consumption**.
- I cannot stamp **automatic main-path generation** on repo-shipped `primary/full`.

#### `threshold_overrides.*`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `trigger_initiative` | `YELLOW` | Real compute path; stronger settled semantics still not equally strong on repo-shipped primary |
| `trigger_repair` | `YELLOW` | Same |
| `trigger_protest` | `YELLOW` | Real compute path + planner consumers exist, but stable primary-path settlement still weaker than ideal |
| `trigger_closure` | `YELLOW` | Same |

#### `await_contract`

| Field | Stamp | Assessment |
| --- | --- | --- |
| `await_contract` | `GREEN` | Real runtime field with production persistence and prompt/runtime checks |

### 4. S1

| Field | Stamp | Assessment |
| --- | --- | --- |
| `emotional_interpretation` | `GREEN` | Real S1 output feeding emotion math |
| `custom_deltas` | `GREEN` | Now proven non-empty in production after public-card backfill (`{"jealousy": 0.25}` trace evidence) |
| `wi_expansion` | `GREEN` | Real WI activation selector |
| `memory_consolidation` | `GREEN` | Real action producer (`update_memory`) |
| `social_actions` | `RED` | Not stamped in this phase; current main-path dependency is historically event-bus-shaped and not yet rebuilt as PG/public-life-native |
| `cognitive_projection` | `GREEN` | Real primary prompt consumer and limited S2 consumer |
| `event_classification.importance` | `GREEN` | Real impulse input |

### 5. Transport

| Field | Stamp | Assessment |
| --- | --- | --- |
| `display_segments` | `GREEN` | Real transport/display projection |
| `chunk_streaming` | `GREEN` | Real streaming/segment transport behavior exists |
| `first_visible_token` | `GREEN` | Now explicitly recorded on non-stream path and no longer missing evidence |

## What I Can Stamp Without Reservation

I can stamp the following as genuinely good on the current full path:

1. `system_prompt`
2. `post_history_instructions`
3. `mes_example`
4. `output_style`
5. `effective_level`
6. `warmth_boosted`
7. `intensity`
8. `resilience`
9. `expressiveness`
10. `restraint`
11. `xp`
12. `level`
13. `trust_score`
14. `safety_score`
15. `rupture_load`
16. `initiative`
17. `inhibition`
18. `expressivity`
19. `attachment_need`
20. `boundary_sensitivity`
21. `conflict_reactivity`
22. `current_emotion_state.*`
23. `await_contract`
24. `emotional_interpretation`
25. `custom_deltas`
26. `wi_expansion`
27. `memory_consolidation`
28. `cognitive_projection`
29. `display_segments`
30. `chunk_streaming`
31. `first_visible_token`
32. `card_data.behavior_profile`
33. `custom_emotions`

## What I Can Only Stamp With Caveats

These are real and live, but not ideal enough for a fully clean stamp:

1. `installed_skills`
2. `active_scenario`
3. `relationship_profile.familiarity_score`
4. `relationship_profile.attachment_score`
5. `relationship_profile.initiative_habit`
6. `relationship_profile.power_dynamic`
7. `goal_stack.*`
8. `cognitive_modifiers[*]`
9. `threshold_overrides.*`

Reason:

- they are real consumers
- but some remain prompt-guided or stronger on limited path than on repo-shipped primary

## What I Cannot Stamp

1. `S1.social_actions`

Reason:

- not completed in this phase
- current historical dependency model still assumes event-bus-shaped input/output
- not yet rebuilt as PG/public-life-native main-path capability

## Final Answer

If your question is:

> "Can you give me a stamped confirmation that all of those fields are properly and suitably utilized on the full path?"

then my answer is:

**No, not all of them.**

If your question is:

> "Has the full path materially improved, and are most of the fields now genuinely live?"

then my answer is:

**Yes. Most are genuinely live.**

If your question is:

> "Which ones are still not fit for a full green stamp?"

then the answer is:

1. `social_actions` — not stamped
2. `installed_skills` / `active_scenario` — live but weak
3. parts of `relationship_profile.*`, `goal_stack.*`, `cognitive_modifiers[*]`, `threshold_overrides.*` — live but still not equally strong on repo-shipped primary/full
