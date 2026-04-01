# Spec Implementation Status, Missing Features, and Known Bugs

Date: 2026-03-31
Source spec: `docs/debug/specs/alan-behavior-engine-dev-spec.md`
Source docs: `docs/API-REFERENCE.md`, `docs/ARCHITECTURE.md`, `docs/INTEGRATION-GUIDE.md`, `docs/CARD-GENERATION-GUIDE.md`
Audit basis: alan-bot-service main branch + soulvai2 codex/soulvai-integration

---

Status note:
- For the latest integrated interpretation across variable audit + spec gap + runtime mode reality, read `docs/full-path-variable-audit-v4-integrated.md`.
- For the latest field-by-field export, read `reports/full-path-field-utilization-2026-04-01.{json,csv,xml}`.
- As of the 2026-04-01 Goal 1 semantic pass, the current runtime export reports `51/51` fields as `LIVE` in `reports/goal1-51-field-canonical-matrix-2026-04-01.{json,csv,md}`.
- For post-`40e1b89` corrections, prefer the current runtime export over older dead-field claims. In particular:
  - `xp` is now live in runtime budgeting
  - `cognitive_modifiers[*]` are now committed into state and read back by planner logic
  - `trigger_protest` / `trigger_closure` now have limited-planner consumers
  - `attachment_need` / `conflict_reactivity` now influence threshold derivation, and `conflict_reactivity` also affects planner adjustments
  - `power_dynamic` and `initiative_habit` no longer sit at production `0/0` placeholders after the 2026-04-01 disposition backfill
  - `initiative_habit` now also appears in the primary full-path prompt supplement when thresholds are met, with production trace evidence

## Part 1: Spec Section Implementation Status

### Section 4: Runtime State Schema

| Spec Requirement | Implemented? | Evidence | Notes |
|---|---|---|---|
| `identity.*` (tenant, character, user, session) | YES | `behavior/state/types.ts`, `behavior/state/store.ts` | Full keying strategy implemented |
| `temporal_context.*` | YES | `behavior/time-sync/index.ts`, `behavior/state/cadence-learner.ts` | All 6 fields present and updated |
| `relationship_profile.*` (7 fields) | YES (schema), PARTIAL (consumers) | `behavior/event-processor/index.ts:81-118` | `power_dynamic` and `initiative_habit` now have non-zero production values plus prompt/planner consumers, but the strongest semantics still live in limited mode rather than primary |
| `personality_profile.*` (6 fields) | YES (schema), WEAK (consumers) | `behavior/state/bootstrap-from-package.ts` | `attachment_need` / `conflict_reactivity` now have partial consumers; `initiative` still lacks a real runtime consumer. `inhibition`, `expressivity`, `boundary_sensitivity` are side-effect/prompt-snapshot oriented |
| `goal_stack.*` | YES | `behavior/state/turn-goals.ts`, `behavior/planner/index.ts` | All 3 sub-fields have real consumers |
| `current_emotion_state.*` | YES | `behavior/time-sync/index.ts`, `behavior/event-processor/index.ts` | valence/arousal used in time-sync; sparse_tags used in threshold-overrides |
| `cognitive_modifiers[*]` | YES (schema + lifecycle) | `behavior/time-sync/index.ts:50-85` | Decayed, added on breach, committed on delivery, and read back by planner logic; still weaker on primary than on limited |
| `threshold_overrides.*` | YES | `behavior/state/threshold-overrides.ts` | `trigger_initiative` and `trigger_repair` fully consumed; `trigger_protest`/`trigger_closure` now have limited-planner consumers but remain weaker on primary |
| `await_contract` | YES | `behavior/await-contract/manager.ts`, `behavior/delivery/commit.ts` | Full lifecycle: staged → active → resolved/expired |
| `power_dynamic` phase-1 optional (spec 4.13 Q2) | Deferred | Type exists, no consumer | Spec explicitly allowed deferral |

### Section 5: Field Ownership

| Spec Requirement | Implemented? | Evidence |
|---|---|---|
| Single-writer per field | YES | Event processor owns relationship/emotion, time-sync owns decay, planner owns await blueprint |
| No module both interprets and delivers | YES | S1 is read-only; S2 is read-only; delivery only commits |
| Write discipline rules (5.4) | YES | Enforced by module separation |

### Section 6: Trigger Policy Matrix

| Trigger | Implemented? | Evidence | Missing |
|---|---|---|---|
| `user_message` | YES | Full pipeline: time-sync → S1 → planner → S2 → delivery | — |
| `direct_message` | YES | Same pipeline as user_message | — |
| `proactive_authorized` | YES | `engine.ts` proactive path + planner + delivery | — |
| `heartbeat_tick` | YES | Scheduler integration exists | — |
| `social_notification` | YES | `clawti-engine.ts` social notification handling | — |
| `system_event` | PARTIAL | Entry guard accepts it; state-only path exists | No dedicated handler beyond entry guard |
| `fact_sync` | PARTIAL | Type exists in `actions.ts`; entry guard recognizes it | No dedicated sync pipeline beyond trigger acceptance |
| `cron` | YES | Scheduler integration | — |
| `monetization_event` | PARTIAL | Type exists in `actions.ts`; entry guard recognizes it | No dedicated monetization handler; just trigger acceptance |

### Section 7: Domain Policy Layer

| Spec Requirement | Implemented? | Evidence |
|---|---|---|
| Domain profile routing | YES | `behavior/entry-guard.ts` domain policy checks |
| Domain-specific capability gating | YES | `behavior/__tests__/domain-policy.test.ts` — extensive test coverage |
| Hard boundary enforcement | YES | Guard system + banned word scanning |

### Section 8: Reply Behavior Planner

| Spec Requirement | Implemented? | Evidence | Missing |
|---|---|---|---|
| `action_decision` | YES | `planner/index.ts:46-50` | — |
| `speech_act_blueprint` | YES | `planner/index.ts:51-54` | — |
| `content_strategy` | YES | `planner/index.ts:34-45` | — |
| `interaction_constraints` | YES | `planner/index.ts:24-33` | — |
| `tool_orchestration_blueprint` | YES (schema) | `planner/index.ts:55-61` | Tool execution is plumbed but limited to photo regen; no general tool routing yet |
| `media_payload_blueprint` | YES (schema) | `planner/index.ts:62-70` | Schema present; actual media delivery is limited |
| `outing_offer_blueprint` | YES | `planner/index.ts:71-84` | Full outing offer logic with safety gates |
| `await_contract_blueprint` | YES | `planner/index.ts:85-90` | Full lifecycle through await-contract manager |

### Section 9: S2 Execution Contract

| Spec Requirement | Implemented? | Evidence | Missing |
|---|---|---|---|
| Fixed prompt skeleton (7 slots) | YES (limited path) | `behavior/s2-execution/prompt.ts` | Full(primary) path uses legacy assemble() without structured blueprint |
| Double reinforcement | YES (limited path) | Planner fields + natural language constraints | Full(primary) lacks planner contract entirely |
| Character grounding snapshot | YES (limited path) | `prompt.ts:163-215` — relationship + emotion + personality snapshot | — |
| Interaction constraints enforcement | YES (limited path) | Question budget, ending shape, accusation ceiling | — |

### Section 10: Test and Regression Cases

| Spec Requirement | Implemented? | Evidence |
|---|---|---|
| Golden regression cases | YES | `behavior/regression/cases.ts` + `golden-cases.test.ts` |
| BDD-oriented format | PARTIAL | Tests use structured assertions but not full YAML format |
| Multi-layer validation | YES | Tests validate state flow + planning + execution together |

### Section 11: Failure Policy Matrix

| Spec Requirement | Implemented? | Evidence |
|---|---|---|
| `recover_then_error` | YES | `behavior/failure-policy/index.ts` |
| `recover_then_drop` | YES | Proactive path drops on failure |
| `state_only` | YES | System events path |
| `scheduler_skip` | YES | Heartbeat/cron path |
| `retry_lite_then_drop` | PARTIAL | Social notification retry exists |

### Section 12: Observability & Debugging

| Spec Requirement | Implemented? | Evidence | Missing |
|---|---|---|---|
| Trace contract (t0-t8) | YES | `types/debug.ts` TraceStageEnvelope | `full_path_evidence` added but only on engine.ts path, not PG adapter |
| `POST /debug/s1` | YES | `routes/debug.ts:254` | — |
| `POST /debug/planner` | YES | `routes/debug.ts:279` | — |
| `POST /debug/s2` | YES | `routes/debug.ts:300` | — |
| `POST /debug/replay` | YES | `routes/debug.ts:338` | — |
| `POST /debug/replay/:stage` | YES | `routes/debug.ts:355` | — |

### Section 13: Character Compilation & Import

| Spec Requirement | Implemented? | Evidence |
|---|---|---|
| Card import pipeline | YES | `card-import/mapper.ts` |
| Personality profile derivation | YES | `behavior/state/bootstrap-from-package.ts` |
| Behavior profile generation | YES | `behavior_profile` itself is best treated as authoring / compile-time metadata, not a direct runtime consumer field |

### Section 14: Public Life, Moments, Plaza

| Spec Requirement | Implemented? | Evidence | Missing |
|---|---|---|---|
| Bubble episode model | YES | `public-life/` module | — |
| Retelling hook | YES | `behavior-kernel-limited-plan-adjustments.ts`, `behavior-kernel-limited-s2-execution.ts` | — |
| Outing offer workflow | YES | Planner outing blueprint + delivery | — |
| Dispatch types | PARTIAL | `public_dispatch` works; `private_outing` less tested | — |
| Plaza topology | NOT IMPLEMENTED | No plaza hub routing | Entire plaza system is spec-only |

---

## Part 2: Features Implemented Well

| Feature | Why It's Good |
|---|---|
| **Await contract lifecycle** | Full schema, manager, planner blueprint, delivery commit, temporal bounds, breach penalty — closest to spec of any state object |
| **Time-sync module** | Clean separation: decay, momentum, cognitive modifier TTL, breach detection — exactly as spec §5 ownership rules require |
| **Event processor** | Bounded delta application with clamping, per-field ownership, audit trail |
| **Trigger policy matrix** | All 9 trigger types recognized; failure policies implemented per spec |
| **Debug/replay APIs** | All 5 spec-required debug endpoints exist and work |
| **Planner output schema** | All 7 spec blueprint sections implemented with normalization |
| **Golden regression cases** | Real BDD-style cases covering delayed repair, protest, closure, etc. |
| **S1 canonical output** | Structured tool_use contract with 7 output fields, all consumed by pipeline |
| **Field ownership discipline** | No module violates the single-writer rule from spec §5.4 |
| **Card/package layer** | system_prompt, PHI, mes_example, output_style, custom_emotions all healthy end-to-end |

---

## Part 3: Features Still Missing

| Feature | Spec Section | Severity | Notes |
|---|---|---|---|
| **Full(primary) behavior state integration** | §4, §5, §8, §9 | CRITICAL | Full(primary) runs Pipeline.run without planner, without structured S2 blueprint, without state settlement. All behavior-state variables are inert in this mode. |
| **Full(primary) unified behavior-state convergence** | §9, §12 | CRITICAL | PG adapter prompt convergence is now present, but `primary` still lacks the full spec-aligned planner / state-settlement lifecycle. |
| **Plaza topology** | §14.6 | HIGH | Spec defines coarse-grained archetypal hubs. No implementation exists. |
| **General tool orchestration** | §8.5 tool_orchestration_blueprint | MEDIUM | Schema exists in planner but execution is limited to photo regen. No general tool routing to stronger models. |
| **Media payload delivery** | §8.5 media_payload_blueprint | MEDIUM | Schema exists in planner but actual media attachment beyond photo regen is not implemented. |
| **personality_profile runtime consumers** | §4.6 | MEDIUM | `initiative` still lacks a runtime consumer, while `attachment_need` / `conflict_reactivity` now have partial consumers but remain under-powered on the primary path. |
| **cognitive_modifiers → first-class structured grounding** | §4.9 | MEDIUM | Time-sync maintains them as real state, and they are now prompt-visible in gated full-path prose, but they are still not planner/S1 first-class structured inputs. |
| **Monetization event handler** | §6.4 | LOW | Trigger type accepted but no dedicated handler pipeline. |
| **Fact sync pipeline** | §6.4 | LOW | Trigger type accepted but no sync implementation. |
| **`power_dynamic` practical activation** | §4.5 | LOW | Prompt/planner consumers exist and production placeholders were backfilled, but the strongest semantics still depend on limited-mode planner adjustments rather than the repo-shipped primary path. |

---

## Part 4: Known Bugs

| # | Bug | Severity | Location | Impact |
|---|---|---|---|---|
| 1 | **Full(primary) lacks the spec-aligned kernel lifecycle** | CRITICAL | `clawti-engine.ts:1840-2045`, `clawti-engine.ts:2480-2560`, `behavior-public-life-bridge.ts:94-139` | `primary` still does not run the limited planner / limited-S2 / threshold-refresh lifecycle. It now has gated behaviorRuntimeContext prompt injection and partial post-reply state updates through the public-life bridge, but not the full spec path. |
| 2 | **Primary still underuses behavior-state fields even after production disposition backfill** | MEDIUM | `behavior/state/bootstrap-from-package.ts`, `coordinator/full-path-context.ts`, production traces | `initiative_habit` / `power_dynamic` now have non-zero production values and prompt evidence, but most of their strongest semantics still live in limited-mode planner paths rather than repo-shipped primary |
| 3 | **`behavior_profile` has no direct runtime consumer** | LOW | `card-import/mapper.ts:33`, `card-import/behavior-contract.ts:329-371` | It still has upstream value in behavior-contract generation and WI/PHI shaping, so it should be treated as authoring metadata rather than a pure dead field |
| 4 | **`installed_skills` / `active_scenario` lack dedicated execution consumers** | MEDIUM | They are now prompt-visible in gated `behaviorRuntimeContext`, but still do not directly affect planner act resolution or delivery mode | Runtime cost exists, but semantics remain weak and partially documentary |
| 5 | **soulvai2 docs claim PG parity exists** | MEDIUM | `soulvai2/INTEGRATION-GUIDE.md:64-67`, `soulvai2/ARCHITECTURE.md:117-121` | Documentation claims convergence work is live; code shows it is not |
| 6 | **`cognitive_projection` / `behavior_profile` still rely on prompt guidance rather than stronger structured ownership on primary** | LOW | `coordinator/pipeline.ts`, `coordinator/prompt-assembler.ts`, `storage/pg/clawti-engine.ts`, `behavior-kernel-limited-s2-execution.ts` | They now reach both primary prompt assembly and limited S2, but still operate as prompt guidance rather than planner-owned structured controls |
| 7 | **`ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW` has split truth between code defaults and checked-in env** | INFO | `config.ts:155`, `.env.local:79`, `.env.server:81` | Code default is `false`, but checked-in env sets it to `true`; target deployment truth still needs explicit verification |

---

## Part 5: Architecture Gap — Full(primary) vs Limited(canary)

This is the single most important finding and deserves its own section.

**The spec describes ONE unified behavior pipeline**: Time Sync → Event Processor → S1 → Planner → S2 → Delivery → State Settlement.

**The implementation has TWO divergent paths**:

```
Full(primary) = ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=primary
  Pipeline.run (legacy full path):
    - S1 call (emotion + impulse + WI)
    - Legacy prompt assembly (L1-L4)
    - S2 call (raw LLM generation)
    - NO planner
    - NO structured S2 blueprint
    - NO spec-aligned kernel state lifecycle
    - partial post-reply state updates can still occur through public-life bridge

Limited(canary) = ALAN_BEHAVIOR_KERNEL_ENTRY_MODE=canary
  Pipeline.run (same legacy full path) PLUS:
    - Limited kernel entry
    - Event processor (state deltas)
    - Time sync (decay + breach)
    - Planner (structured blueprint)
    - Limited S2 (constrained execution with blueprint)
    - State settlement (relationship, emotion, thresholds, await)
    - Public life bridge
```

**The spec's "Behavior Kernel V1" is ONLY implemented in the Limited(canary) path.**

If production runs `primary`, then:
- The planner still never runs on the main reply path
- S2 still does not receive a structured planner blueprint
- `behaviorRuntimeContext` prose can now be injected, but this does not replace planner/state-settlement parity
- some state can still evolve post-reply through the public-life bridge
- the spec's core value proposition (controllable, auditable, state-driven behavior) still does not apply uniformly across the actual product chat path

**This is not a bug in the code** — it's an architectural split where the spec describes the target state and Limited(canary) is the implementation, while Full(primary) is the legacy path that hasn't been migrated.

**The real question is**: should production switch to `canary` mode to get the spec's behavior, or should Full(primary) be upgraded to include planner + state settlement? This is a product architecture decision.
